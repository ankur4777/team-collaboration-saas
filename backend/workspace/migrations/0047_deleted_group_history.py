import django.db.models.deletion
from django.db import migrations, models
import workspace.models


class Migration(migrations.Migration):
    dependencies = [
        ('workspace', '0046_organizationmember_temporary_suspension'),
    ]

    operations = [
        migrations.CreateModel(
            name='DeletedGroupHistory',
            fields=[
                ('id', models.UUIDField(default=workspace.models.make_id, editable=False, primary_key=True, serialize=False)),
                ('deleted_by_name', models.CharField(max_length=150)),
                ('deleted_by_email', models.EmailField(max_length=254)),
                ('deleted_by_role', models.CharField(max_length=16)),
                ('group_title', models.CharField(max_length=100)),
                ('group_created_at', models.DateTimeField()),
                ('deleted_at', models.DateTimeField(auto_now_add=True)),
                ('workspace_admin_visible', models.BooleanField(default=False)),
                ('participants', models.JSONField(default=list)),
                ('messages', models.JSONField(default=list)),
                ('deleted_by', models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.SET_NULL, related_name='deleted_groups', to='workspace.user')),
                ('organization', models.ForeignKey(on_delete=django.db.models.deletion.PROTECT, related_name='deleted_group_history', to='workspace.organization')),
            ],
            options={'ordering': ['-deleted_at', '-pk']},
        ),
        migrations.AddIndex(
            model_name='deletedgrouphistory',
            index=models.Index(fields=['organization', 'deleted_at'], name='deleted_group_org_date'),
        ),
    ]
