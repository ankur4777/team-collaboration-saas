from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [('workspace', '0054_notification_delivery_preferences')]

    operations = [
        migrations.AddField(
            model_name='billinginvoice',
            name='contact_phone',
            field=models.CharField(blank=True, default='', max_length=32),
        ),
        migrations.AddField(
            model_name='billinginvoice',
            name='transaction_id',
            field=models.CharField(blank=True, default='', max_length=120),
        ),
    ]
