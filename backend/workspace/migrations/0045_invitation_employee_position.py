from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [('workspace', '0044_invitation_employee_details')]

    operations = [
        migrations.AddField(
            model_name='invitation',
            name='job_title',
            field=models.CharField(blank=True, max_length=100),
        ),
    ]
