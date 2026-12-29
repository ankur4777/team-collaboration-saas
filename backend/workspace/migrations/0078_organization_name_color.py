from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [('workspace', '0077_chatmessage_card')]
    operations = [migrations.AddField(model_name='organization', name='name_color', field=models.CharField(default='#172033', max_length=7))]
