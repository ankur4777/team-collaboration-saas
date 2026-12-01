from django.db import migrations, models
import django.db.models.deletion


class Migration(migrations.Migration):
    dependencies = [('workspace', '0038_platform_login_events')]
    operations = [
        migrations.AlterField(
            model_name='platformauditentry', name='organization',
            field=models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.PROTECT,
                related_name='platform_audit_entries', to='workspace.organization'),
        ),
    ]
