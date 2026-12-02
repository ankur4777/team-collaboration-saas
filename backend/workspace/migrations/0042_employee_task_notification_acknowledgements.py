from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [('workspace', '0041_employee_task_seen_at')]

    operations = [
        migrations.AddField(
            model_name='employeetask',
            name='assignment_dismissed_at',
            field=models.DateTimeField(blank=True, null=True),
        ),
        migrations.AddField(
            model_name='employeetask',
            name='seen_notification_dismissed_at',
            field=models.DateTimeField(blank=True, null=True),
        ),
    ]
