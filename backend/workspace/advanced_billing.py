"""Super-admin billing operations. No operation transfers money."""
import csv
from io import BytesIO
from decimal import Decimal
from django.db import transaction
from django.db.models import Q
from django.http import HttpResponse, FileResponse
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import serializers
from rest_framework.exceptions import ValidationError
from rest_framework.response import Response
from .billing_time import valid_zone, schedule_zone, billing_today
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError
from .models import Organization, BillingInvoice, BillingPayment, BillingEntry, BillingSchedule
from .platform_admin import PlatformView, audit
from .platform_billing import METHODS, CURRENCIES, MAX_INVOICE_AMOUNT, locked_invoice, invoice_data
from .invoice_documents import build_credit_note


class EntryInput(serializers.Serializer):
    request_id = serializers.UUIDField()
    kind = serializers.ChoiceField(choices=('payment','credit','refund'))
    amount = serializers.DecimalField(max_digits=12,decimal_places=2,min_value=Decimal('0.01'))
    occurred_on = serializers.DateField()
    method = serializers.ChoiceField(choices=METHODS,required=False,default='')
    reference = serializers.CharField(max_length=120,required=False,allow_blank=True,default='')
    note = serializers.CharField(max_length=300,required=False,allow_blank=True,default='')

    def validate(self,data):
        if data['kind'] in ('payment','refund') and (not data['method'] or not data['reference']):
            raise serializers.ValidationError('Payment method and bank/transaction reference are required.')
        if data['kind'] in ('credit','refund') and not data['note']:
            raise serializers.ValidationError({'note':'Enter the reason for this adjustment.'})
        if data['kind']=='credit':
            data['method']=''
            data['reference']=''
        return data


def recalculate_status(row):
    row.status='unpaid' if row.balance_due>0 else 'paid'
    row.save(update_fields=['status','received_amount','credit_amount','refund_amount'])


class BillingEntryView(PlatformView):
    @transaction.atomic
    def post(self,request,company_id,invoice_id):
        form=EntryInput(data=request.data)
        form.is_valid(raise_exception=True)
        data=dict(form.validated_data)
        key=data.pop('request_id')
        row=locked_invoice(company_id,invoice_id)
        if data['occurred_on']>billing_today(row.organization):
            raise ValidationError({'occurred_on':'Date cannot be in the future.'})
        existing=BillingEntry.objects.filter(pk=key).first()
        if existing:
            if existing.invoice_id != row.pk or any(getattr(existing,k)!=v for k,v in data.items()):
                raise ValidationError('Request ID already used for different details.')
            return Response(invoice_data(row))
        if row.status=='void':
            raise ValidationError('Voided invoices cannot be adjusted.')
        if data['occurred_on']<row.issued_on:
            raise ValidationError('Date cannot precede invoice issuance.')
        amount,kind=data['amount'],data['kind']
        if kind in ('payment','refund'):
            reference=data['reference']
            if BillingEntry.objects.filter(invoice__organization_id=company_id,kind=kind,reference__iexact=reference).exclude(status='rejected').exists():
                raise ValidationError({'reference':'Reference already used for a transaction in this organization.'})
            if kind=='payment' and BillingPayment.objects.filter(invoice__organization_id=company_id,reference__iexact=reference).exists():
                raise ValidationError({'reference':'Reference already used for a recorded payment.'})
        if kind=='payment' and amount>row.balance_due:
            raise ValidationError({'amount':'Payment exceeds the outstanding balance.'})
        if kind=='credit' and amount>row.amount-row.credit_amount:
            raise ValidationError({'amount':'Credit exceeds the remaining original invoice value.'})
        if kind=='refund':
            if amount>row.refundable_amount:
                raise ValidationError({'amount':'Issue a credit note first. Refund cannot exceed the refundable credit balance.'})
            latest=row.entries.filter(status='approved').order_by('-occurred_on').first()
            legacy=getattr(row,'payment',None)
            if (latest and data['occurred_on']<latest.occurred_on) or (legacy and data['occurred_on']<legacy.paid_on):
                raise ValidationError({'occurred_on':'Refund cannot precede the latest confirmed payment or adjustment.'})
        pending=kind=='payment'
        entry=BillingEntry.objects.create(pk=key,invoice=row,actor=request.user,
            status='pending' if pending else 'approved',reviewer=None if pending else request.user,
            decided_at=None if pending else timezone.now(),**data)
        if not pending:
            if kind=='credit': row.credit_amount+=amount
            else: row.refund_amount+=amount
            recalculate_status(row)
        audit(row.organization,request.user,'billing_'+kind+('_submitted' if pending else '_recorded'),
              {'invoice':row.number,'entry':entry.number,'amount':str(amount),'currency':row.currency})
        return Response(invoice_data(row),status=201)


