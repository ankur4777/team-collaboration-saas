import django.db.models.deletion
import django.utils.timezone
from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [('workspace', '0072_workspace_file_read_by')]

    operations = [
        migrations.CreateModel(
            name='PresenceConnection',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('tab_id', models.UUIDField()),
                ('foreground', models.BooleanField(default=True)),
                ('seen_at', models.DateTimeField(db_index=True, default=django.utils.timezone.now)),
                ('organization', models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name='+', to='workspace.organization')),
                ('session', models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name='presence_connections', to='workspace.accountsession')),
            ],
            options={'constraints': [models.UniqueConstraint(fields=('session', 'tab_id'), name='unique_session_presence_tab')]},
        ),
    ]
