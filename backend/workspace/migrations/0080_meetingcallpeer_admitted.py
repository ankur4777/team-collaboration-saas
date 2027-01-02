from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [('workspace', '0079_task_discussion_entry')]
    operations = [
        migrations.AddField(
            model_name='meetingcallpeer',
            name='admitted',
            field=models.BooleanField(default=False),
        ),
    ]
