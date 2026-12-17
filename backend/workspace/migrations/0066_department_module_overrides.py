from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [('workspace', '0065_workspace_file_recipients')]
    operations = [
        migrations.AddField(
            model_name='organizationmember', name='department_module_overrides',
            field=models.JSONField(blank=True, default=dict),
        ),
    ]
