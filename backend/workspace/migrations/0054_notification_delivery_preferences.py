from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [
        ('workspace', '0053_soft_delete_organization'),
    ]

    operations = [
        migrations.AddField(
            model_name='notificationpreference',
            name='task_notifications',
            field=models.BooleanField(default=True),
        ),
        migrations.AddField(
            model_name='notificationpreference',
            name='meeting_notifications',
            field=models.BooleanField(default=True),
        ),
        migrations.AddField(
            model_name='notificationpreference',
            name='sound_enabled',
            field=models.BooleanField(default=False),
        ),
        migrations.AddField(
            model_name='notificationpreference',
            name='desktop_notifications',
            field=models.BooleanField(default=False),
        ),
    ]
