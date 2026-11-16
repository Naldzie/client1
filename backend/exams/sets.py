# backend/exams/sets.py
"""
Sunod-sunod na pag-take ng exam sets para sa students.

- Bawat category (GenEd → ProfEd → Major) ay may hanggang 3 set, at sunod-sunod
  itong tinetake: dapat ma-submit muna ang Set 1 bago ma-unlock ang Set 2, at ang
  Set 2 bago ang Set 3. Ang backend ang pumipili ng kasalukuyang set bawat student
  (ang pinakamababang set na hindi pa niya na-submit) — hindi na random.
- Naka-lock ang isang category hangga't hindi pa natapos ang lahat ng set ng
  naunang category (kung may available na exam sa naunang category).
"""
from rest_framework.exceptions import PermissionDenied

from accounts.permissions import apply_dept_scope, apply_major_scope
from .models import CATEGORY_ORDER, Exam, ExamAttempt

CATEGORY_LABELS = dict(Exam.CATEGORY_CHOICES)


def _student_exam_pool(user):
    qs = Exam.objects.filter(is_active=True, status='active').order_by('-created_at', '-id')
    return apply_major_scope(apply_dept_scope(qs, user), user)


def _set_progress(user):
    """(submitted_pairs, in_progress_exam_ids, submitted_categories).

    - submitted_pairs: set ng (category, set_number) na may submitted nang attempt
      ang student. Ang attempt na walang exam (na-delete) ay nasa
      submitted_categories lang — hindi maisasama sa kung anong set.
    - in_progress_exam_ids: exams na may naka-save pang hindi pa tapos na attempt
      (save & resume) — dapat iyon muna ang ipagpatuloy.
    """
    submitted_pairs = set(
        ExamAttempt.objects.filter(user=user, exam__isnull=False)
        .values_list('exam__category', 'exam__set_number')
    )
    in_progress_exam_ids = set(
        ExamAttempt.all_objects
        .filter(user=user, status=ExamAttempt.STATUS_IN_PROGRESS)
        .values_list('exam_id', flat=True)
    )
    submitted_categories = set(
        ExamAttempt.objects.filter(user=user).values_list('category', flat=True).distinct()
    )
    return submitted_pairs, in_progress_exam_ids, submitted_categories


def student_exam_plan(user):
    """
    Ibinabalik ang isang entry bawat category, sunod-sunod:
      {category, label, set_number, set_count, exam, completed, in_progress,
       locked, locked_reason}
    `exam` = ang exam ng kasalukuyang set — ang pinakamababang set na hindi pa
    na-submit (kung may naka-save na attempt, iyon muna). Kung tapos na ang lahat
    ng set, ang huling set ang ipinapakita (para sa display/history).
    """
    pool = list(_student_exam_pool(user))
    submitted_pairs, in_progress_exam_ids, submitted_categories = _set_progress(user)

    plan = []
    blocker = None  # unang category na may exam pero hindi pa tapos lahat ng set
    for category in CATEGORY_ORDER:
        exams = [e for e in pool if e.category == category]
        # Pinakabagong exam bawat set (naka-order na ang pool sa -created_at)
        exam_by_set = {}
        for e in exams:
            exam_by_set.setdefault(e.set_number, e)
        available_sets = sorted(exam_by_set)

        done_sets = {s for (c, s) in submitted_pairs if c == category}
        remaining = [s for s in available_sets if s not in done_sets]

        # Kasalukuyang set: (1) ang may naka-save na attempt, (2) ang pinakamababang
        # set na hindi pa na-submit, (3) kung tapos na — ang huling set (display lang).
        exam = next((e for e in exams if e.id in in_progress_exam_ids), None)
        if exam is None and remaining:
            exam = exam_by_set[remaining[0]]
        if exam is None and available_sets:
            exam = exam_by_set[available_sets[-1]]

        set_number = exam.set_number if exam is not None else None
        completed = not remaining and (bool(available_sets) or category in submitted_categories)

        entry = {
            'category': category,
            'label': CATEGORY_LABELS.get(category, category),
            'set_number': set_number,
            'set_count': len(available_sets),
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
    """Student lang: ang exam ay dapat ang kasalukuyang (naka-unlock na) set niya."""
    if getattr(user, 'role', None) != 'user':
        return None
    plan = student_exam_plan(user)
    entry = plan_by_exam_id(plan).get(exam.id)
    if entry is not None:
        if entry['locked']:
            raise PermissionDenied(entry['locked_reason'])
        return entry

    # Ibang set ng kategorya — mas malinaw na mensahe kaysa "not assigned"
    cat_entry = next((e for e in plan if e['category'] == exam.category), None)
    label = CATEGORY_LABELS.get(exam.category, exam.category)
    submitted_pairs, _, _ = _set_progress(user)
    if (exam.category, exam.set_number) in submitted_pairs:
        raise PermissionDenied(f'You have already finished {label} Set {exam.set_number}.')
    if cat_entry is not None and cat_entry['set_number'] and exam.set_number > cat_entry['set_number']:
        raise PermissionDenied(
            f'Finish {label} Set {cat_entry["set_number"]} first to unlock Set {exam.set_number}.'
        )
    raise PermissionDenied('This exam is not assigned to you.')
