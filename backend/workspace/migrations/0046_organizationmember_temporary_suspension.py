from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [('workspace', '0045_invitation_employee_position')]

    operations = [
        migrations.AddField(
            model_name='organizationmember',
            name='suspended_until',
            field=models.DateTimeField(blank=True, null=True),
        ),
        migrations.AddField(
            model_name='organizationmember',
            name='suspension_reason',
            field=models.CharField(blank=True, max_length=500),
        ),
    ]
