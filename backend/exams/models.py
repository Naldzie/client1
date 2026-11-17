# backend/exams/models.py
from django.conf import settings
from django.db import models
from accounts.models import User, MAJOR_CHOICES

# Para sa Major lang: 'CIT' | 'CTE' | 'BOTH'.
# Luma na ito (dati, per-department lang). Ang bagong Major exams/questions ay naka-tag
# sa isang `major`, at ang `department` ay hinuhulaan mula roon. Iniwan ang 'BOTH'
# para hindi masira ang mga lumang record.
MAJOR_TARGET_CHOICES = tuple(User.DEPARTMENT_CHOICES) + (('BOTH', 'Both CIT and CTE'),)

# Max na bilang ng questions sa iisang exam
MAX_QUESTIONS_PER_EXAM = 180

# Bawat category (GenEd/ProfEd/Major) ay may Set 1, 2 at 3 — tig-180 questions max
# bawat instructor (at bawat major para sa Major).
SET_CHOICES = ((1, 'Set 1'), (2, 'Set 2'), (3, 'Set 3'))
SET_NUMBERS = [n for n, _label in SET_CHOICES]
MAX_QUESTIONS_PER_SET = 180

# Pagkakasunod ng categories sa plan/display. Hindi ito lock: malaya ang pagpili
# ng category, pero ang set ang may gate — Set 1 ng lahat ng category bago ang
# Set 2 (tingnan ang exams/sets.py).
CATEGORY_ORDER = ['GenEd', 'ProfEd', 'Major']


class Question(models.Model):
    QUESTION_TYPES = (
        ('MCQ', 'Multiple Choice'),
        ('TF', 'True / False'),
    )
    CATEGORY_CHOICES = (
        ('GenEd', 'General Education'),
        ('ProfEd', 'Professional Education'),
        ('Major', 'Major / Specialization'),
    )
    DIFFICULTY_CHOICES = (
        ('Easy', 'Easy'),
        ('Medium', 'Medium'),
        ('Hard', 'Hard'),
    )

    text = models.TextField()
    question_type = models.CharField(max_length=10, choices=QUESTION_TYPES, default='MCQ')
    category = models.CharField(max_length=20, choices=CATEGORY_CHOICES, default='GenEd')
    subject = models.CharField(max_length=255, blank=True)
    difficulty = models.CharField(max_length=20, choices=DIFFICULTY_CHOICES, default='Medium')
    explanation = models.TextField(blank=True)
    points = models.IntegerField(default=1)
    set_number = models.PositiveSmallIntegerField(choices=SET_CHOICES, default=1, db_index=True)
    # Aplikable lang sa Major. Blank/null sa GenEd at ProfEd.
    department = models.CharField(
        max_length=10, choices=MAJOR_TARGET_CHOICES, blank=True, null=True
    )
    # Aplikable lang sa Major: Mathematics, English, Automotive Technology, atbp.
    major = models.CharField(max_length=40, choices=MAJOR_CHOICES, blank=True, null=True)
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        related_name='created_questions',
    )
    created_at = models.DateTimeField(auto_now_add=True)

    def __str__(self):
        return self.text[:50]


class Choice(models.Model):
    question = models.ForeignKey(Question, on_delete=models.CASCADE, related_name='choices')
    text = models.TextField()
    is_correct = models.BooleanField(default=False)
    # Bakit tama/mali ang choice na ito. Hiwalay sa Question.explanation. Optional.
    explanation = models.TextField(blank=True)

    def __str__(self):
        return self.text[:50]


class Exam(models.Model):
    CATEGORY_CHOICES = (
        ('GenEd', 'General Education'),
        ('ProfEd', 'Professional Education'),
        ('Major', 'Major / Specialization'),
    )
    STATUS_CHOICES = (
        ('draft', 'Draft'),
        ('active', 'Active'),
        ('completed', 'Completed'),
    )

    title = models.CharField(max_length=255)
    description = models.TextField(blank=True)
    category = models.CharField(max_length=20, choices=CATEGORY_CHOICES, default='GenEd')
    status = models.CharField(max_length=20, choices=STATUS_CHOICES, default='draft')
    set_number = models.PositiveSmallIntegerField(choices=SET_CHOICES, default=1, db_index=True)
    duration_minutes = models.IntegerField(default=60)
    # Exam Settings (per exam). null = sundin ang global Exam Config ng super admin.
    shuffle_questions = models.BooleanField(null=True, blank=True)
    shuffle_options = models.BooleanField(null=True, blank=True)
    show_results = models.BooleanField(null=True, blank=True)
    allow_review = models.BooleanField(null=True, blank=True)
    passing_score = models.IntegerField(default=75)
    is_active = models.BooleanField(default=True)
    questions = models.ManyToManyField(Question, related_name='exams', blank=True)
    # Aplikable lang sa Major exams.
    department = models.CharField(
        max_length=10, choices=MAJOR_TARGET_CHOICES, blank=True, null=True
    )
    # Aplikable lang sa Major exams: makikita lang ng mga student na kapareho ang major.
    major = models.CharField(max_length=40, choices=MAJOR_CHOICES, blank=True, null=True)
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name='created_exams'
    )
    created_at = models.DateTimeField(auto_now_add=True)

    def __str__(self):
        return self.title

    def effective_settings(self, config=None):
        """Exam Settings na talagang gagamitin: per-exam kung naka-set, kung hindi ay global."""
        config = config or ExamConfig.load()
        pick = lambda own, fallback: fallback if own is None else own  # noqa: E731
        return {
            'shuffle_questions': pick(self.shuffle_questions, config.shuffleQuestions),
            'shuffle_options': pick(self.shuffle_options, False),
            'show_results': pick(self.show_results, config.showResults),
            'allow_review': pick(self.allow_review, config.allowReview),
        }


