from django.db import migrations, models

class Migration(migrations.Migration):
    dependencies = [('workspace', '0073_presence_connection')]
    operations = [
        migrations.AddIndex(
            model_name='chatmessage',
            index=models.Index(fields=['conversation', '-created_at', '-id'], name='chat_message_recent_idx'),
        ),
    ]
