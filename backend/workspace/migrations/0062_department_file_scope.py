from django.db import migrations, models
import django.db.models.deletion


class Migration(migrations.Migration):
    dependencies = [('workspace', '0061_department_meeting_scope')]
    operations = [
        migrations.AddField(
            model_name='workspacefile', name='department',
            field=models.ForeignKey(null=True, blank=True, on_delete=django.db.models.deletion.PROTECT, related_name='shared_files', to='workspace.department'),
        ),
    ]
