from django.conf import settings
from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [
        ('workspace', '0071_billing_schedule_local_time'),
    ]

    operations = [
        migrations.AddField(
            model_name='workspacefile',
            name='read_by',
            field=models.ManyToManyField(
                blank=True,
                related_name='workspace_files_read',
                to=settings.AUTH_USER_MODEL,
            ),
        ),
    ]
