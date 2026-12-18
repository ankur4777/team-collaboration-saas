"""Manual provider-only invoice and payment records; never collects money."""
from decimal import Decimal
from django.db import transaction
from django.conf import settings
from django.core.mail import EmailMessage
from django.db.models import Sum, Q, Count, CharField, Value
from django.db.models.functions import Cast, Concat, Replace, Upper
from django.http import FileResponse
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import serializers
from rest_framework.exceptions import ValidationError
from rest_framework.response import Response
from rest_framework.views import APIView
from rest_framework.permissions import IsAuthenticated
from rest_framework.exceptions import PermissionDenied
from .models import Organization, OrganizationMember, BillingInvoice, BillingPayment
from .platform_admin import PlatformView, audit, PAGE_SIZE
from .platform_configuration import billing_issuer
from .permissions import get_active_membership
from .invoice_documents import build_document

CURRENCIES = ('INR','CAD','AUD','USD','GBP','EUR')
METHODS = ('bank_transfer','card','upi','cash','other')


MAX_INVOICE_AMOUNT = Decimal('9999999999.99')


class InvoiceLineInput(serializers.Serializer):
    description = serializers.CharField(max_length=300)
    quantity = serializers.IntegerField(min_value=1, max_value=1000000)
    unit_price = serializers.DecimalField(max_digits=12, decimal_places=2, min_value=Decimal('0.01'))


class InvoiceInput(serializers.Serializer):
    request_id = serializers.UUIDField()
    description = serializers.CharField(max_length=300, required=False, allow_blank=True)
    currency = serializers.ChoiceField(choices=CURRENCIES)
    amount = serializers.DecimalField(max_digits=12, decimal_places=2, min_value=Decimal('0.01'), required=False)
    line_items = InvoiceLineInput(many=True, required=False, allow_empty=False, max_length=50)
    due_on = serializers.DateField(required=False, allow_null=True, default=None)
    contact_email = serializers.EmailField(required=False, allow_blank=True)
    contact_phone = serializers.RegexField(regex=r'^[+0-9(). -]+$', max_length=32, required=False, allow_blank=True)
    transaction_id = serializers.CharField(max_length=120, required=False, allow_blank=True)

    def validate(self, data):
        if 'line_items' not in data:
            # Keep existing clients and historic invoices compatible.
            if not data.get('description') or 'amount' not in data:
                raise serializers.ValidationError('Provide line items or a description and amount.')
            data['line_items'] = []
            return data
        items = []
        total = Decimal('0.00')
        for item in data['line_items']:
            amount = item['unit_price'] * item['quantity']
            total += amount
            if total > MAX_INVOICE_AMOUNT:
                raise serializers.ValidationError({'line_items': 'Invoice total exceeds the supported limit.'})
            items.append({'description': item['description'], 'quantity': item['quantity'],
                          'unit_price': format(item['unit_price'], '.2f'), 'amount': format(amount, '.2f')})
        if 'amount' in data and data['amount'] != total:
            raise serializers.ValidationError({'amount': 'Amount must match the calculated line item total.'})
        data['amount'] = total
        data['description'] = data.get('description') or items[0]['description']
        data['line_items'] = items
        return data


class PaymentInput(serializers.Serializer):
    paid_on = serializers.DateField()
    method = serializers.ChoiceField(choices=METHODS)
    reference = serializers.CharField(max_length=120)
    note = serializers.CharField(max_length=300, required=False, allow_blank=True, default='')

    def validate_paid_on(self, value):
        if value > timezone.localdate():
            raise serializers.ValidationError('Payment date cannot be in the future')
        return value


