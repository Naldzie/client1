# backend/exams/tests.py
"""
Regression tests para sa set gate sa student portal:
- Lahat ng category (GenEd, ProfEd, Major) ay Set 1 muna — kahit bagong account.
- Kailangan munang matapos ang Set 1 ng LAHAT ng category bago mag-unlock ang
  Set 2 kahit alin, at ang Set 2 ng lahat bago ang Set 3 (atbp.).
- Malaya ang pagpili ng category (walang category-to-category lock).
"""
from django.test import TestCase
from rest_framework.test import APIClient

from accounts.models import User
from .models import Choice, Exam, ExamAttempt, Question


def publish_exam(instructor, category, set_number, major=None, department=None):
    """Active na exam na may isang question (4 choices)."""
    exam = Exam.objects.create(
        title=f'{category} Set {set_number}',
        category=category,
        set_number=set_number,
        status='active',
        is_active=True,
        created_by=instructor,
        major=major,
        department=department,
    )
    question = Question.objects.create(
        text=f'{category} Set {set_number} question',
        category=category,
        set_number=set_number,
        major=major,
        created_by=instructor,
    )
    for i in range(4):
        Choice.objects.create(question=question, text=f'Choice {i}', is_correct=(i == 0))
    exam.questions.add(question)
    return exam


def submit_attempt(student, exam):
    return ExamAttempt.objects.create(
        user=student, exam=exam,
        exam_type=exam.category.lower(), category=exam.category, label=exam.title,
        score=1, total=1, percentage=100, status=ExamAttempt.STATUS_SUBMITTED,
    )


class InstructorDashboardStatsTests(TestCase):
    """Dashboard ng instructor: wala nang 'Avg. Class Score' na tile."""

    def setUp(self):
        self.instructor = User.objects.create_user(
            email='dashinstructor@example.com', name='Instructor', password='pass12345',
            role='instructor', department='CIT', major='Computer Programming',
        )
        self.client = APIClient()
        self.client.force_authenticate(user=self.instructor)

    def test_avg_class_score_removed_from_dashboard(self):
        response = self.client.get('/api/instructor/dashboard')
        self.assertEqual(response.status_code, 200)
        labels = [s['label'] for s in response.json()['stats']]
        self.assertNotIn('Avg. Class Score', labels)
        self.assertEqual(
            labels, ['Questions in Bank', 'Active Exams', 'Students Monitored'],
        )


class StudentPortalTestCase(TestCase):
    """Karaniwang setup: isang instructor, isang bagong student (walang attempt)."""

    def setUp(self):
        self.instructor = User.objects.create_user(
            email='instructor@example.com', name='Instructor', password='pass12345',
            role='instructor', department='CIT', major='Computer Programming',
        )
        # Bagong account: walang kahit isang attempt
        self.student = User.objects.create_user(
            email='newstudent@example.com', name='New Student', password='pass12345',
            role='user', department='CIT', major='Computer Programming',
        )
        self.client = APIClient()
        self.client.force_authenticate(user=self.student)

    def get(self, url):
        return self.client.get(url)

    def assertLocked(self, exam):
        self.assertEqual(self.get(f'/api/exams/{exam.id}').status_code, 403, exam.title)

    def assertOpen(self, exam):
        self.assertEqual(self.get(f'/api/exams/{exam.id}').status_code, 200, exam.title)


class StudentSetOrderTests(StudentPortalTestCase):
    def setUp(self):
        super().setUp()
        self.gened1 = publish_exam(self.instructor, 'GenEd', 1)
        self.gened2 = publish_exam(self.instructor, 'GenEd', 2)
        self.gened3 = publish_exam(self.instructor, 'GenEd', 3)
        self.profed1 = publish_exam(self.instructor, 'ProfEd', 1)
        self.major1 = publish_exam(
            self.instructor, 'Major', 1,
            major='Computer Programming', department='CIT',
        )

    # ── Bagong account ───────────────────────────────────────────────────────
    def test_new_account_plan_starts_at_set_1(self):
        data = self.get('/api/exams/plan').json()
        gened = next(e for e in data['categories'] if e['category'] == 'GenEd')
        self.assertEqual(gened['set_number'], 1)
        self.assertFalse(gened['locked'])
        self.assertFalse(gened['in_progress'])

    def test_new_account_list_only_contains_set_1(self):
        ids = {e['id'] for e in self.get('/api/exams').json()}
        self.assertEqual(ids, {self.gened1.id, self.profed1.id, self.major1.id})

    def test_new_account_cannot_open_set_2_or_3(self):
        self.assertLocked(self.gened2)
        self.assertLocked(self.gened3)

    def test_new_account_cannot_start_set_2(self):
        response = self.client.post(
            f'/api/exams/{self.gened2.id}/progress',
            {'question_order': [], 'answers': {}, 'time_taken_seconds': 0},
            format='json',
        )
        self.assertEqual(response.status_code, 403)

    def test_new_account_cannot_submit_set_2(self):
        response = self.client.post(
            '/api/exams/history',
            {
                'exam': self.gened2.id,
                'exam_type': 'gened',
                'category': 'GenEd',
                'label': self.gened2.title,
                'score': 1, 'total': 1, 'percentage': 100,
                'detail': {'questions': [], 'answers': {}},
            },
            format='json',
        )
        self.assertEqual(response.status_code, 403)

    # ── Category free choice ─────────────────────────────────────────────────
    def test_new_account_can_open_any_category_first(self):
        self.assertOpen(self.gened1)
        self.assertOpen(self.profed1)
        self.assertOpen(self.major1)

    def test_new_account_can_start_set_1_of_any_category(self):
        response = self.client.post(
            f'/api/exams/{self.major1.id}/progress',
            {'question_order': [], 'answers': {}, 'time_taken_seconds': 0},
            format='json',
        )
        self.assertEqual(response.status_code, 200)

    # ── GWA note: saan galing ang score ──────────────────────────────────────
    def test_attempt_history_includes_set_number(self):
        submit_attempt(self.student, self.gened1)
        submit_attempt(self.student, self.profed1)

        data = self.get('/api/exams/history').json()
        self.assertEqual({(a['category'], a['set_number']) for a in data},
                         {('GenEd', 1), ('ProfEd', 1)})

    # ── Set 2 needs every published Set 1 ────────────────────────────────────
    def test_set_2_unlocks_only_after_all_set_1_submitted(self):
        submit_attempt(self.student, self.gened1)
        # GenEd Set 1 pa lang — hinihintay pa ang ProfEd at Major Set 1
        self.assertLocked(self.gened2)

        submit_attempt(self.student, self.profed1)
        self.assertLocked(self.gened2)

        submit_attempt(self.student, self.major1)
        self.assertOpen(self.gened2)
        # Set 3: kailangan ng Set 2 ng lahat (GenEd Set 2 lang ang naka-publish)
        self.assertLocked(self.gened3)

        submit_attempt(self.student, self.gened2)
        self.assertOpen(self.gened3)

        data = self.get('/api/exams/plan').json()
        gened = next(e for e in data['categories'] if e['category'] == 'GenEd')
        self.assertEqual(gened['set_number'], 3)
        self.assertFalse(gened['locked'])


