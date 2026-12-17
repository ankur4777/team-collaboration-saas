from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [('workspace', '0064_department_chat_scope')]
    operations = [
        migrations.AddField(
            model_name='workspacefile', name='share_scope',
            field=models.CharField(choices=[('workspace', 'Entire workspace'), ('selected', 'Selected recipients')],
                                   default='workspace', max_length=12),
        ),
        migrations.AddField(
            model_name='workspacefile', name='shared_members',
            field=models.ManyToManyField(blank=True, related_name='received_workspace_files', to='workspace.organizationmember'),
        ),
        migrations.AddField(
            model_name='workspacefile', name='shared_departments',
            field=models.ManyToManyField(blank=True, related_name='received_workspace_files', to='workspace.department'),
        ),
    ]
