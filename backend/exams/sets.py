# backend/exams/sets.py
"""
Set assignment at sequential unlocking para sa students.

- Bawat category (GenEd → ProfEd → Major) ay may hanggang 3 set. Ang backend ang
  pumipili ng isang set bawat student bawat category (ang set na may pinakakaunting
  naka-assign na student) at permanente na ito.
- Naka-lock ang isang category hangga't hindi pa na-submit ang naunang category
  (kung may available na exam sa naunang category).
"""
import random

from django.db import IntegrityError
from django.db.models import Count
from rest_framework.exceptions import PermissionDenied

from accounts.permissions import apply_dept_scope, apply_major_scope
from .models import CATEGORY_ORDER, Exam, ExamAttempt, StudentExamSet

CATEGORY_LABELS = dict(Exam.CATEGORY_CHOICES)


def _student_exam_pool(user):
    qs = Exam.objects.filter(is_active=True, status='active').order_by('-created_at', '-id')
    return apply_major_scope(apply_dept_scope(qs, user), user)


def _pick_set(category, available_sets):
    """Ang set na may pinakakaunting naka-assign na student (random kapag tabla)."""
    counts = dict(
        StudentExamSet.objects.filter(category=category, set_number__in=available_sets)
        .values('set_number').annotate(n=Count('id')).values_list('set_number', 'n')
    )
    fewest = min(counts.get(s, 0) for s in available_sets)
    return random.choice([s for s in available_sets if counts.get(s, 0) == fewest])


def _assigned_set(user, category, available_sets):
    assignment = StudentExamSet.objects.filter(user=user, category=category).first()
    if assignment and assignment.set_number not in available_sets:
        # Nawala ang exam ng set niya. Puwedeng ilipat kung wala pa siyang nasimulang
        # exam sa category na ito; kung meron na, mananatili ang set niya.
        started = ExamAttempt.all_objects.filter(user=user, category=category).exists()
        if started or not available_sets:
            return assignment.set_number
        assignment.delete()
        assignment = None
    if assignment:
        return assignment.set_number
    if not available_sets:
        return None
    try:
        assignment, _ = StudentExamSet.objects.get_or_create(
            user=user, category=category,
            defaults={'set_number': _pick_set(category, available_sets)},
        )
    except IntegrityError:  # sabay na request — kunin na lang ang nauna
        assignment = StudentExamSet.objects.get(user=user, category=category)
    return assignment.set_number


def student_exam_plan(user):
    """
    Ibinabalik ang isang entry bawat category, sunod-sunod:
      {category, label, set_number, exam, completed, in_progress, locked, locked_reason}
    `exam` = ang exam ng naka-assign na set (None kung wala pang na-publish).
    """
    pool = list(_student_exam_pool(user))
    submitted = set(
        ExamAttempt.objects.filter(user=user).values_list('category', flat=True).distinct()
    )
    in_progress_exam_ids = set(
        ExamAttempt.all_objects
        .filter(user=user, status=ExamAttempt.STATUS_IN_PROGRESS)
        .values_list('exam_id', flat=True)
    )

    plan = []
    blocker = None  # unang category na may exam pero hindi pa tapos
    for category in CATEGORY_ORDER:
        exams = [e for e in pool if e.category == category]
        available_sets = sorted({e.set_number for e in exams})
        set_number = _assigned_set(user, category, available_sets)
        exam = next((e for e in exams if e.set_number == set_number), None)
        completed = category in submitted

        entry = {
            'category': category,
            'label': CATEGORY_LABELS.get(category, category),
            'set_number': set_number,
            'exam': exam,
            'completed': completed,
            'in_progress': bool(exam and exam.id in in_progress_exam_ids),
            'locked': False,
            'locked_reason': '',
        }
        if blocker and not completed:
            entry['locked'] = True
            entry['locked_reason'] = f'Complete your {blocker} exam first to unlock this category.'
        plan.append(entry)

        if exam is not None and not completed and blocker is None:
            blocker = category
    return plan


def plan_by_exam_id(plan):
    return {entry['exam'].id: entry for entry in plan if entry['exam'] is not None}


def ensure_student_can_take(user, exam):
    """Student lang: ang exam ay dapat ang naka-assign na set niya at naka-unlock na."""
    if getattr(user, 'role', None) != 'user':
        return None
    entry = plan_by_exam_id(student_exam_plan(user)).get(exam.id)
    if entry is None:
        raise PermissionDenied('This exam is not assigned to you.')
    if entry['locked']:
        raise PermissionDenied(entry['locked_reason'])
    return entry
