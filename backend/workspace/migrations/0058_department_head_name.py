from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [('workspace', '0057_chat_calls_presence')]

    operations = [
        migrations.AddField(
            model_name='department',
            name='head_name',
            field=models.CharField(blank=True, default='', max_length=150),
        ),
    ]
