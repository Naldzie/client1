# backend/accounts/models.py
import os
import uuid
from datetime import timedelta

from django.conf import settings
from django.contrib.auth.models import AbstractBaseUser, BaseUserManager, PermissionsMixin
from django.db import models
from django.utils import timezone


# ── Majors per department ──────────────────────────────────────────────────
# Student: isa lang ang major (pinipili sa registration). Major exams/questions
# ay naka-tag sa isa sa mga ito, at ang department ay hinuhulaan mula sa major.
MAJORS_BY_DEPARTMENT = {
    'CTE': [
        'Mathematics',
        'English',
        'Filipino',
        'Science',
        'Social Studies',
        'Physical Education',
    ],
    'CIT': [
        'Automotive Technology',
        'Computer Programming',
        'Construction/Civil Technology',
        'Electrical Technology',
        'Electronics Technology',
        'Food Services Management',
        'Mechanical Technology',
        'Industrial Arts',
    ],
}

MAJOR_CHOICES = tuple(
    (m, m) for majors in MAJORS_BY_DEPARTMENT.values() for m in majors
)


def majors_for(department):
    return MAJORS_BY_DEPARTMENT.get(department, [])


def department_of_major(major):
    for dept, majors in MAJORS_BY_DEPARTMENT.items():
        if major in majors:
            return dept
    return None


def profile_photo_upload_to(instance, filename):
    """profile_photos/<user id>/<random>.<ext> — random name para hindi ma-cache ang luma."""
    ext = os.path.splitext(filename)[1].lower() or '.jpg'
    return f'profile_photos/{instance.pk or "new"}/{uuid.uuid4().hex}{ext}'


class UserManager(BaseUserManager):
    def create_user(self, email, name, password=None, role='user', department=None, major=None):
        if not email:
            raise ValueError('Users must have an email address.')
        if not name:
            raise ValueError('Users must have a name.')

        user = self.model(
            email=self.normalize_email(email), name=name, role=role,
            department=department, major=major or None,
        )
        user.set_password(password)
        user.save(using=self._db)
        return user

    def create_superuser(self, email, name, password=None):
        user = self.create_user(email=email, name=name, password=password, role='admin')
        user.is_staff = True
        user.is_superuser = True
        user.save(using=self._db)
        return user


class User(AbstractBaseUser, PermissionsMixin):
    ROLE_ADMIN = 'admin'
    ROLE_INSTRUCTOR = 'instructor'
    ROLE_STUDENT = 'user'

    ROLE_CHOICES = (
        (ROLE_ADMIN, 'Admin'),
        (ROLE_INSTRUCTOR, 'Instructor'),
        (ROLE_STUDENT, 'Student'),
    )

    DEPT_CIT = 'CIT'
    DEPT_CTE = 'CTE'
    DEPARTMENT_CHOICES = (
        (DEPT_CIT, 'College of Industrial Technology'),
        (DEPT_CTE, 'College of Teacher Education'),
    )

    email = models.EmailField(unique=True)
    name = models.CharField(max_length=255)
    role = models.CharField(max_length=20, choices=ROLE_CHOICES, default=ROLE_STUDENT)

    # Student/Instructor: CIT o CTE.
    # Admin: CIT/CTE = department admin; walang laman = super admin.
    department = models.CharField(max_length=10, choices=DEPARTMENT_CHOICES, blank=True, null=True)

    # Student lang: ang major niya (tugma sa department). Instructor/admin: walang laman.
    major = models.CharField(max_length=40, choices=MAJOR_CHOICES, blank=True, null=True)

    # Existing accounts stay True. Bagong self-registered students ay False hanggang ma-verify.
    email_verified = models.BooleanField(default=True)

    # Profile photo (optional). FileField dahil walang Pillow; vina-validate sa MeView.
    photo = models.FileField(upload_to=profile_photo_upload_to, max_length=255, blank=True, null=True)

    is_active = models.BooleanField(default=True)
    is_staff = models.BooleanField(default=False)
    date_joined = models.DateTimeField(auto_now_add=True)

    objects = UserManager()

    USERNAME_FIELD = 'email'
    REQUIRED_FIELDS = ['name']

    def __str__(self):
        return f'{self.name} <{self.email}> ({self.role})'

    @property
    def is_super_admin(self):
        # Admin na walang department = super admin
        return self.role == self.ROLE_ADMIN and not self.department


