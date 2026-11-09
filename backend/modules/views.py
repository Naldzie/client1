# backend/modules/views.py
import mimetypes
from urllib.parse import quote

from django.db.models import Count, Max, Q
from django.http import FileResponse
from django.shortcuts import get_object_or_404
from rest_framework import generics, permissions, parsers, serializers
from rest_framework.exceptions import PermissionDenied
from rest_framework.response import Response
from rest_framework.views import APIView
from accounts.activity import log_activity
from accounts.notifications import notify_admins
from accounts.models import User, SystemSettings, department_of_major
from accounts.permissions import (
    IsAdmin, IsInstructor, CanViewReviewModules, admin_department,
    apply_dept_scope, apply_major_scope, is_super_admin,
)
from .models import Module, Announcement
from .serializers import ModuleSerializer, AnnouncementSerializer


class IsAdminOrReadOnly(permissions.BasePermission):
    """
    Staff (admin/instructor) ang puwedeng mag-upload/delete anumang oras.
    Para sa read (GET), kailangan pa ring naka-on ang 'viewReviewModules'
    toggle para sa role ng humihiling.
    """

    def has_permission(self, request, view):
        if not (request.user and request.user.is_authenticated):
            return False
        if request.method in permissions.SAFE_METHODS:
            return CanViewReviewModules().has_permission(request, view)
        return request.user.is_staff


class ModuleListCreateView(generics.ListCreateAPIView):
    """GenEd/ProfEd modules (department=None) = shared sa lahat.
    Major modules (department set) = makikita lang ng kaparehas na department.
    Super admin lang ang nakakakita ng lahat."""
    serializer_class = ModuleSerializer
    permission_classes = [IsAdminOrReadOnly]
    parser_classes = [parsers.MultiPartParser, parsers.FormParser]

    def get_queryset(self):
        qs = apply_dept_scope(Module.objects.all(), self.request.user)
        return apply_major_scope(qs, self.request.user)

    def get_serializer_context(self):
        return {'request': self.request}

    def perform_create(self, serializer):
        user = self.request.user
        category = serializer.validated_data.get('category')
        major = serializer.validated_data.get('major') or None

        department = None
        if category == 'Major':
            if user.role == User.ROLE_INSTRUCTOR and user.major:
                major = user.major  # naka-lock sa major ng instructor
            if major:
                department = department_of_major(major)
                if user.department and department != user.department:
                    raise serializers.ValidationError(
                        {'major': f'{major} is not a {user.department} major.'}
                    )
            elif is_super_admin(user):
                chosen = str(self.request.data.get('department') or '').strip().upper()
                department = chosen if chosen in dict(User.DEPARTMENT_CHOICES) else None
            else:
                department = user.department
        else:
            major = None
            # GenEd/ProfEd: para lang sa department ng nag-upload (CTE → CTE students lang,
            # CIT → CIT students lang). Super admin: puwedeng pumili; walang pinili = lahat.
            if is_super_admin(user):
                chosen = str(self.request.data.get('department') or '').strip().upper()
                department = chosen if chosen in dict(User.DEPARTMENT_CHOICES) else None
            else:
                department = user.department

        upload = serializer.validated_data.get('file')
        module = serializer.save(
            uploaded_by=user, department=department, major=major,
            size=getattr(upload, 'size', 0) or 0,
        )
        log_activity(
            self.request, 'module.upload',
            f'Uploaded review module "{module.title}" ({module.category}'
            f'{", " + module.major if module.major else (", " + module.department if module.department else "")})',
            category='modules', department=module.department or user.department,
        )
        # Para ma-monitor ng admin ang pag-comply ng instructors sa review modules
        if not is_super_admin(user):
            scope = module.major or module.department or 'all departments'
            notify_admins(
                'module.upload',
                f'{user.name} uploaded a review module',
                f'"{module.title}" — {module.category} ({scope})',
                link='/admin/modules',
                department=module.department or user.department,
                exclude=user,
            )


class ModuleComplianceView(APIView):
    """GET /admin/module-compliance — ilang review module na ang na-upload ng bawat instructor.
    Super admin: lahat ng instructor. Department admin: instructors ng department niya lang."""
    permission_classes = [IsAdmin]

    def get(self, request):
        instructors = User.objects.filter(role=User.ROLE_INSTRUCTOR)
        dept = admin_department(request.user)
        if dept:
            instructors = instructors.filter(department=dept)
        instructors = instructors.annotate(
            modules_count=Count('uploaded_modules'),
            last_upload=Max('uploaded_modules__uploaded_at'),
        ).order_by('department', 'name')

        rows = [
            {
                'id': u.id,
                'name': u.name,
                'email': u.email,
                'department': u.department,
                'major': u.major,
                'is_active': u.is_active,
                'modules_count': u.modules_count,
                'last_upload': u.last_upload.isoformat() if u.last_upload else None,
            }
            for u in instructors
        ]
        return Response({
            'instructors': rows,
            'total': len(rows),
            'with_uploads': sum(1 for r in rows if r['modules_count'] > 0),
        })


