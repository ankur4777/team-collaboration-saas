from django.db import migrations, models
import workspace.models


class Migration(migrations.Migration):
    dependencies = [('workspace', '0034_chat_file_messages')]
    operations = [
        migrations.CreateModel(
            name='SubscriptionPlan',
            fields=[
                ('id', models.UUIDField(default=workspace.models.make_id, editable=False, primary_key=True, serialize=False)),
                ('name', models.CharField(max_length=80, unique=True)),
                ('description', models.CharField(blank=True, max_length=500)),
                ('currency', models.CharField(max_length=3)),
                ('monthly_price', models.DecimalField(decimal_places=2, max_digits=12)),
                ('yearly_price', models.DecimalField(decimal_places=2, max_digits=12)),
                ('seat_limit', models.PositiveIntegerField(blank=True, null=True)),
                ('storage_limit_mib', models.PositiveIntegerField(blank=True, null=True)),
                ('modules', models.JSONField(blank=True, default=list)),
                ('enforce_modules', models.BooleanField(default=True)),
                ('is_active', models.BooleanField(default=True)),
                ('created_at', models.DateTimeField(auto_now_add=True)),
                ('updated_at', models.DateTimeField(auto_now=True)),
            ],
            options={'ordering': ['name', 'pk']},
        ),
    ]
