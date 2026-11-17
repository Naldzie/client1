# backend/exams/views.py
from django.db import transaction
from django.db.models import Avg
from rest_framework import generics, permissions, status
from rest_framework.exceptions import NotFound, PermissionDenied, ValidationError
from rest_framework.response import Response
from rest_framework.views import APIView
from accounts.activity import log_activity
from accounts.permissions import (
    IsSuperAdmin, IsInstructor, CanConfigureExams, CanTakeExams,
    apply_dept_scope, apply_major_scope, apply_monitor_scope,
)
from .models import (
    Choice, Exam, ExamAttempt, ExamConfig, Question, count_attempts, in_progress_attempt,
)
from .serializers import (
    ExamAttemptSerializer, ExamConfigSerializer, ExamSerializer, QuestionSerializer,
)
from .sets import ensure_student_can_take, plan_by_exam_id, student_exam_plan


# ── Student side ────────────────────────────────────────────────────────────

class ExamListCreateView(generics.ListAPIView):
    """Listahan ng 'active' exams para sa students. Paggawa ng exam ay sa /instructor/exams lang.
    Student: ang exam lang ng naka-assign na set niya bawat category (GenEd/ProfEd/Major),
    kasama ang lock status (sunod-sunod ang pag-unlock)."""
    serializer_class = ExamSerializer
    permission_classes = [permissions.IsAuthenticated, CanTakeExams]

    def _plan(self):
        if not hasattr(self, '_plan_cache'):
            self._plan_cache = student_exam_plan(self.request.user)
        return self._plan_cache

    def get_queryset(self):
        qs = (
            Exam.objects.filter(is_active=True, status='active')
            .prefetch_related('questions__choices', 'questions__created_by')
            .order_by('-created_at')
        )
        qs = apply_dept_scope(qs, self.request.user)
        qs = apply_major_scope(qs, self.request.user)
        if self.request.user.role == 'user':
            qs = qs.filter(id__in=list(plan_by_exam_id(self._plan()).keys()))
        return qs

    def get_serializer_context(self):
        context = super().get_serializer_context()
        if self.request.user.role == 'user':
            context['exam_plan'] = plan_by_exam_id(self._plan())
        return context


class StudentExamPlanView(APIView):
    """GET /exams/plan — ang naka-assign na set, status at lock ng bawat category."""
    permission_classes = [permissions.IsAuthenticated, CanTakeExams]

    def get(self, request):
        if request.user.role != 'user':
            return Response({'categories': []})
        categories = []
        for entry in student_exam_plan(request.user):
            exam = entry['exam']
            categories.append({
                'category': entry['category'],
                'label': entry['label'],
                'set_number': entry['set_number'],
                'set_count': entry['set_count'],
                'completed': entry['completed'],
                'in_progress': entry['in_progress'],
                'locked': entry['locked'],
                'locked_reason': entry['locked_reason'],
                'exam': None if exam is None else {
                    'id': exam.id,
                    'title': exam.title,
                    'question_count': exam.questions.count(),
                    'duration_minutes': exam.duration_minutes,
                },
            })
        return Response({'categories': categories})


class ExamDetailView(generics.RetrieveAPIView):
    """Read-only. Edit/delete ng exam ay sa /instructor/exams/<id> lang.
    Student: ang naka-assign at naka-unlock na exam lang."""
    serializer_class = ExamSerializer
    permission_classes = [permissions.IsAuthenticated]

    def get_queryset(self):
        qs = Exam.objects.prefetch_related('questions__choices', 'questions__created_by')
        qs = apply_dept_scope(qs, self.request.user)
        return apply_major_scope(qs, self.request.user)

    def get_object(self):
        exam = super().get_object()
        # Naka-save na attempt (save & resume) = puwede pa ring ituloy
        if in_progress_attempt(self.request.user, exam) is None:
            ensure_student_can_take(self.request.user, exam)
        return exam


