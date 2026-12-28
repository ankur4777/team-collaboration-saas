from django.db import migrations, models

class Migration(migrations.Migration):
    dependencies = [('workspace', '0074_chat_message_recent_index')]
    operations = [
        migrations.AddField(
            model_name='employeetask',
            name='completed_at',
            field=models.DateTimeField(blank=True, null=True),
        ),
    ]
