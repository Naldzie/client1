# backend/accounts/management/commands/seed_roles.py
"""
Seeder para sa bawat role — para makapag-test agad nang walang manual na paggawa ng account.

Ginagawa nito:
  1. Mga singleton row na kailangan ng app:
     - RolePermission  (Access Control matrix)
     - SystemSettings  (Settings page)
     - DepartmentPermission (CIT / CTE)
  2. Isang account bawat role/department, lahat may parehong password:
     - super admin (admin, walang department)
     - CIT admin   / CTE admin   (department admin)
     - CIT instructor / CTE instructor (may major, required ng backend)
     - CIT student / CTE student (may department + major, gaya ng registration)
  3. ilang sample ActivityLog entry para hindi empty ang Activity Log page

Usage:
  python manage.py seed_roles
  python manage.py seed_roles --password MyPass123!
  python manage.py seed_roles --role instructor
  python manage.py seed_roles --reset        # buruin muna ang mga seeded account

Ligtas patakbuhin nang paulit-ulit — update-or-create kada email.
"""
from django.contrib.auth import get_user_model
from django.core.management.base import BaseCommand

from accounts.activity import log_activity
from accounts.models import (
    ActivityLog, DepartmentPermission, RolePermission, SystemSettings, majors_for,
)

User = get_user_model()

DEFAULT_PASSWORD = 'EduAssess123!'

# Mga major na gagamitin ng seeded instructors/students (dapat tugma sa department).
SAMPLE_MAJORS = {
    'CIT': 'Computer Programming',
    'CTE': 'Mathematics',
}


def _first_major(department):
    """Fallback kung hindi available ang Sample major sa department."""
    majors = majors_for(department)
    return SAMPLE_MAJORS.get(department) if SAMPLE_MAJORS.get(department) in majors else (
        majors[0] if majors else None
    )


# (key, email, name, role, department, major)
SEED_ACCOUNTS = [
    ('superadmin', 'superadmin@edassess.test', 'Super Admin',
     User.ROLE_ADMIN, None, None),

    ('cit_admin', 'admin.cit@edassess.test', 'CIT Department Admin',
     User.ROLE_ADMIN, 'CIT', None),
    ('cte_admin', 'admin.cte@edassess.test', 'CTE Department Admin',
     User.ROLE_ADMIN, 'CTE', None),

    ('cit_instructor', 'instructor.cit@edassess.test', 'CIT Instructor',
     User.ROLE_INSTRUCTOR, 'CIT', _first_major('CIT')),
    ('cte_instructor', 'instructor.cte@edassess.test', 'CTE Instructor',
     User.ROLE_INSTRUCTOR, 'CTE', _first_major('CTE')),

    ('cit_student', 'student.cit@edassess.test', 'CIT Student',
     User.ROLE_STUDENT, 'CIT', _first_major('CIT')),
    ('cte_student', 'student.cte@edassess.test', 'CTE Student',
     User.ROLE_STUDENT, 'CTE', _first_major('CTE')),
]

# Sample audit entries — para may makita sa Activity Log page agad.
SAMPLE_LOGS = [
    ('auth.login', 'auth', None,
     'Signed in: Super Admin <superadmin@edassess.test> (admin)'),
    ('user.create', 'users', 'CIT',
     'Created account: CIT Instructor <instructor.cit@edassess.test> (instructor, CIT)'),
    ('user.create', 'users', 'CTE',
     'Created account: CTE Student <student.cte@edassess.test> (user, CTE, Mathematics)'),
    ('exam.publish', 'exams', 'CIT',
     'Published exam: Sample CIT Mock Exam'),
    ('module.upload', 'modules', 'CTE',
     'Uploaded module: ProfEd_150-Item_Mock_Exam.pdf'),
]