def default_role_permissions():
    return {
        'admin': {
            'viewDashboard': True,
            'manageUsers': True,
            'configureExams': True,
            'viewReports': True,
            'manageAccess': True,
            'manageSettings': True,
            'takeExams': False,
            'viewReviewModules': True,
        },
        'instructor': {
            'viewDashboard': True,
            'manageUsers': False,
            'configureExams': True,
            'viewReports': True,
            'manageAccess': False,
            'manageSettings': False,
            'takeExams': False,
            'viewReviewModules': True,
        },
        'user': {
            'viewDashboard': True,
            'manageUsers': False,
            'configureExams': False,
            'viewReports': False,
            'manageAccess': False,
            'manageSettings': False,
            'takeExams': True,
            'viewReviewModules': True,
        },
    }


class RolePermission(models.Model):
    """Singleton row — laging pk=1. Role permission matrix dito nakatago."""
    permissions = models.JSONField(default=default_role_permissions)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        verbose_name = "Role Permissions"
        verbose_name_plural = "Role Permissions"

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
        return "Role Permission Matrix"


class SystemSettings(models.Model):
    """Singleton row — laging pk=1. Global platform settings dito nakatago."""
    systemName = models.CharField(max_length=255, default='EduAssess')
    institution = models.CharField(max_length=255, default='PRMSU — Iba Campus')
    department = models.CharField(max_length=255, default='College of Teacher Education')
    supportEmail = models.EmailField(default='support@prmsu.edu.ph')

    maintenanceMode = models.BooleanField(default=False)
    registrationOpen = models.BooleanField(default=True)
    emailNotifications = models.BooleanField(default=True)
    auditLogging = models.BooleanField(default=True)

    sessionTimeout = models.PositiveIntegerField(default=60)

    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        verbose_name = "System Settings"
        verbose_name_plural = "System Settings"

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
        return "System Settings"


# Mga permission na puwedeng galawin ng department admin para sa sarili niyang department.
# Ang super admin ang nagtatakda ng "ceiling" (RolePermission); ang department admin
# ay puwede lang mag-off ng mga ito para sa instructors/students ng department niya.
DEPT_CONTROLLABLE = {
    'instructor': ['viewDashboard', 'configureExams', 'viewReports', 'viewReviewModules'],
    'user': ['viewDashboard', 'takeExams', 'viewReviewModules'],
}


def default_department_permissions():
    return {role: {key: True for key in keys} for role, keys in DEPT_CONTROLLABLE.items()}


class DepartmentPermission(models.Model):
    """Isang row per department (CIT / CTE). Default: lahat naka-on (sakop pa rin ng ceiling ng super admin)."""
    department = models.CharField(max_length=10, choices=User.DEPARTMENT_CHOICES, unique=True)
    permissions = models.JSONField(default=default_department_permissions)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        verbose_name = "Department Permissions"
        verbose_name_plural = "Department Permissions"

    @classmethod
    def load(cls, department):
        obj, _created = cls.objects.get_or_create(department=department)
        return obj

    def __str__(self):
        return f"{self.department} Permissions"


class ActivityLog(models.Model):
    """
    Audit trail. Super admin lang ang may access.
    Naka-snapshot ang pangalan/email/role ng actor para mababasa pa rin
    ang log kahit ma-delete na ang account.
    `department` = department na apektado ng action (None = global).
    """
    actor = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='activity_logs',
    )
    actor_name = models.CharField(max_length=255, blank=True)
    actor_email = models.CharField(max_length=255, blank=True)
    actor_role = models.CharField(max_length=20, blank=True)
    actor_department = models.CharField(max_length=10, blank=True, null=True)

    department = models.CharField(max_length=10, blank=True, null=True, db_index=True)
    category = models.CharField(max_length=30, db_index=True)
    action = models.CharField(max_length=60)
    description = models.TextField()
    ip_address = models.GenericIPAddressField(blank=True, null=True)
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)

    class Meta:
        ordering = ['-created_at', '-id']

    def __str__(self):
        return f'[{self.created_at:%Y-%m-%d %H:%M}] {self.actor_email or "system"} — {self.action}'


class EmailVerification(models.Model):
    """Isang active 6-digit code per user. Naka-hash ang code.

    purpose: kung ano ang sinasaklawan ng code —
      'email'  = email verification (bagong registration)
      'reset'  = forgot-password / password reset
    Hindi puwedeng gamitin ang reset code sa verify-email, at vice versa.
    """
    PURPOSE_EMAIL = 'email'
    PURPOSE_RESET = 'reset'
    PURPOSE_CHOICES = (
        (PURPOSE_EMAIL, 'Email verification'),
        (PURPOSE_RESET, 'Password reset'),
    )

    user = models.OneToOneField(User, on_delete=models.CASCADE, related_name='email_verification')
    purpose = models.CharField(max_length=20, choices=PURPOSE_CHOICES, default=PURPOSE_EMAIL)
    code_hash = models.CharField(max_length=128)
    expires_at = models.DateTimeField()
    attempts = models.PositiveSmallIntegerField(default=0)
    last_sent_at = models.DateTimeField(default=timezone.now)

    def __str__(self):
        return f'{self.get_purpose_display()} for {self.user.email}'


