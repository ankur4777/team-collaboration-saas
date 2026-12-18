from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [('workspace', '0066_department_module_overrides')]

    operations = [
        migrations.AddField(
            model_name='meetingattendee',
            name='joined_at',
            field=models.DateTimeField(blank=True, null=True),
        ),
        migrations.AddField(
            model_name='meetingattendee',
            name='skip_reason',
            field=models.CharField(blank=True, max_length=500),
        ),
    ]
