import django.db.models.deletion
from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [('workspace', '0042_employee_task_notification_acknowledgements')]

    operations = [
        migrations.AddField(
            model_name='organizationmember',
            name='department',
            field=models.ForeignKey(
                blank=True,
                null=True,
                on_delete=django.db.models.deletion.SET_NULL,
                related_name='employees',
                to='workspace.department',
            ),
        ),
    ]
