from django.db import migrations, models
import django.db.models.deletion


class Migration(migrations.Migration):
    dependencies = [('workspace', '0056_company_license_plan_timing')]
    operations = [
        migrations.AddField(model_name='meeting', name='is_chat_call', field=models.BooleanField(default=False)),
        migrations.AddField(model_name='meeting', name='chat_conversation', field=models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.SET_NULL, related_name='video_calls', to='workspace.chatconversation')),
        migrations.AddField(model_name='meeting', name='chat_answered_at', field=models.DateTimeField(blank=True, null=True)),
        migrations.AddField(model_name='accountsession', name='presence_organization', field=models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.SET_NULL, related_name='+', to='workspace.organization')),
        migrations.AddField(model_name='accountsession', name='presence_seen_at', field=models.DateTimeField(blank=True, null=True)),
    ]
