import uuid
from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [('workspace', '0043_organizationmember_department')]

    operations = [
        migrations.AddField(
            model_name='employeetask',
            name='assignment_batch_id',
            field=models.UUIDField(default=uuid.uuid4, editable=False),
        ),
        migrations.AddField(
            model_name='employeetask',
            name='assignment_type',
            field=models.CharField(choices=[('employee', 'Employee'), ('team', 'Team'), ('department', 'Department')], default='employee', max_length=12),
        ),
        migrations.AddField(
            model_name='employeetask',
            name='assignment_target_name',
            field=models.CharField(blank=True, default='', max_length=140),
        ),
    ]
