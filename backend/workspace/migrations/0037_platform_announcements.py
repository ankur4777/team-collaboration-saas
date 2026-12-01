from django.conf import settings
from django.db import migrations, models
import django.db.models.deletion
import workspace.models


class Migration(migrations.Migration):
    dependencies = [('workspace', '0036_platform_configuration')]
    operations = [
        migrations.CreateModel(
            name='PlatformAnnouncement',
            fields=[
                ('id', models.UUIDField(default=workspace.models.make_id, editable=False, primary_key=True, serialize=False)),
                ('title', models.CharField(max_length=160)),
                ('body', models.TextField(max_length=2000)),
                ('severity', models.CharField(choices=[('info','Information'),('important','Important')], default='info', max_length=12)),
                ('is_active', models.BooleanField(default=True)),
                ('created_at', models.DateTimeField(auto_now_add=True)),
                ('organization', models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.CASCADE, related_name='platform_announcements', to='workspace.organization')),
                ('actor', models.ForeignKey(on_delete=django.db.models.deletion.PROTECT, related_name='published_announcements', to=settings.AUTH_USER_MODEL)),
            ],
            options={'ordering':['-created_at','-pk']},
        ),
    ]