class Command(BaseCommand):
    help = "Seed one account per role (plus the singleton permission/settings rows) for local testing."

    def add_arguments(self, parser):
        parser.add_argument(
            '--password', default=DEFAULT_PASSWORD,
            help=f'Password para sa lahat ng seeded account (default: {DEFAULT_PASSWORD})',
        )
        parser.add_argument(
            '--role', choices=['admin', 'instructor', 'user'],
            help='Seeded account lang na may role na ito ang gawin.',
        )
        parser.add_argument(
            '--reset', action='store_true',
            help='Burahin muna ang mga existing na seeded account bago ulit gumawa.',
        )

    # ── helpers ──────────────────────────────────────────────────────────────
    def _seed_singletons(self):
        """RolePermission / SystemSettings / DepartmentPermission — kailangan ng app."""
        RolePermission.load()
        SystemSettings.load()
        created = []
        for dept in ('CIT', 'CTE'):
            obj, was_created = DepartmentPermission.objects.get_or_create(department=dept)
            if was_created:
                created.append(dept)

        self.stdout.write('Singleton rows: RolePermission, SystemSettings, DepartmentPermission')
        if created:
            self.stdout.write(self.style.SUCCESS(
                f'  + DepartmentPermission created for: {", ".join(created)}'
            ))

    def _seed_users(self, password, only_role=None, reset=False):
        rows = [r for r in SEED_ACCOUNTS if only_role is None or r[3] == only_role]
        created, updated, skipped = [], [], []

        if reset:
            emails = [r[1] for r in rows]
            deleted, _ = User.objects.filter(email__in=emails).delete()
            if deleted:
                self.stdout.write(f'  - Reset: removed {deleted} existing seeded row(s).')

        for key, email, name, role, department, major in rows:
            # Major rules (tugma sa backend/views.py):
            #   - instructor: KAILANGAN ng major na tugma sa department
            #   - student:    may major (pinipili sa registration) — ginagamit sa scoping
            #   - admin:      walang major (department lang ang gamit)
            if role == User.ROLE_ADMIN:
                major = None
            else:
                major = major or _first_major(department)

            if not department and role != User.ROLE_ADMIN:
                skipped.append(email)
                continue

            defaults = {
                'name': name,
                'role': role,
                'department': department,
                'major': major,
                'is_active': True,
                'email_verified': True,
                'is_staff': role in (User.ROLE_ADMIN, User.ROLE_INSTRUCTOR),
                # Super admin lang ang superuser (admin na walang department).
                'is_superuser': role == User.ROLE_ADMIN and not department,
            }

            user = User.objects.filter(email__iexact=email).first()
            if user:
                for field, value in defaults.items():
                    setattr(user, field, value)
                user.set_password(password)
                user.save()
                updated.append(email)
            else:
                user = User.objects.create_user(
                    email=email, name=name, password=password,
                    role=role, department=department, major=major,
                )
                for field in ('is_staff', 'is_superuser'):
                    setattr(user, field, defaults[field])
                user.save()
                created.append(email)

        if created:
            self.stdout.write(self.style.SUCCESS(f'  + Created {len(created)} account(s).'))
        if updated:
            self.stdout.write(f'  ~ Updated {len(updated)} existing account(s) (password reset).')
        if skipped:
            self.stdout.write(self.style.WARNING(
                f'  ! Skipped {len(skipped)} row(s) walang valid department: {", ".join(skipped)}'
            ))

    def _seed_activity_logs(self):
        """Isang beses lang — hindi nauulit kada patakbo."""
        if ActivityLog.objects.exists():
            self.stdout.write('ActivityLog: may laman na, hinayaan na lang.')
            return

        for action, category, department, description in SAMPLE_LOGS:
            ActivityLog.objects.create(
                actor=None,
                actor_name='System Seeder',
                actor_email='system@edassess.test',
                actor_role='admin',
                actor_department=None,
                department=department,
                category=category,
                action=action,
                description=description,
                ip_address=None,
            )
        self.stdout.write(self.style.SUCCESS(
            f'  + Created {len(SAMPLE_LOGS)} sample ActivityLog entry(ies).'
        ))

    def _print_credentials(self, password):
        rows = [r for r in SEED_ACCOUNTS]
        width = max(len(r[1]) for r in rows)

        self.stdout.write('')
        self.stdout.write(self.style.SUCCESS('== Seeded accounts ' + '=' * 58))
        for _key, email, name, role, department, major in rows:
            label = role if not department else f'{role} ({department})'
            if major:
                label += f' / {major}'
            self.stdout.write(f'  {email:<{width}}  {label:<28}  {name}')
        self.stdout.write('=' * 76)
        self.stdout.write(f'  Password (lahat): {password}')
        self.stdout.write('')

    # ── main ─────────────────────────────────────────────────────────────────
    def handle(self, *args, **options):
        password = options['password']
        only_role = options['role']
        reset = options['reset']

        if len(password) < 8:
            self.stdout.write(self.style.WARNING(
                'Password ay mas maikli sa 8 characters — tatanggihan ito ng Django validators.'
            ))

        self.stdout.write('Seeding singletons...')
        self._seed_singletons()

        self.stdout.write('Seeding accounts...')
        self._seed_users(password, only_role=only_role, reset=reset)

        if only_role is None:
            self.stdout.write('Seeding sample activity logs...')
            self._seed_activity_logs()

            # Record ang mismong seeding sa audit trail (kahit naka-off ang auditLogging).
            # Isang beses lang — para hindi dumami kada patakbo.
            if not ActivityLog.objects.filter(action='system.seed').exists():
                log_activity(
                    None, 'system.seed',
                    'Seeded role accounts for local testing.',
                    category='general', force=True,
                )

        self._print_credentials(password)
        self.stdout.write(self.style.SUCCESS('OK - Seed complete.'))