class SubmittedAttemptManager(models.Manager):
    """Default: tapos na (submitted) na attempts lang. Ang in-progress (save & resume)
    ay hindi lumalabas sa history, results at reports hangga't hindi pa tapos."""
    def get_queryset(self):
        return super().get_queryset().filter(status=ExamAttempt.STATUS_SUBMITTED)


class ExamAttempt(models.Model):
    STATUS_IN_PROGRESS = 'in_progress'
    STATUS_SUBMITTED = 'submitted'
    STATUS_CHOICES = (
        (STATUS_IN_PROGRESS, 'In progress'),
        (STATUS_SUBMITTED, 'Submitted'),
    )

    CATEGORY_CHOICES = (
        ('GenEd', 'General Education'),
        ('ProfEd', 'Professional Education'),
        ('Major', 'Major / Specialization'),
    )

    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name='exam_attempts',
    )

    exam = models.ForeignKey(
        'Exam', null=True, blank=True, on_delete=models.SET_NULL, related_name='attempts'
    )
    exam_type = models.CharField(max_length=20)
    category = models.CharField(max_length=20, choices=CATEGORY_CHOICES)
    label = models.CharField(max_length=255)

    score = models.PositiveIntegerField()
    total = models.PositiveIntegerField()
    percentage = models.PositiveSmallIntegerField()
    passed = models.BooleanField(default=False)

    time_taken_seconds = models.PositiveIntegerField(default=0)
    auto_submit = models.BooleanField(default=False)

    subject_breakdown = models.JSONField(default=dict)

    # Full snapshot ng {questions, answers} para ma-reload ang ResultsPage.
    detail = models.JSONField(default=dict, blank=True)

    # in_progress: naka-save pero hindi pa tapos (hidden ang score sa student).
    # Sa in_progress, ang detail ay {question_order: [ids], answers: {qid: choiceIdx}}.
    status = models.CharField(max_length=20, choices=STATUS_CHOICES, default=STATUS_SUBMITTED)

    created_at = models.DateTimeField(auto_now_add=True)

    objects = SubmittedAttemptManager()      # default: submitted lang
    all_objects = models.Manager()           # kasama ang in_progress

    class Meta:
        ordering = ['-created_at']
        base_manager_name = 'all_objects'

    def __str__(self):
        return f'{self.user.email} — {self.label} — {self.percentage}%'


class StudentExamSet(models.Model):
    """LEGACY: dating random na assignment ng set (1/2/3) kada student kada category.
    Sunod-sunod na ngayon ang pag-take (Set 1 → Set 2 → Set 3, pinipili ng
    `exams/sets.py` ayon sa mga nasimulan nang attempt), kaya hindi na ito
    ginagamit. Iniwan lang ang table para sa lumang data."""
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='exam_sets',
    )
    category = models.CharField(max_length=20, choices=Exam.CATEGORY_CHOICES)
    set_number = models.PositiveSmallIntegerField(choices=SET_CHOICES)
    assigned_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=['user', 'category'], name='unique_student_set_per_category'),
        ]

    def __str__(self):
        return f'{self.user.email} — {self.category} Set {self.set_number}'


def default_exam_config():
    # Iniwan para sa mga lumang migration na maaaring tumutukoy dito.
    return {}


class ExamConfig(models.Model):
    """Singleton row — laging pk=1. Global exam settings dito nakatago."""
    genEd = models.PositiveIntegerField(default=120)
    profEd = models.PositiveIntegerField(default=180)
    major = models.PositiveIntegerField(default=180)

    autoSubmit = models.BooleanField(default=True)
    showResults = models.BooleanField(default=True)
    allowReview = models.BooleanField(default=False)
    shuffleQuestions = models.BooleanField(default=True)

    # 0 = unlimited
    maxAttempts = models.PositiveIntegerField(default=1)

    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        verbose_name = "Exam Configuration"
        verbose_name_plural = "Exam Configuration"

    def save(self, *args, **kwargs):
        self.pk = 1
        super().save(*args, **kwargs)

    def delete(self, *args, **kwargs):
        pass

    @classmethod
    def load(cls):
        obj, _created = cls.objects.get_or_create(pk=1)
        return obj

    def __str__(self):
        return "Global Exam Configuration"


def count_attempts(user, exam):
    """Ilang attempt na ang nagamit ng user sa exam na ito (kasama ang in-progress)."""
    return ExamAttempt.all_objects.filter(user=user, exam=exam).count()


def in_progress_attempt(user, exam):
    """Ang naka-save pero hindi pa tapos na attempt ng user sa exam na ito, kung meron."""
    return (
        ExamAttempt.all_objects
        .filter(user=user, exam=exam, status=ExamAttempt.STATUS_IN_PROGRESS)
        .order_by('-created_at')
        .first()
    )