def invoice_data(row):
    payment = getattr(row, 'payment', None)
    return {'id': str(row.pk), 'number': row.number, 'company_name': row.company_name,
            'issuer_name': row.issuer_name, 'contact_email': row.contact_email,
            'contact_phone': row.contact_phone, 'transaction_id': row.transaction_id,
            'description': row.description, 'line_items': row.billing_items, 'amount': str(row.amount), 'currency': row.currency,
            'issued_on': row.issued_on.isoformat(), 'due_on': row.due_on.isoformat() if row.due_on else None,
            'status': row.status, 'overdue': row.status == 'unpaid' and bool(row.due_on and row.due_on < timezone.localdate()),
            'receipt_number': f'RC-{row.number}' if payment else None,
            'created_at': row.created_at.isoformat(),
            'payment': {'paid_on': payment.paid_on.isoformat(), 'method': payment.method,
                        'reference': payment.reference, 'note': payment.note} if payment else None}


def locked_invoice(company_id, invoice_id):
    org = get_object_or_404(Organization.objects.select_for_update(), pk=company_id)
    return get_object_or_404(BillingInvoice.objects.select_for_update(), organization=org, pk=invoice_id)


class InvoiceListView(PlatformView):
    def get(self, request, company_id):
        org = get_object_or_404(Organization, pk=company_id)
        try:
            page = int(request.query_params.get('page', '1'))
        except (TypeError, ValueError):
            raise ValidationError({'page':'Invalid page'})
        if not 1 <= page <= 100000:
            raise ValidationError({'page':'Invalid page'})
        q = request.query_params.get('q','').strip()
        status = request.query_params.get('status','')
        currency = request.query_params.get('currency','')
        if len(q)>300 or status not in ('','unpaid','paid','void','overdue') or currency not in ('', *CURRENCIES):
            raise ValidationError({'detail':'Invalid invoice filters'})
        today = timezone.localdate()
        all_rows = org.billing_invoices.all()
        overdue = Q(status='unpaid',due_on__lt=today)
        counts = all_rows.aggregate(all=Count('pk'),unpaid=Count('pk',filter=Q(status='unpaid')),
            paid=Count('pk',filter=Q(status='paid')),void=Count('pk',filter=Q(status='void')),
            overdue=Count('pk',filter=overdue))
        rows = all_rows.select_related('payment')
        if status == 'overdue':
            rows = rows.filter(overdue)
        elif status:
            rows = rows.filter(status=status)
        if currency:
            rows = rows.filter(currency=currency)
        if q:
            # Invoice numbers are derived from the UUID, not stored in a field.
            # Normalize hyphenated/native UUIDs and match the displayed TW- prefix.
            rows = rows.annotate(display_number=Concat(Value('TW-'),
                Upper(Replace(Cast('pk',output_field=CharField()),Value('-'),Value(''))),
                output_field=CharField())).filter(
                    Q(display_number__icontains=q)|Q(description__icontains=q)|Q(line_items__icontains=q)|Q(payment__reference__icontains=q)|Q(transaction_id__icontains=q))
        offset = (page-1)*PAGE_SIZE
        summary = {}
        for item in org.billing_invoices.exclude(status='void').values('currency','status').annotate(total=Sum('amount')):
            group = summary.setdefault(item['currency'], {'currency':item['currency'],'paid':'0.00','unpaid':'0.00'})
            group[item['status']] = str(item['total'])
        return Response({'items':[invoice_data(row) for row in rows[offset:offset+PAGE_SIZE]],
                         'total':rows.count(),'page':page,'page_size':PAGE_SIZE,
                         'totals':sorted(summary.values(),key=lambda item:item['currency']), 'counts':counts, 'today':today.isoformat()})

    @transaction.atomic
    def post(self, request, company_id):
        form = InvoiceInput(data=request.data)
        form.is_valid(raise_exception=True)
        data = dict(form.validated_data)
        org = get_object_or_404(Organization.objects.select_for_update(), pk=company_id)
        old = org.billing_invoices.filter(request_id=data['request_id']).first()
        if old:
            if any(getattr(old, key) != value for key,value in data.items()):
                raise ValidationError({'request_id':'Invoice request already used with different details'})
            return Response(invoice_data(old))
        today = timezone.localdate()
        if data['due_on'] and data['due_on'] < today:
            raise ValidationError({'due_on':'Due date cannot precede the issue date'})
        license_row = getattr(org,'license',None)
        data.setdefault('contact_email', (license_row.contact_email if license_row else '') or '')
        data.setdefault('contact_phone', (getattr(license_row, 'phone', '') if license_row else '') or '')
        row = BillingInvoice.objects.create(organization=org, actor=request.user,
            company_name=org.name, issuer_name=billing_issuer(),
            issued_on=today, **data)
        audit(org,request.user,'invoice_issued',{'invoice':row.number,'amount':str(row.amount),'currency':row.currency})
        return Response(invoice_data(row),status=201)


