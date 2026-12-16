from django.db import migrations, models
import django.db.models.deletion
import workspace.models

class Migration(migrations.Migration):
    dependencies = [('workspace', '0058_department_head_name')]
    operations = [
        migrations.CreateModel(
            name='CallPushSubscription',
            fields=[
                ('id', models.UUIDField(primary_key=True, serialize=False, editable=False, default=workspace.models.make_id)),
                ('endpoint_hash', models.CharField(max_length=64, unique=True)),
                ('subscription', models.JSONField()),
                ('created_at', models.DateTimeField(auto_now_add=True)),
                ('organization', models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, to='workspace.organization')),
                ('session', models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, to='workspace.accountsession')),
            ],
        ),
    ]