class ExamAttemptListCreateView(generics.ListCreateAPIView):
    serializer_class = ExamAttemptSerializer
    permission_classes = [permissions.IsAuthenticated]

    def get_queryset(self):
        # select_related: kasama ang set_number ng exam sa bawat attempt (GWA note)
        return ExamAttempt.objects.filter(user=self.request.user).select_related('exam')

    def create(self, request, *args, **kwargs):
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        exam = serializer.validated_data.get('exam')

        if exam is not None:
            # Final submit: dapat sagot na lahat, maliban kung naubos ang oras (auto_submit).
            detail = serializer.validated_data.get('detail') or {}
            total = len(detail.get('questions') or [])
            answered = len(detail.get('answers') or {})
            if not serializer.validated_data.get('auto_submit') and answered < total:
                raise ValidationError({
                    'detail': f'Answer all questions before submitting ({answered} of {total} answered). '
                              'Use "Save & Exit" to continue later.'
                })

            # Tinatapos ang naka-save na attempt — hindi bagong attempt.
            existing = in_progress_attempt(request.user, exam)
            if existing is None:
                ensure_student_can_take(request.user, exam)
            if existing is not None:
                serializer = self.get_serializer(existing, data=request.data)
                serializer.is_valid(raise_exception=True)
                serializer.save(user=request.user, status=ExamAttempt.STATUS_SUBMITTED)
                return Response(serializer.data, status=status.HTTP_201_CREATED)

            _check_attempt_limit(request.user, exam)

        serializer.save(user=request.user, status=ExamAttempt.STATUS_SUBMITTED)
        return Response(serializer.data, status=status.HTTP_201_CREATED)


def _check_attempt_limit(user, exam):
    limit = ExamConfig.load().maxAttempts  # 0 = unlimited
    if limit > 0 and count_attempts(user, exam) >= limit:
        raise PermissionDenied(f'You have reached the maximum of {limit} attempt(s) for this exam.')


class ExamProgressView(APIView):
    """Save & resume ng exam.
    GET  → ang naka-save na progress (404 kung wala).
    POST → i-save ang progress: {question_order: [ids], answers: {qid: choiceIdx}, time_taken_seconds}.
    Ang partial score ay naka-save sa server pero HINDI ibinabalik sa student."""
    permission_classes = [permissions.IsAuthenticated, CanTakeExams]

    def _exam(self, request, pk):
        qs = apply_major_scope(apply_dept_scope(Exam.objects.all(), request.user), request.user)
        exam = qs.filter(pk=pk, is_active=True, status='active').first()
        if exam is None:
            raise NotFound('Exam not found.')
        return exam

    @staticmethod
    def _payload(attempt):
        d = attempt.detail or {}
        return {
            'id': attempt.id,
            'status': attempt.status,
            'question_order': d.get('question_order', []),
            'answers': d.get('answers', {}),
            'time_taken_seconds': attempt.time_taken_seconds,
        }

    def get(self, request, pk):
        exam = self._exam(request, pk)
        attempt = in_progress_attempt(request.user, exam)
        if attempt is None:
            raise NotFound('No saved progress for this exam.')
        # Pag-continue: ang mga nasagot na ay naka-lock (hindi na lalabas ulit / hindi na mababago)
        detail = dict(attempt.detail or {})
        detail['locked'] = list((detail.get('answers') or {}).keys())
        attempt.detail = detail
        attempt.save(update_fields=['detail'])
        return Response(self._payload(attempt))

    def post(self, request, pk):
        exam = self._exam(request, pk)
        exam_qids = set(exam.questions.values_list('id', flat=True))

        try:
            order = [int(q) for q in request.data.get('question_order') or []]
            raw_answers = request.data.get('answers') or {}
            answers = {str(int(k)): int(v) for k, v in raw_answers.items()}
            time_taken = max(0, int(request.data.get('time_taken_seconds') or 0))
        except (TypeError, ValueError, AttributeError):
            raise ValidationError({'detail': 'Invalid progress data.'})

        order = [q for q in order if q in exam_qids] or list(exam_qids)
        answers = {k: v for k, v in answers.items() if int(k) in exam_qids}

        attempt = in_progress_attempt(request.user, exam)
        if attempt is None:
            ensure_student_can_take(request.user, exam)
            _check_attempt_limit(request.user, exam)
            attempt = ExamAttempt(
                user=request.user, exam=exam, status=ExamAttempt.STATUS_IN_PROGRESS,
                exam_type=exam.category.lower(), category=exam.category, label=exam.title,
                score=0, total=0, percentage=0,
            )
        else:
            # Hindi puwedeng baguhin ang sagot sa mga tanong na nasagot na bago mag-continue
            prev = attempt.detail or {}
            old = prev.get('answers', {})
            locked = prev.get('locked', [])
            answers = {**answers, **{k: old[k] for k in locked if k in old}}
            order = prev.get('question_order') or order  # fixed na ang randomized order
            time_taken = max(time_taken, attempt.time_taken_seconds)

        # Partial score (server-side) — naka-save pero hidden sa student hanggang matapos
        correct_ids = set(
            Choice.objects.filter(question_id__in=order, is_correct=True)
            .values_list('question_id', 'id')
        )
        choice_ids = {}
        for qid, cid in Choice.objects.filter(question_id__in=order).values_list('question_id', 'id').order_by('id'):
            choice_ids.setdefault(qid, []).append(cid)
        score = 0
        for k, idx in answers.items():
            ids = choice_ids.get(int(k), [])
            if 0 <= idx < len(ids) and (int(k), ids[idx]) in correct_ids:
                score += 1

        attempt.score = score
        attempt.total = len(order)
        attempt.percentage = round(score / len(order) * 100) if order else 0
        attempt.passed = False
        attempt.time_taken_seconds = time_taken
        attempt.detail = {
            'question_order': order, 'answers': answers,
            'locked': (attempt.detail or {}).get('locked', []),
        }
        attempt.save()
        return Response(self._payload(attempt), status=status.HTTP_200_OK)