class DecisionInput(serializers.Serializer):
    decision=serializers.ChoiceField(choices=('approve','reject'))
    reason=serializers.CharField(max_length=300,required=False,allow_blank=True,default='')


class BillingDecisionView(PlatformView):
    @transaction.atomic
    def post(self,request,company_id,invoice_id,entry_id):
        form=DecisionInput(data=request.data);form.is_valid(raise_exception=True)
        decision,reason=form.validated_data['decision'],form.validated_data['reason']
        row=locked_invoice(company_id,invoice_id)
        entry=get_object_or_404(BillingEntry.objects.select_for_update(),pk=entry_id,invoice=row,kind='payment')
        target='approved' if decision=='approve' else 'rejected'
        if entry.status==target:
            return Response(invoice_data(row))
        if entry.status!='pending':
            raise ValidationError('This payment has already been reviewed.')
        if target=='rejected' and not reason:
            raise ValidationError({'reason':'Rejection reason is required.'})
        if target=='approved':
            if row.status=='void' or entry.amount>row.balance_due:
                raise ValidationError('Payment exceeds the current balance or invoice is void. Reject and correct the record.')
            row.received_amount+=entry.amount
            recalculate_status(row)
        entry.status=target
        entry.decision_reason=reason
        entry.reviewer=request.user
        entry.decided_at=timezone.now()
        entry.save(update_fields=['status','decision_reason','reviewer','decided_at'])
        audit(row.organization,request.user,'payment_'+target,{'invoice':row.number,'entry':entry.number,
              'amount':str(entry.amount),'currency':row.currency,'reason':reason})
        return Response(invoice_data(row))


class CreditNotePDFView(PlatformView):
    def get(self,request,company_id,invoice_id,entry_id):
        entry=get_object_or_404(BillingEntry.objects.select_related('invoice'),pk=entry_id,
             invoice_id=invoice_id,invoice__organization_id=company_id,kind='credit',status='approved')
        output,filename=build_credit_note(entry.invoice,entry)
        response=FileResponse(output,as_attachment=True,filename=filename,content_type='application/pdf')
        response['X-Content-Type-Options']='nosniff'
        return response


class ScheduleInput(serializers.Serializer):
    enabled=serializers.BooleanField()
    source_invoice=serializers.UUIDField(required=False,allow_null=True,default=None)
    cycle=serializers.ChoiceField(choices=('monthly','yearly'))
    next_on=serializers.DateField(required=False,allow_null=True,default=None)
    next_time=serializers.TimeField(required=False)
    time_zone=serializers.CharField(max_length=64,required=False)
    due_days=serializers.IntegerField(min_value=0,max_value=365)
    reminders_enabled=serializers.BooleanField()
    reminder_days=serializers.IntegerField(min_value=0,max_value=30)

    def validate(self,data):
        if data['enabled'] and (not data['source_invoice'] or not data['next_on']):
            raise serializers.ValidationError('Choose a source invoice and next issue date.')
        if 'time_zone' in data:
            try: ZoneInfo(data['time_zone'])
            except (ZoneInfoNotFoundError,ValueError): raise serializers.ValidationError({'time_zone':'Choose a valid IANA time zone.'})
        return data


def schedule_data(row):
    return {'enabled':row.enabled,'source_invoice':str(row.source_invoice_id) if row.source_invoice_id else None,
            'cycle':row.cycle,'next_on':row.next_on.isoformat() if row.next_on else None,
            'next_time':row.next_time.isoformat(),'time_zone':row.time_zone or str(schedule_zone(row)),
            'local_today':timezone.localdate(timezone.now(),schedule_zone(row)).isoformat(),
            'due_days':row.due_days,'reminders_enabled':row.reminders_enabled,'reminder_days':row.reminder_days,
            'last_invoice':row.last_invoice.number if row.last_invoice_id else None,
            'source_number':row.source_invoice.number if row.source_invoice_id else None}


class BillingScheduleView(PlatformView):
    def get(self,request,company_id):
        org=get_object_or_404(Organization,pk=company_id,deleted_at__isnull=True)
        row=BillingSchedule.objects.select_related('source_invoice','last_invoice').filter(organization=org).first()
        if row and (row.time_zone or row.enabled or row.reminders_enabled):
            return Response(schedule_data(row))
        return Response({**schedule_data(row or BillingSchedule(organization=org)), 'time_zone':getattr(getattr(org,'license',None),'time_zone','')})

    @transaction.atomic
    def post(self,request,company_id):
        form=ScheduleInput(data=request.data);form.is_valid(raise_exception=True)
        data=dict(form.validated_data)
        org=get_object_or_404(Organization.objects.select_for_update(),pk=company_id,deleted_at__isnull=True)
        source_id=data.pop('source_invoice')
        source=get_object_or_404(BillingInvoice,pk=source_id,organization=org) if source_id else None
        if source and source.status=='void':
            raise ValidationError('A void invoice cannot be used as a recurring template.')
        row,_=BillingSchedule.objects.select_for_update().get_or_create(organization=org,defaults={'actor':request.user})
        zone=valid_zone(data.get('time_zone',row.time_zone))
        if data['enabled'] and data['next_on']<timezone.localdate(timezone.now(),zone):
            raise ValidationError({'next_on':'Next invoice date cannot be in the past in the selected time zone.'})
        # Preserve the original monthly anchor when saving an unchanged clamped date.
        if data['next_on'] and (row.next_on!=data['next_on'] or row.cycle!=data['cycle']):
            row.anchor_day=data['next_on'].day
        for key,value in data.items(): setattr(row,key,value)
        row.source_invoice=source
        row.actor=request.user
        row.save()
        result=schedule_data(row)
        audit(org,request.user,'billing_schedule_updated',result)
        return Response(result)