class CrossCategoryLevelGateTests(StudentPortalTestCase):
    """Set 1 ng GenEd + ProfEd + Major muna bago ang Set 2 ng kahit alin, atbp."""

    def setUp(self):
        super().setUp()
        self.exams = {}
        for category in ('GenEd', 'ProfEd', 'Major'):
            for set_number in (1, 2, 3):
                major = 'Computer Programming' if category == 'Major' else None
                department = 'CIT' if category == 'Major' else None
                self.exams[(category, set_number)] = publish_exam(
                    self.instructor, category, set_number, major=major, department=department,
                )

    def exam(self, category, set_number):
        return self.exams[(category, set_number)]

    def finish_all(self, set_number):
        for category in ('GenEd', 'ProfEd', 'Major'):
            submit_attempt(self.student, self.exam(category, set_number))

    def test_new_account_can_take_every_set_1(self):
        for category in ('GenEd', 'ProfEd', 'Major'):
            self.assertOpen(self.exam(category, 1))

    def test_new_account_cannot_take_any_set_2(self):
        for category in ('GenEd', 'ProfEd', 'Major'):
            self.assertLocked(self.exam(category, 2))

    def test_set_2_unlocks_after_all_set_1(self):
        self.finish_all(1)
        for category in ('GenEd', 'ProfEd', 'Major'):
            self.assertOpen(self.exam(category, 2))

    def test_partial_set_1_keeps_set_2_locked(self):
        submit_attempt(self.student, self.exam('GenEd', 1))
        submit_attempt(self.student, self.exam('ProfEd', 1))
        # Major Set 1 pa ang kulang — walang Set 2 ang puwedeng simulan
        for category in ('GenEd', 'ProfEd', 'Major'):
            self.assertLocked(self.exam(category, 2))

    def test_plan_marks_locked_set_with_pending_reason(self):
        submit_attempt(self.student, self.exam('GenEd', 1))
        data = self.get('/api/exams/plan').json()
        gened = next(e for e in data['categories'] if e['category'] == 'GenEd')
        self.assertEqual(gened['set_number'], 2)
        self.assertTrue(gened['locked'])
        self.assertIn('ProfEd Set 1', gened['locked_reason'])
        self.assertIn('Major Set 1', gened['locked_reason'])
        # Natapos na ang GenEd Set 1 — hindi na kasama sa hinihintay
        self.assertNotIn('GenEd Set 1', gened['locked_reason'])

    def test_locked_set_cannot_be_started_or_submitted(self):
        self.finish_all(1)
        # Set 2 ng lahat unlocked na, pero kulang pa ang Set 2 → nakakulong ang Set 3
        locked_exam = self.exam('Major', 3)
        self.assertLocked(locked_exam)

        response = self.client.post(
            f'/api/exams/{locked_exam.id}/progress',
            {'question_order': [], 'answers': {}, 'time_taken_seconds': 0},
            format='json',
        )
        self.assertEqual(response.status_code, 403)

        response = self.client.post(
            '/api/exams/history',
            {
                'exam': locked_exam.id,
                'exam_type': 'major',
                'category': 'Major',
                'label': locked_exam.title,
                'score': 1, 'total': 1, 'percentage': 100,
                'detail': {'questions': [], 'answers': {}},
            },
            format='json',
        )
        self.assertEqual(response.status_code, 403)

    def test_set_3_unlocks_only_after_all_set_2(self):
        self.finish_all(1)
        for category in ('GenEd', 'ProfEd', 'Major'):
            self.assertLocked(self.exam(category, 3))
            self.assertOpen(self.exam(category, 2))

        self.finish_all(2)
        for category in ('GenEd', 'ProfEd', 'Major'):
            self.assertOpen(self.exam(category, 3))