class ExamAttemptDetailView(generics.RetrieveAPIView):
    """Single attempt with full detail (questions/answers) — para sa ResultsPage reload."""
    serializer_class = ExamAttemptSerializer
    permission_classes = [permissions.IsAuthenticated]

    def get_queryset(self):
        return ExamAttempt.objects.filter(user=self.request.user).select_related('exam')


class ExamConfigView(generics.RetrieveUpdateAPIView):
    serializer_class = ExamConfigSerializer

    def get_permissions(self):
        # Kahit sinong naka-login puwedeng bumasa (kailangan ng ExamPage/ExamSelectionPage
        # para sa shuffleQuestions). Super admin lang ang puwedeng mag-update.
        if self.request.method in permissions.SAFE_METHODS:
            return [permissions.IsAuthenticated()]
        return [IsSuperAdmin(), CanConfigureExams()]

    def get_object(self):
        return ExamConfig.load()

    def perform_update(self, serializer):
        before = ExamConfigSerializer(serializer.instance).data
        instance = serializer.save()
        after = ExamConfigSerializer(instance).data
        changes = [f'{k}: {before[k]} → {after[k]}' for k in after if k in before and before[k] != after[k]]
        if changes:
            log_activity(
                self.request, 'exam_config.update',
                'Updated global exam configuration — ' + '; '.join(changes),
                category='exams',
            )


# ── Instructor side ─────────────────────────────────────────────────────────

class InstructorDashboardView(generics.GenericAPIView):
    permission_classes = [IsInstructor]

    def get(self, request):
        exams = Exam.objects.filter(created_by=request.user)

        questions_count = sum(e.questions.count() for e in exams)
        active_exams_count = exams.filter(status='active').count()

        categories = list(exams.values_list('category', flat=True).distinct())
        attempts = ExamAttempt.objects.filter(category__in=categories)
        # Students na kapareho ng major ng instructor (kung wala, department lang) —
        # pareho ng scope ng Student Monitoring page
        attempts = apply_monitor_scope(attempts, request.user)
        students_monitored = attempts.values('user').distinct().count()
        avg_score = attempts.aggregate(avg=Avg('percentage'))['avg'] or 0

        stats = [
            {'label': 'Questions in Bank', 'value': str(questions_count),
             'sub': f'{exams.count()} exam(s) total', 'icon': 'BookOpen', 'color': 'blue'},
            {'label': 'Active Exams', 'value': str(active_exams_count),
             'sub': f'{exams.count()} created total', 'icon': 'ClipboardList', 'color': 'purple'},
            {'label': 'Students Monitored', 'value': str(students_monitored),
             'sub': 'Across all your exams', 'icon': 'Users', 'color': 'green'},
            {'label': 'Avg. Class Score', 'value': f'{round(avg_score)}%',
             'sub': 'All submissions', 'icon': 'TrendingUp', 'color': 'amber'},
        ]

        recent_exams = [
            {
                'name': e.title, 'category': e.category,
                'questions': e.questions.count(), 'duration': f'{e.duration_minutes} min',
                'status': e.status,
            }
            for e in exams.order_by('-created_at')[:4]
        ]

        return Response({'stats': stats, 'recent_exams': recent_exams}, status=status.HTTP_200_OK)


class InstructorExamListCreateView(generics.ListCreateAPIView):
    serializer_class = ExamSerializer
    permission_classes = [IsInstructor, CanConfigureExams]

    def get_queryset(self):
        return (
            Exam.objects.filter(created_by=self.request.user)
            .prefetch_related('questions__choices', 'questions__created_by')
            .order_by('-created_at')
        )

    def perform_create(self, serializer):
        # Ang department (para sa Major) ay hinahawakan ng ExamSerializer.validate
        exam = serializer.save(created_by=self.request.user)
        log_activity(
            self.request, 'exam.create',
            f'Created exam "{exam.title}" ({exam.category}'
            f'{", " + exam.major if exam.major else ""}, {exam.status}, {exam.questions.count()} items)',
            category='exams',
        )