def safe_csv(value):
    # Prevent spreadsheet formula injection in user-controlled text cells.
    text=str(value or '')
    return "'"+text if text.lstrip().startswith(('=','+','-','@')) or text.startswith(('\t','\r','\n')) else text


class InvoiceExportView(PlatformView):
    def get(self,request,company_id):
        org=get_object_or_404(Organization,pk=company_id)
        status=request.query_params.get('status','')
        currency=request.query_params.get('currency','')
        q=request.query_params.get('q','').strip()
        if status not in ('','unpaid','paid','void','overdue') or currency not in ('',*CURRENCIES) or len(q)>300:
            raise ValidationError('Invalid export filters.')
        rows=org.billing_invoices.select_related('payment').prefetch_related('entries')
        if status=='overdue': rows=rows.filter(status='unpaid',due_on__lt=billing_today(org))
        elif status: rows=rows.filter(status=status)
        if currency: rows=rows.filter(currency=currency)
        if q:
            from django.db.models import CharField,Value
            from django.db.models.functions import Cast,Concat,Replace,Upper
            rows=rows.annotate(display_number=Concat(Value('TW-'),Upper(Replace(Cast('pk',output_field=CharField()),Value('-'),Value(''))),output_field=CharField())).filter(
                Q(display_number__icontains=q)|Q(description__icontains=q)|Q(line_items__icontains=q)|Q(entries__reference__icontains=q)|Q(payment__reference__icontains=q)|Q(transaction_id__icontains=q)).distinct()
        if rows.count()>20000:
            raise ValidationError('Export limited to 20,000 invoices; narrow the filters.')
        export_format=request.query_params.get('export_format','csv')
        if export_format not in ('csv','xlsx'):
            raise ValidationError('Choose CSV or XLSX.')
        header=['Invoice','Organization','Description','Issued','Due','Currency','Status','Invoice total','Discount','Tax','Credit notes','Received','Refunded','Balance due','Contact email','Customer tax ID','Approved transaction references']
        def records():
            yield header
            for row in rows.iterator(chunk_size=200):
                d=row.billing_details
                refs=[entry.reference or entry.number for entry in row.entries.all() if entry.status=='approved']
                if getattr(row,'payment',None): refs.insert(0,row.payment.reference)
                yield [row.number,row.company_name,row.description,row.issued_on,row.due_on or '',
                    row.currency,'partial' if row.status=='unpaid' and row.received_amount else row.status,row.amount,
                    Decimal(d.get('discount_amount','0.00')),Decimal(d.get('tax_amount','0.00')),row.credit_amount,row.received_amount,row.refund_amount,
                    Decimal(row.balance_due),row.contact_email,d.get('customer_tax_id',''),'; '.join(refs)]
        if export_format=='xlsx':
            from openpyxl import Workbook
            from openpyxl.cell import WriteOnlyCell
            workbook=Workbook(write_only=True)
            sheet=workbook.create_sheet('Invoice history')
            sheet.freeze_panes='A2'
            for i,record in enumerate(records()):
                cells=[]
                for value in record:
                    if isinstance(value,str):
                        cell=WriteOnlyCell(sheet,value=value)
                        cell.data_type='s'
                    else:
                        cell=WriteOnlyCell(sheet,value=value)
                        if isinstance(value,Decimal):
                            cell.number_format='#,##0.00'
                    cells.append(cell)
                sheet.append(cells)
            output=BytesIO()
            workbook.save(output)
            response=HttpResponse(output.getvalue(),content_type='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
            response['Content-Disposition']='attachment; filename="invoice-history.xlsx"'
        else:
            response=HttpResponse(content_type='text/csv; charset=utf-8')
            response['Content-Disposition']='attachment; filename="invoice-history.csv"'
            response.write('\ufeff')
            writer=csv.writer(response)
            for record in records():
                writer.writerow([safe_csv(value) if isinstance(value,str) else value for value in record])
        audit(org,request.user,'invoice_history_exported',{'status':status,'currency':currency,'search':q,'format':export_format})
        return response
