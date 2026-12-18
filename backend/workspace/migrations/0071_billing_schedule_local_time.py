from django.db import migrations, models
import workspace.models


class Migration(migrations.Migration):
    dependencies=[('workspace','0070_workspace_billing_requests')]
    operations=[
        migrations.AddField(model_name='billingschedule',name='next_time',field=models.TimeField(default=workspace.models.billing_midnight)),
        migrations.AddField(model_name='billingschedule',name='time_zone',field=models.CharField(max_length=64,blank=True,default='')),
    ]
