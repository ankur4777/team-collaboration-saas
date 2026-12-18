from django.db import migrations, models
import django.db.models.deletion
import workspace.models
from django.conf import settings
from django.db.models import F


def backfill_payments(apps, schema_editor):
    Invoice=apps.get_model('workspace','BillingInvoice')
    Invoice.objects.using(schema_editor.connection.alias).filter(status='paid').update(received_amount=F('amount'))


class Migration(migrations.Migration):
    dependencies=[('workspace','0068_billing_invoice_line_items')]
    operations=[
        migrations.AddField(model_name='billinginvoice',name='billing_details',field=models.JSONField(blank=True,default=dict)),
        *[migrations.AddField(model_name='billinginvoice',name=name,field=models.DecimalField(max_digits=12,decimal_places=2,default=0))
          for name in ('received_amount','credit_amount','refund_amount')],
        migrations.RunPython(backfill_payments,migrations.RunPython.noop),
        migrations.CreateModel(name='BillingEntry',fields=[
            ('id',models.UUIDField(primary_key=True,default=workspace.models.make_id,editable=False,serialize=False)),
            ('kind',models.CharField(max_length=10,choices=[('payment','Payment'),('credit','Credit note'),('refund','Refund')])),
            ('status',models.CharField(max_length=10,choices=[('pending','Pending'),('approved','Approved'),('rejected','Rejected')])),
            ('amount',models.DecimalField(max_digits=12,decimal_places=2)),
            ('occurred_on',models.DateField()),('method',models.CharField(max_length=20,blank=True)),
            ('reference',models.CharField(max_length=120,blank=True)),('note',models.CharField(max_length=300,blank=True)),
            ('decision_reason',models.CharField(max_length=300,blank=True)),('created_at',models.DateTimeField(auto_now_add=True)),
            ('decided_at',models.DateTimeField(null=True,blank=True)),
            ('actor',models.ForeignKey(on_delete=django.db.models.deletion.PROTECT,related_name='billing_entries',to=settings.AUTH_USER_MODEL)),
            ('reviewer',models.ForeignKey(on_delete=django.db.models.deletion.PROTECT,related_name='reviewed_billing_entries',null=True,blank=True,to=settings.AUTH_USER_MODEL)),
            ('invoice',models.ForeignKey(on_delete=django.db.models.deletion.PROTECT,related_name='entries',to='workspace.billinginvoice')),
        ],options={'ordering':['created_at','pk'],'indexes':[models.Index(fields=['status','kind','occurred_on'],name='billing_entry_report_idx')]}),
        migrations.CreateModel(name='BillingSchedule',fields=[
            ('id',models.BigAutoField(auto_created=True,primary_key=True,serialize=False,verbose_name='ID')),
            ('enabled',models.BooleanField(default=False)),('cycle',models.CharField(max_length=10,choices=[('monthly','Monthly'),('yearly','Yearly')],default='monthly')),
            ('next_on',models.DateField(null=True,blank=True)),('anchor_day',models.PositiveSmallIntegerField(default=1)),('due_days',models.PositiveSmallIntegerField(default=14)),
            ('reminders_enabled',models.BooleanField(default=False)),('reminder_days',models.PositiveSmallIntegerField(default=3)),('updated_at',models.DateTimeField(auto_now=True)),
            ('organization',models.OneToOneField(on_delete=django.db.models.deletion.PROTECT,related_name='billing_schedule',to='workspace.organization')),
            ('actor',models.ForeignKey(on_delete=django.db.models.deletion.PROTECT,related_name='billing_schedules',to=settings.AUTH_USER_MODEL)),
            ('source_invoice',models.ForeignKey(on_delete=django.db.models.deletion.PROTECT,related_name='billing_schedules',null=True,blank=True,to='workspace.billinginvoice')),
            ('last_invoice',models.ForeignKey(on_delete=django.db.models.deletion.PROTECT,related_name='last_schedule_runs',null=True,blank=True,to='workspace.billinginvoice')),
        ]),
        migrations.CreateModel(name='BillingReminder',fields=[
            ('id',models.BigAutoField(auto_created=True,primary_key=True,serialize=False,verbose_name='ID')),
            ('stage',models.CharField(max_length=10,choices=[('due','Upcoming due'),('overdue','Overdue')])),
            ('status',models.CharField(max_length=10,choices=[('sending','Sending'),('sent','Sent'),('failed','Failed')])),
            ('created_at',models.DateTimeField(auto_now_add=True)),('sent_at',models.DateTimeField(null=True,blank=True)),
            ('invoice',models.ForeignKey(on_delete=django.db.models.deletion.PROTECT,related_name='reminders',to='workspace.billinginvoice')),
        ],options={'constraints':[models.UniqueConstraint(fields=['invoice','stage'],name='uq_invoice_reminder_stage')]}),
    ]
