from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [('workspace', '0076_merge_branding_task_completion')]
    operations = [migrations.AddField(model_name='chatmessage',name='card',field=models.JSONField(blank=True,null=True))]
