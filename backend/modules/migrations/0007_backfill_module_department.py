"""
GenEd/ProfEd review modules na walang department (dati, nakikita ng CIT at CTE):
lagyan ng department ng nag-upload, para ang CTE uploads ay para sa CTE students
lang at ang CIT uploads ay para sa CIT students lang. Ang uploads ng super admin
(walang department) ay mananatiling para sa lahat.
"""
from django.db import migrations


def backfill(apps, schema_editor):
    Module = apps.get_model('modules', 'Module')
    qs = (
        Module.objects.filter(department__isnull=True, uploaded_by__isnull=False)
        .exclude(uploaded_by__department__isnull=True)
        .exclude(uploaded_by__department='')
        .select_related('uploaded_by')
    )
    for module in qs:
        module.department = module.uploaded_by.department
        module.save(update_fields=['department'])


class Migration(migrations.Migration):

    dependencies = [
        ('modules', '0006_alter_module_major'),
        ('accounts', '0012_notification'),
    ]

    operations = [
        migrations.RunPython(backfill, migrations.RunPython.noop),
    ]
