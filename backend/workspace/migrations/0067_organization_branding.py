from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [('workspace', '0066_department_module_overrides')]

    operations = [
        migrations.AddField(
            model_name='organization',
            name='logo',
            field=models.FileField(blank=True, default='', upload_to='organization-logos/'),
        ),
        migrations.AddField(
            model_name='organization',
            name='logo_updated_at',
            field=models.DateTimeField(blank=True, null=True),
        ),
    ]