class InvoicePaymentView(PlatformView):
    @transaction.atomic
    def post(self, request, company_id, invoice_id):
        form=PaymentInput(data=request.data)
        form.is_valid(raise_exception=True)
        data=dict(form.validated_data)
        row=locked_invoice(company_id,invoice_id)
        if row.status == 'paid':
            payment=row.payment
            if all(getattr(payment,key)==value for key,value in data.items()):
                return Response(invoice_data(row))
            raise ValidationError({'detail':'Payment already recorded; duplicate or conflicting payment is not allowed'})
        if row.status != 'unpaid':
            raise ValidationError({'detail':'Only unpaid invoices can be settled'})
        if data['paid_on'] < row.issued_on:
            raise ValidationError({'paid_on':'Payment date cannot precede invoice issue date'})
        BillingPayment.objects.create(invoice=row,actor=request.user,**data)
        row.status='paid'
        row.save(update_fields=['status'])
        audit(row.organization,request.user,'payment_recorded',{'invoice':row.number,'amount':str(row.amount),'currency':row.currency})
        return Response(invoice_data(BillingInvoice.objects.select_related('payment').get(pk=row.pk)),status=201)


class InvoiceVoidView(PlatformView):
    @transaction.atomic
    def post(self,request,company_id,invoice_id):
        row=locked_invoice(company_id,invoice_id)
        if row.status=='void':
            return Response(invoice_data(row))
        if row.status!='unpaid':
            raise ValidationError({'detail':'Paid invoices cannot be voided here'})
        row.status='void'
        row.save(update_fields=['status'])
        audit(row.organization,request.user,'invoice_voided',{'invoice':row.number})
        return Response(invoice_data(row))


class InvoiceSendView(PlatformView):
    """Email the generated invoice PDF, or its payment receipt after settlement."""
    def post(self,request,company_id,invoice_id):
        row=get_object_or_404(BillingInvoice.objects.select_related('payment'),organization_id=company_id,pk=invoice_id)
        if row.status=='void':
            raise ValidationError({'detail':'Voided invoices cannot be sent.'})
        if not row.contact_email:
            raise ValidationError({'detail':'Add a billing contact email to the company before sending this document.'})
        pdf=invoice_pdf_response(row)
        attachment=pdf.file_to_stream.read()
        is_receipt=row.status=='paid'
        document='payment receipt' if is_receipt else 'invoice'
        subject=f'{document.title()} {row.number} from {row.issuer_name}'
        body=(f'Hello {row.company_name},\n\nPlease find the {document} for {row.currency} {row.amount} attached.\n'
              f'Invoice number: {row.number}\n'
              +(f'Receipt number: RC-{row.number}\nPayment reference: {row.payment.reference}\n' if is_receipt else '')
              +'\nRegards,\n'+row.issuer_name)
        message=EmailMessage(subject,body,settings.DEFAULT_FROM_EMAIL,[row.contact_email])
        filename=f'RC-{row.number}.pdf' if is_receipt else f'{row.number}.pdf'
        message.attach(filename,attachment,'application/pdf')
        if not message.send(fail_silently=False):
            raise ValidationError({'detail':'The email could not be sent. Check the configured mail service and try again.'})
        audit(row.organization,request.user,'payment_receipt_sent' if is_receipt else 'invoice_sent',
              {'invoice':row.number,'recipient':row.contact_email})
        return Response({'sent':True,'recipient':row.contact_email,'document':document,
                         'number':f'RC-{row.number}' if is_receipt else row.number})


