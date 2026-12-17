from django.db import migrations, models
import django.db.models.deletion


class Migration(migrations.Migration):
    dependencies = [('workspace', '0063_hod_invitation_origin')]
    operations = [
        migrations.AddField(
            model_name='chatconversation', name='department',
            field=models.ForeignKey(null=True, blank=True, on_delete=django.db.models.deletion.PROTECT, related_name='chat_groups', to='workspace.department'),
        ),
    ]
