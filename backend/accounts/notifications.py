# backend/accounts/notifications.py
import logging

from django.db.models import Q
from django.utils import timezone
from rest_framework import permissions, status
from rest_framework.response import Response
from rest_framework.views import APIView

from .models import Notification, User

logger = logging.getLogger(__name__)

MAX_LISTED = 30


def notify_admins(kind, title, message='', link='', department=None, exclude=None):
    """
    Notification para sa super admins at sa admin(s) ng `department`.
    Hindi kailanman magbabato ng error — hindi dapat masira ang request dahil dito.
    """
    try:
        admins = User.objects.filter(role=User.ROLE_ADMIN, is_active=True)
        q = Q(department__isnull=True) | Q(department='')
        if department:
            q |= Q(department=department)
        admins = admins.filter(q)
        if exclude is not None:
            admins = admins.exclude(pk=exclude.pk)
        Notification.objects.bulk_create([
            Notification(
                recipient=admin, kind=kind, title=title[:255], message=message,
                link=link[:255], department=department or None,
            )
            for admin in admins
        ])
    except Exception:
        logger.exception('Failed to create notifications (%s)', kind)


def serialize_notification(n):
    return {
        'id': n.id,
        'kind': n.kind,
        'title': n.title,
        'message': n.message,
        'link': n.link,
        'department': n.department,
        'created_at': n.created_at.isoformat(),
        'read': n.read_at is not None,
    }


class NotificationListView(APIView):
    """GET /notifications — pinakabagong notifications ng naka-login + bilang ng unread."""
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        qs = Notification.objects.filter(recipient=request.user)
        return Response({
            'unread': qs.filter(read_at__isnull=True).count(),
            'notifications': [serialize_notification(n) for n in qs[:MAX_LISTED]],
        })


class NotificationReadView(APIView):
    """POST /notifications/read — {ids: [...]} o walang ids = lahat ay mamarkahang nabasa."""
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request):
        qs = Notification.objects.filter(recipient=request.user, read_at__isnull=True)
        ids = request.data.get('ids') if isinstance(request.data, dict) else None
        if ids:
            qs = qs.filter(id__in=[int(i) for i in ids if str(i).isdigit()])
        updated = qs.update(read_at=timezone.now())
        return Response({'updated': updated}, status=status.HTTP_200_OK)
