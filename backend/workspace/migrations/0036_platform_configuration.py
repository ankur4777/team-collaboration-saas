from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [('workspace', '0035_subscription_plans')]
    operations = [
        migrations.CreateModel(
            name='PlatformConfiguration',
            fields=[
                ('id', models.PositiveSmallIntegerField(default=1, editable=False, primary_key=True, serialize=False)),
                ('platform_name', models.CharField(default='TeamWorkspace', max_length=80)),
                ('issuer_name', models.CharField(blank=True, max_length=140)),
                ('support_email', models.EmailField(blank=True, max_length=254)),
                ('business_website', models.URLField(blank=True, max_length=250)),
                ('default_currency', models.CharField(default='CAD', max_length=3)),
                ('updated_at', models.DateTimeField(auto_now=True)),
            ],
        ),
    ]