class ModuleDetailView(generics.RetrieveUpdateDestroyAPIView):
    serializer_class = ModuleSerializer
    permission_classes = [IsAdminOrReadOnly]

    def get_queryset(self):
        user = self.request.user
        qs = Module.objects.all()

        if is_super_admin(user):
            return qs
        if self.request.method in permissions.SAFE_METHODS:
            return apply_major_scope(apply_dept_scope(qs, user), user)

        if user.role == User.ROLE_ADMIN:
            return qs.filter(Q(department=user.department) | Q(uploaded_by__department=user.department))
        return qs.filter(uploaded_by=user)

    def get_serializer_context(self):
        return {'request': self.request}

    def perform_update(self, serializer):
        module = serializer.save()
        log_activity(
            self.request, 'module.update', f'Updated review module "{module.title}"',
            category='modules', department=module.department,
        )

    def perform_destroy(self, instance):
        title, dept = instance.title, instance.department
        instance.delete()
        log_activity(
            self.request, 'module.delete', f'Deleted review module "{title}"',
            category='modules', department=dept,
        )


class ModuleDownloadView(APIView):
    """GET /modules/<id>/download -> { "url": "<signed link>", "file_name": "..." }"""
    permission_classes = [IsAdminOrReadOnly]

    def get(self, request, pk):
        qs = apply_major_scope(apply_dept_scope(Module.objects.all(), request.user), request.user)
        module = get_object_or_404(qs, pk=pk)

        gone = {'detail': 'This file is no longer available. Please ask your instructor to upload it again.'}
        if not module.file:
            return Response(gone, status=404)

        storage = module.file.storage
        name = module.file.name
        try:
            exists = storage.exists(name)
        except Exception:
            exists = True
        if not exists:
            return Response(gone, status=404)

        disposition = "attachment; filename*=UTF-8''" + quote(module.file_name or 'module')
        try:
            url = storage.url(name, parameters={'ResponseContentDisposition': disposition}, expire=300)
        except TypeError:
            url = storage.url(name)
        if url.startswith('/'):
            url = request.build_absolute_uri(url)

        return Response({'url': url, 'file_name': module.file_name})


class ModulePreviewView(ModuleDownloadView):
    """
    GET /modules/<id>/preview -> ang FILE mismo (hindi link), na may
    Content-Disposition: inline kaya binubuksan ng browser sa halip na
    i-download.

    Diretsong binubuksan ng frontend ito bilang Blob -> object URL, kaya
    na-i-preview ang PDF/image sa loob ng isang modal nang walang hiwalay na
    request at walang issue sa cross-origin iframe.
    """

    def get(self, request, pk):
        qs = apply_major_scope(apply_dept_scope(Module.objects.all(), request.user), request.user)
        module = get_object_or_404(qs, pk=pk)

        gone = {'detail': 'This file is no longer available. Please ask your instructor to upload it again.'}
        if not module.file:
            return Response(gone, status=404)

        storage = module.file.storage
        name = module.file.name
        try:
            exists = storage.exists(name)
        except Exception:
            exists = True
        if not exists:
            return Response(gone, status=404)

        content_type = (
            mimetypes.guess_type(module.file_name or '')[0]
            or 'application/octet-stream'
        )

        try:
            handle = module.file.open('rb')
        except Exception:
            return Response(gone, status=404)

        response = FileResponse(handle, content_type=content_type)
        response['Content-Disposition'] = (
            "inline; filename*=UTF-8''" + quote(module.file_name or 'module')
        )
        # Maiiwasan ang stale cache kapag pinalitan ng instructor ang file.
        response['Cache-Control'] = 'private, max-age=60'
        return response


class AnnouncementListCreateView(generics.ListCreateAPIView):
    """
    GET — bukas sa kahit sinong naka-login. Kapag naka-OFF ang 'Announcements' sa Settings
        (super admin), walang makikita ang students.
    POST — instructor lang; hindi puwedeng mag-post kapag naka-OFF.
    """
    serializer_class = AnnouncementSerializer

    def get_queryset(self):
        qs = Announcement.objects.all()
        if self.request.user.role == User.ROLE_STUDENT and not SystemSettings.load().emailNotifications:
            return qs.none()
        return qs

    def get_permissions(self):
        if self.request.method == 'POST':
            return [IsInstructor()]
        return [permissions.IsAuthenticated()]

    def perform_create(self, serializer):
        if not SystemSettings.load().emailNotifications:
            raise PermissionDenied('Announcements are turned off by the admin.')
        serializer.save(posted_by=self.request.user)


class AnnouncementDetailView(generics.RetrieveUpdateDestroyAPIView):
    queryset = Announcement.objects.all()
    serializer_class = AnnouncementSerializer
    permission_classes = [IsInstructor]