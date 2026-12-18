from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [('workspace', '0067_meeting_attendance')]

    operations = [
        migrations.AddField(
            model_name='billinginvoice',
            name='line_items',
            field=models.JSONField(blank=True, default=list),
        ),
    ]