# ── Login attempt limit ────────────────────────────────────────────────────
# 5 failed attempts = 1 warning; 5 more = 2nd warning; 5 more = 1-day ban.
# Binubura ang lahat ng counter kapag nag-login nang tama, at awtomatikong
# nare-reset kung 24 oras nang walang maling subok.
LOGIN_ATTEMPTS_PER_WARNING = 5   # attempts per warning stage
LOGIN_MAX_WARNINGS = 3           # 3rd warning = ban
LOGIN_BAN_DURATION = timedelta(days=1)
LOGIN_ATTEMPT_WINDOW = timedelta(hours=24)


class LoginAttempt(models.Model):
    """Isang row per email — dito naka-track ang failed logins at warnings."""
    email = models.EmailField(unique=True, db_index=True)
    failed_attempts = models.PositiveIntegerField(default=0)
    # 0 = walang warning, 1 = 1st warning, 2 = 2nd warning, 3 = banned
    warning_level = models.PositiveSmallIntegerField(default=0)
    banned_until = models.DateTimeField(null=True, blank=True)
    updated_at = models.DateTimeField(auto_now=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        verbose_name = "Login Attempt"
        verbose_name_plural = "Login Attempts"

    @property
    def attempts_remaining(self):
        """Ilang attempt pa bago ang susunod na warning/ban."""
        if self.warning_level >= LOGIN_MAX_WARNINGS:
            return 0
        used = self.failed_attempts % LOGIN_ATTEMPTS_PER_WARNING
        return LOGIN_ATTEMPTS_PER_WARNING - used if used else LOGIN_ATTEMPTS_PER_WARNING

    def is_banned(self, now=None):
        return bool(self.banned_until and self.banned_until > (now or timezone.now()))

    @classmethod
    def ban_state(cls, email, now=None):
        """Tinitingnan kung banned pa ang email. Ibinabalik ang record kung kailangan."""
        now = now or timezone.now()
        record = cls.objects.filter(email=email).first()
        if not record:
            return None, None
        if record.is_banned(now):
            return record, record
        if record.banned_until and record.banned_until <= now:
            # Tapos na ang 1-day ban — bagong simula
            record.delete()
            return None, None
        if now - record.updated_at > LOGIN_ATTEMPT_WINDOW:
            # Matagal nang walang subok — hindi na patas ang lumang bilang
            record.failed_attempts = 0
            record.warning_level = 0
            record.save()
        return record, None

    @classmethod
    def register_failure(cls, email, now=None):
        """Nagdaragdag ng isang failed attempt. Ibinabalik (record, code, payload)."""
        now = now or timezone.now()
        record, banned = cls.ban_state(email, now)
        if banned:
            return banned, 'banned', None

        if record is None:
            # get_or_create: ligtas kahit sabay ang dalawang request
            record, _ = cls.objects.get_or_create(email=email)
        record.failed_attempts += 1
        level = record.failed_attempts // LOGIN_ATTEMPTS_PER_WARNING

        if level >= LOGIN_MAX_WARNINGS:
            record.warning_level = LOGIN_MAX_WARNINGS
            record.banned_until = now + LOGIN_BAN_DURATION
            record.save()
            return record, 'banned', None

        if level > record.warning_level:
            record.warning_level = level
            record.save()
            return record, f'warning_{level}', None

        record.save()
        return record, 'invalid_credentials', None

    @classmethod
    def clear(cls, email):
        """Linisin ang mga counter kapag successful ang login."""
        cls.objects.filter(email=email).delete()

    def __str__(self):
        return f'{self.email} — {self.failed_attempts} failed, warning {self.warning_level}'


class Notification(models.Model):
    """In-app notification (bell sa admin header). Hal. kapag nag-upload ng review module ang instructor."""
    recipient = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='notifications',
    )
    kind = models.CharField(max_length=40, db_index=True)
    title = models.CharField(max_length=255)
    message = models.TextField(blank=True)
    link = models.CharField(max_length=255, blank=True)
    department = models.CharField(max_length=10, blank=True, null=True)
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)
    read_at = models.DateTimeField(blank=True, null=True)

    class Meta:
        ordering = ['-created_at', '-id']

    def __str__(self):
        return f'{self.recipient.email}: {self.title}'
