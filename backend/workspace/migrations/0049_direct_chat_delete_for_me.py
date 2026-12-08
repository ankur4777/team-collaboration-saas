from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [('workspace', '0048_add_workspace_admins_to_groups')]

    operations = [
        migrations.AddField(
            model_name='chatparticipant',
            name='deleted_at',
            field=models.DateTimeField(blank=True, null=True),
        ),
        migrations.AddField(
            model_name='deletedgrouphistory',
            name='kind',
            field=models.CharField(default='group', max_length=8),
        ),
    ]