class InvoicePDFView(PlatformView):
    def get(self,request,company_id,invoice_id):
        row=get_object_or_404(BillingInvoice.objects.select_related('payment'),organization_id=company_id,pk=invoice_id)
        return invoice_pdf_response(row, request.query_params.get('document'))


def invoice_pdf_response(row, document=None):
    # Keep the old default URL behavior: paid rows download a receipt.
    if document is None:
        document = 'receipt' if row.status == 'paid' else 'invoice'
    if document not in ('invoice', 'receipt'):
        raise ValidationError({'document': 'Choose invoice or receipt.'})
    if document == 'receipt' and (row.status != 'paid' or not getattr(row, 'payment', None)):
        raise ValidationError({'document': 'A receipt requires a recorded payment.'})
    output, filename = build_document(row, timezone.localdate(), document)
    response = FileResponse(output, as_attachment=True, filename=filename, content_type='application/pdf')
    response['X-Content-Type-Options'] = 'nosniff'
    response['Cache-Control'] = 'private, no-store'
    return response


class WorkspaceInvoiceHistoryView(APIView):
    permission_classes=[IsAuthenticated]

    def finalize_response(self,request,response,*args,**kwargs):
        response=super().finalize_response(request,response,*args,**kwargs)
        response['Cache-Control']='private, no-store'
        return response

    def get(self,request):
        membership=get_active_membership(request)
        if membership.role!=OrganizationMember.Role.ADMIN:
            raise PermissionDenied('Only workspace administrators can view invoice history.')
        try: page=int(request.query_params.get('page','1'))
        except (TypeError,ValueError): raise ValidationError({'page':'Invalid page'})
        if not 1<=page<=100000: raise ValidationError({'page':'Invalid page'})
        status=request.query_params.get('status','')
        if status not in ('','unpaid','paid','void','overdue'): raise ValidationError({'status':'Invalid invoice status'})
        today=timezone.localdate()
        rows=membership.organization.billing_invoices.select_related('payment').order_by('-issued_on','-created_at')
        counts=rows.aggregate(all=Count('pk'),unpaid=Count('pk',filter=Q(status='unpaid')),
            paid=Count('pk',filter=Q(status='paid')),void=Count('pk',filter=Q(status='void')),
            overdue=Count('pk',filter=Q(status='unpaid',due_on__lt=today)))
        if status=='overdue': rows=rows.filter(status='unpaid',due_on__lt=today)
        elif status: rows=rows.filter(status=status)
        offset=(page-1)*PAGE_SIZE
        totals=[]
        for item in membership.organization.billing_invoices.exclude(status='void').values('currency','status').annotate(total=Sum('amount')):
            group=next((value for value in totals if value['currency']==item['currency']),None)
            if group is None: group={'currency':item['currency'],'paid':'0.00','unpaid':'0.00'};totals.append(group)
            group[item['status']]=str(item['total'])
        return Response({'items':[invoice_data(row) for row in rows[offset:offset+PAGE_SIZE]],
            'total':rows.count(),'page':page,'page_size':PAGE_SIZE,'totals':sorted(totals,key=lambda item:item['currency']),
            'counts':counts,'today':today.isoformat()})


class WorkspaceInvoicePDFView(APIView):
    permission_classes=[IsAuthenticated]

    def finalize_response(self,request,response,*args,**kwargs):
        response=super().finalize_response(request,response,*args,**kwargs)
        response['Cache-Control']='private, no-store'
        return response

    def get(self,request,invoice_id):
        membership=get_active_membership(request)
        if membership.role!=OrganizationMember.Role.ADMIN:
            raise PermissionDenied('Only workspace administrators can download invoices.')
        row=get_object_or_404(BillingInvoice.objects.select_related('payment'),organization_id=membership.organization_id,pk=invoice_id)
        return invoice_pdf_response(row, request.query_params.get('document'))
