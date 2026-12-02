from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [('workspace', '0040_organization_theme')]

    operations = [
        migrations.AddField(
            model_name='employeetask',
            name='seen_at',
            field=models.DateTimeField(blank=True, null=True),
        ),
    ]
