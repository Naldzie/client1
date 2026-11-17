# backend/exams/sets.py
"""
Pag-take ng exam sets para sa students.

- Bawat category (GenEd, ProfEd, Major) ay may hanggang 3 set. Malaya ang
  pagpili ng category (walang category-to-category lock), pero ANTAS-ANTAS ang
  unlock ng set: kailangan munang matapos ang Set 1 ng LAHAT ng category na may
  naka-publish na Set 1 bago mag-unlock ang Set 2 kahit alin — at ang Set 2 ng
  lahat bago mag-unlock ang Set 3, atbp.
- Ang backend ang pumipili ng kasalukuyang set bawat category (ang pinakamababang
  set na hindi pa niya na-submit) at siya ring naglalagay ng `locked`/`locked_reason`.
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


def _level_gate(pool, submitted_pairs, set_number):
    """Set N (N ≥ 2): naka-unlock lang kapag na-submit na ang Set (N - 1) ng
    LAHAT ng category na may naka-publish na Set (N - 1) — kasama ang sarili niya.

    Ibinabalik ang listahan ng mga "Category Set N-1" na kulang pa (para sa
    locked_reason). Kung walang kulang — o kung walang Set (N - 1) na naka-publish
    kahit saan — naka-unlock ito (walang patayang deadlock).

    Ang required ay hinuhulaan mula sa KASALUKUYANG pool, kaya kung na-delete
    ang isang Set 1 exam ay hindi na ito humaharang.
    """
    if set_number <= 1:
        return []
    prev = set_number - 1
    required = {(c, prev) for (c, s) in {(e.category, e.set_number) for e in pool} if s == prev}
    # Ganto kaikli ang label: "GenEd Set 1, ProfEd Set 1" (ang maikling code ng
    # category — iyon din ang nakikita sa badge ng student portal), nakaayos
    # ayon sa CATEGORY_ORDER.
    order = {c: i for i, c in enumerate(CATEGORY_ORDER)}
    missing = sorted(
        required - set(submitted_pairs), key=lambda p: (order.get(p[0], len(order)), p[1])
    )
    return [f'{c} Set {prev}' for c, _s in missing]


def student_exam_plan(user):
    """
    Ibinabalik ang isang entry bawat category:
      {category, label, set_number, set_count, exam, completed, in_progress,
       locked, locked_reason}
    `exam` = ang exam ng kasalukuyang set — ang pinakamababang set na hindi pa
    na-submit (kung may naka-save na attempt, iyon muna). Kung tapos na ang lahat
    ng set, ang huling set ang ipinapakita (para sa display/history).

    `locked` = True kapag ang kasalukuyang set ay Set ≥ 2 at may kulang pa na
    Set (N - 1) sa ibang category (tingnan ang `_level_gate`).
    """
    pool = list(_student_exam_pool(user))
    submitted_pairs, in_progress_exam_ids, submitted_categories = _set_progress(user)

    plan = []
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
        in_progress = bool(exam and exam.id in in_progress_exam_ids)

        # Antas-antas na unlock: Set 1 ng lahat muna bago ang Set 2, atbp.
        # (Ang naka-save nang in-progress ay puwede pa ring maipagpatuloy.)
        missing = (
            [] if exam is None or completed or in_progress
            else _level_gate(pool, submitted_pairs, exam.set_number)
        )

        entry = {
            'category': category,
            'label': CATEGORY_LABELS.get(category, category),
            'set_number': set_number,
            'set_count': len(available_sets),
            'exam': exam,
            'completed': completed,
            'in_progress': in_progress,
            'locked': bool(missing),
            'locked_reason': (
                f'Finish {", ".join(missing)} first to unlock Set {exam.set_number}.'
                if missing else ''
            ),
        }
        plan.append(entry)
    return plan


def plan_by_exam_id(plan):
    return {entry['exam'].id: entry for entry in plan if entry['exam'] is not None}


def ensure_student_can_take(user, exam):
    """Student lang: dapat ang kasalukuyang set ng category niya, at dapat
    na-unlock na ito — Set 1 ng LAHAT ng category muna bago ang Set 2, atbp.
    (tingnan ang `_level_gate`). Malaya ang pagpili ng category."""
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
