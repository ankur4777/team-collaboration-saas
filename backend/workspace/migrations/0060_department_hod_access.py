from django.db import migrations, models
import django.db.models.deletion


class Migration(migrations.Migration):
    dependencies = [('workspace', '0059_call_push_subscription')]
    operations = [
        migrations.AddField(
            model_name='department', name='head_member',
            field=models.OneToOneField(null=True, blank=True, on_delete=django.db.models.deletion.SET_NULL, related_name='headed_department', to='workspace.organizationmember'),
        ),
        migrations.AddField(model_name='department', name='hod_modules', field=models.JSONField(default=list, blank=True)),
    ]
