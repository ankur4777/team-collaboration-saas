from django.db import migrations, models
import django.db.models.deletion


class Migration(migrations.Migration):
    dependencies = [('workspace', '0060_department_hod_access')]
    operations = [
        migrations.AddField(
            model_name='meeting',
            name='department',
            field=models.ForeignKey(null=True, blank=True, on_delete=django.db.models.deletion.SET_NULL, related_name='scheduled_meetings', to='workspace.department'),
        ),
    ]
