from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [
        ('workspace', '0055_invoice_contact_details'),
    ]

    operations = [
        migrations.AddField(
            model_name='companylicense',
            name='starts_time',
            field=models.TimeField(blank=True, null=True),
        ),
        migrations.AddField(
            model_name='companylicense',
            name='ends_time',
            field=models.TimeField(blank=True, null=True),
        ),
        migrations.AddField(
            model_name='companylicense',
            name='time_zone',
            field=models.CharField(blank=True, max_length=64),
        ),
        migrations.AddField(
            model_name='companylicense',
            name='billing_cycle',
            field=models.CharField(
                choices=[('monthly', 'Monthly'), ('yearly', 'Yearly')],
                default='monthly',
                max_length=10,
            ),
        ),
    ]
