from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [('workspace', '0080_meetingcallpeer_admitted')]
    operations = [
        migrations.AddField(
            model_name='meetingattendee',
            name='chat_call_guest',
            field=models.BooleanField(default=False),
        ),
    ]
