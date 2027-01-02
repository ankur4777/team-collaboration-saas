import django.db.models.deletion
from django.conf import settings
from django.db import migrations, models
import workspace.models


class Migration(migrations.Migration):
    dependencies = [('workspace', '0078_organization_name_color')]
    operations = [
        migrations.CreateModel(
            name='TaskDiscussionEntry',
            fields=[
                ('id', models.UUIDField(default=workspace.models.make_id, editable=False, primary_key=True, serialize=False)),
                ('kind', models.CharField(choices=[('comment','Comment'),('update','Update')], max_length=12)),
                ('body', models.TextField(max_length=4000)),
                ('created_at', models.DateTimeField(auto_now_add=True)),
                ('author', models.ForeignKey(null=True, on_delete=django.db.models.deletion.SET_NULL, related_name='task_discussion_entries', to=settings.AUTH_USER_MODEL)),
                ('parent', models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.CASCADE, related_name='replies', to='workspace.taskdiscussionentry')),
                ('task', models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name='discussion_entries', to='workspace.employeetask')),
            ],
            options={'ordering':['-created_at','-id'], 'indexes':[models.Index(fields=['task','created_at'],name='idx_task_discussion_date')]},
        ),
    ]
