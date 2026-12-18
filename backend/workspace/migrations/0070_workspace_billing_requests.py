from django.db import migrations, models
import django.db.models.deletion
import workspace.models
from django.conf import settings


class Migration(migrations.Migration):
    dependencies=[('workspace','0069_advanced_billing')]
    operations=[
        migrations.AddField(model_name='billingentry',name='workspace_submitted',field=models.BooleanField(default=False)),
        migrations.CreateModel(name='BillingPaymentProof',fields=[
            ('id',models.BigAutoField(auto_created=True,primary_key=True,serialize=False,verbose_name='ID')),
            ('image',models.BinaryField()),('sha256',models.CharField(max_length=64)),
            ('created_at',models.DateTimeField(auto_now_add=True)),
            ('entry',models.OneToOneField(on_delete=django.db.models.deletion.PROTECT,related_name='proof',to='workspace.billingentry')),
        ]),
        migrations.CreateModel(name='SubscriptionChangeRequest',fields=[
            ('id',models.UUIDField(primary_key=True,default=workspace.models.make_id,editable=False,serialize=False)),
            ('kind',models.CharField(max_length=12,choices=[('renewal','Renewal'),('upgrade','Upgrade'),('downgrade','Downgrade'),('seats','Additional seats')])),
            ('status',models.CharField(max_length=10,choices=[('pending','Pending'),('approved','Approved'),('rejected','Rejected')],default='pending')),
            ('details',models.JSONField(default=dict)),('note',models.CharField(max_length=500,blank=True)),
            ('decision_reason',models.CharField(max_length=500,blank=True)),('created_at',models.DateTimeField(auto_now_add=True)),
            ('decided_at',models.DateTimeField(null=True,blank=True)),
            ('organization',models.ForeignKey(on_delete=django.db.models.deletion.PROTECT,related_name='subscription_requests',to='workspace.organization')),
            ('requester',models.ForeignKey(on_delete=django.db.models.deletion.PROTECT,related_name='subscription_requests',to=settings.AUTH_USER_MODEL)),
            ('reviewer',models.ForeignKey(on_delete=django.db.models.deletion.PROTECT,related_name='reviewed_subscription_requests',null=True,blank=True,to=settings.AUTH_USER_MODEL)),
        ],options={'ordering':['-created_at','-pk'],'indexes':[models.Index(fields=['organization','status'],name='subscription_request_idx')]}),
    ]
