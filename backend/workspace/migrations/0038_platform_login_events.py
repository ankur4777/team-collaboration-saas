from django.conf import settings
from django.db import migrations, models
import django.db.models.deletion
import workspace.models


class Migration(migrations.Migration):
    dependencies = [('workspace', '0037_platform_announcements')]
    operations = [
        migrations.CreateModel(
            name='PlatformLoginEvent',
            fields=[
                ('id', models.UUIDField(default=workspace.models.make_id, editable=False, primary_key=True, serialize=False)),
                ('outcome', models.CharField(choices=[('success','Success'),('failed','Failed')], max_length=12)),
                ('ip_address', models.GenericIPAddressField(blank=True, null=True)),
                ('user_agent', models.CharField(blank=True, max_length=255)),
                ('created_at', models.DateTimeField(auto_now_add=True)),
                ('user', models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name='platform_login_events', to=settings.AUTH_USER_MODEL)),
            ],
            options={'ordering':['-created_at','-pk'],'indexes':[models.Index(fields=['user','created_at'],name='platform_login_user_date')]},
        ),
    ]