class InstructorExamDetailView(generics.RetrieveUpdateDestroyAPIView):
    serializer_class = ExamSerializer
    permission_classes = [IsInstructor, CanConfigureExams]

    def get_queryset(self):
        return Exam.objects.filter(created_by=self.request.user)

    def perform_update(self, serializer):
        exam = serializer.save()
        log_activity(
            self.request, 'exam.update',
            f'Updated exam "{exam.title}" ({exam.category}'
            f'{", " + exam.major if exam.major else ""}, {exam.status}, {exam.questions.count()} items)',
            category='exams',
        )

    def perform_destroy(self, instance):
        title, category = instance.title, instance.category
        instance.delete()
        log_activity(
            self.request, 'exam.delete', f'Deleted exam "{title}" ({category})',
            category='exams',
        )


class InstructorQuestionListCreateView(generics.ListCreateAPIView):
    serializer_class = QuestionSerializer

    def get_queryset(self):
        user = self.request.user
        qs = Question.objects.select_related('created_by').prefetch_related('choices')
        # Instructor: sariling uploads lang. Student (fallback pool ng ExamPage):
        # shared + sariling department lang para sa Major.
        if user.role == 'instructor':
            qs = qs.filter(created_by=user)
        else:
            qs = apply_dept_scope(qs, user)
            qs = apply_major_scope(qs, user)
        return qs.order_by('id')  # upload order, para tumugma ang numbering sa Question Bank

    def get_permissions(self):
        if self.request.method == 'POST':
            return [IsInstructor(), CanConfigureExams()]
        return [permissions.IsAuthenticated()]

    def get_serializer_context(self):
        return {'request': self.request}

    def perform_create(self, serializer):
        serializer.save(created_by=self.request.user)


class InstructorQuestionDetailView(generics.RetrieveUpdateDestroyAPIView):
    serializer_class = QuestionSerializer
    permission_classes = [IsInstructor, CanConfigureExams]

    def get_queryset(self):
        # Hindi puwedeng mag-edit/mag-delete ng question ng ibang instructor
        return Question.objects.filter(created_by=self.request.user)

    def get_serializer_context(self):
        return {'request': self.request}

    def perform_destroy(self, instance):
        label = instance.text[:60]
        instance.delete()
        log_activity(
            self.request, 'question.delete', f'Deleted question "{label}"',
            category='exams',
        )


class InstructorQuestionBulkCreateView(APIView):
    """Import mula PDF — tumatanggap ng listahan ng questions."""
    permission_classes = [IsInstructor, CanConfigureExams]

    def post(self, request):
        items = request.data.get('questions', [])
        if not isinstance(items, list):
            raise ValidationError({'questions': 'Expected a list of questions.'})
        created = []
        # Lahat o wala: kapag may isang mali (hal. lampas na sa 180 ang set), walang mase-save
        with transaction.atomic():
            for item in items:
                serializer = QuestionSerializer(data=item, context={'request': request})
                serializer.is_valid(raise_exception=True)
                question = serializer.save(created_by=request.user)
                created.append(QuestionSerializer(question).data)
        if created:
            log_activity(
                request, 'question.import', f'Imported {len(created)} question(s) to the question bank',
                category='exams',
            )
        return Response({'created': created}, status=status.HTTP_201_CREATED)


class InstructorQuestionBulkDeleteView(APIView):
    """Delete ng maraming question nang sabay. Sariling questions lang ng instructor."""
    permission_classes = [IsInstructor, CanConfigureExams]

    def _ids(self, request):
        data = request.data
        if isinstance(data, list):
            raw = data
        else:
            raw = data.get('ids') or data.get('question_ids') or data.get('questionIds') or []
        return [int(i) for i in raw if str(i).isdigit()]

    def post(self, request):
        ids = self._ids(request)
        qs = Question.objects.filter(created_by=request.user, id__in=ids)
        deleted = qs.count()
        qs.delete()
        if deleted:
            log_activity(
                request, 'question.bulk_delete', f'Deleted {deleted} question(s) from the question bank',
                category='exams',
            )
        return Response({'deleted': deleted, 'ids': ids}, status=status.HTTP_200_OK)

    delete = post  