"""Manual provider-only invoice and payment records; never collects money."""
from decimal import Decimal, ROUND_HALF_UP
from django.db import transaction
from django.conf import settings
from django.core.mail import EmailMessage
from django.db.models import Sum, Q, Count, CharField, Value, F, Case, When, DecimalField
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
METHODS = ('bank_transfer','card','upi','cash','other','net_banking','credit_card','debit_card','wire_transfer','cheque')


MAX_INVOICE_AMOUNT = Decimal('9999999999.99')


class InvoiceLineInput(serializers.Serializer):
    description = serializers.CharField(max_length=300)
    quantity = serializers.IntegerField(min_value=1, max_value=1000000)
    unit_price = serializers.DecimalField(max_digits=12, decimal_places=2, min_value=Decimal('0.01'))


class BillingDetailsInput(serializers.Serializer):
    # Optional snapshot fields without defaults preserve replay compatibility for old invoices.
    customer_contact_name = serializers.CharField(max_length=140, required=False, allow_blank=True)
    customer_country = serializers.CharField(max_length=80, required=False, allow_blank=True)
    customer_website = serializers.URLField(max_length=250, required=False, allow_blank=True)
    issuer_contact_name = serializers.CharField(max_length=140, required=False, allow_blank=True)
    issuer_email = serializers.EmailField(max_length=254, required=False, allow_blank=True)
    issuer_phone = serializers.RegexField(regex=r'^[+0-9(). -]+$', max_length=32, required=False, allow_blank=True)
    issuer_website = serializers.URLField(max_length=250, required=False, allow_blank=True)
    issuer_country = serializers.CharField(max_length=80, required=False, allow_blank=True)
    payment_terms = serializers.CharField(max_length=500, required=False, allow_blank=True)
    customer_address = serializers.CharField(max_length=500, required=False, allow_blank=True, default='')
    customer_tax_id = serializers.CharField(max_length=60, required=False, allow_blank=True, default='')
    issuer_address = serializers.CharField(max_length=500, required=False, allow_blank=True, default='')
    issuer_tax_id = serializers.CharField(max_length=60, required=False, allow_blank=True, default='')
    tax_label = serializers.CharField(max_length=30, required=False, allow_blank=True, default='Tax')
    tax_rate = serializers.DecimalField(max_digits=5, decimal_places=2, min_value=Decimal('0'), max_value=Decimal('100'), required=False, default=Decimal('0'))
    discount_type = serializers.ChoiceField(choices=('none','fixed','percent'), required=False, default='none')
    discount_value = serializers.DecimalField(max_digits=12, decimal_places=2, min_value=Decimal('0'), required=False, default=Decimal('0'))

    def validate(self, data):
        if data['discount_type'] == 'percent' and data['discount_value'] > 100:
            raise serializers.ValidationError({'discount_value':'Percentage cannot exceed 100.'})
        if data['discount_type'] == 'none' and data['discount_value']:
            raise serializers.ValidationError({'discount_value':'Select a discount type.'})
        if data['tax_rate'] and not data['tax_label']:
            raise serializers.ValidationError({'tax_label':'Enter the tax name.'})
        return data


class InvoiceInput(serializers.Serializer):
    request_id = serializers.UUIDField()
    description = serializers.CharField(max_length=300, required=False, allow_blank=True)
    currency = serializers.ChoiceField(choices=CURRENCIES)
    amount = serializers.DecimalField(max_digits=12, decimal_places=2, min_value=Decimal('0.01'), required=False)
    line_items = InvoiceLineInput(many=True, required=False, allow_empty=False, max_length=50)
    billing_details = BillingDetailsInput(required=False)
    due_on = serializers.DateField(required=False, allow_null=True, default=None)
    contact_email = serializers.EmailField(required=False, allow_blank=True)
    contact_phone = serializers.RegexField(regex=r'^[+0-9(). -]+$', max_length=32, required=False, allow_blank=True)
    transaction_id = serializers.CharField(max_length=120, required=False, allow_blank=True)

    def validate(self, data):
        details = data.pop('billing_details', None)
        supplied_amount = data.get('amount')
        if 'line_items' not in data:
            if details is not None:
                raise serializers.ValidationError('Itemized invoices are required for tax or discounts.')
            if not data.get('description') or supplied_amount is None:
                raise serializers.ValidationError('Provide line items or a description and amount.')
            data['line_items'] = []
            return data
        items = []
        subtotal = Decimal('0.00')
        for item in data['line_items']:
            amount = item['unit_price'] * item['quantity']
            subtotal += amount
            if subtotal > MAX_INVOICE_AMOUNT:
                raise serializers.ValidationError({'line_items': 'Invoice subtotal exceeds the supported limit.'})
            items.append({'description': item['description'], 'quantity': item['quantity'],
                          'unit_price': format(item['unit_price'], '.2f'), 'amount': format(amount, '.2f')})
        total = subtotal
        if details is not None:
            rounded = lambda value: value.quantize(Decimal('0.01'), rounding=ROUND_HALF_UP)
            value = details['discount_value']
            discount = rounded(subtotal*value/100) if details['discount_type']=='percent' else value
            if discount > subtotal:
                raise serializers.ValidationError({'billing_details':'Discount exceeds subtotal.'})
            taxable = subtotal-discount
            tax = rounded(taxable*details['tax_rate']/100)
            total = taxable+tax
            details.update(subtotal=subtotal, discount_amount=discount, taxable_amount=taxable, tax_amount=tax)
            data['billing_details'] = {key:format(value,'.2f') if isinstance(value,Decimal) else value for key,value in details.items()}
        if total <= 0 or total > MAX_INVOICE_AMOUNT:
            raise serializers.ValidationError({'amount':'Invoice total must be positive and within the supported limit.'})
        if supplied_amount is not None and supplied_amount != total:
            raise serializers.ValidationError({'amount': 'Amount must match the calculated invoice total.'})
        data['amount'] = total
        data['description'] = data.get('description') or items[0]['description']
        data['line_items'] = items
        return data


class PaymentInput(serializers.Serializer):
    paid_on = serializers.DateField()
    method = serializers.ChoiceField(choices=METHODS)
    reference = serializers.CharField(max_length=120)
    note = serializers.CharField(max_length=300, required=False, allow_blank=True, default='')



def entry_data(entry, provider=True):
    data = {'id':str(entry.pk),'number':entry.number,'kind':entry.kind,'status':entry.status,
            'amount':str(entry.amount),'occurred_on':entry.occurred_on.isoformat(),'method':entry.method,
            'reference':entry.reference,'note':entry.note,'workspace_submitted':entry.workspace_submitted,
            'has_proof':entry.workspace_submitted}
    if provider or entry.workspace_submitted:
        data['decision_reason'] = entry.decision_reason
    return data


def invoice_totals(rows):
    money = DecimalField(max_digits=18, decimal_places=2)
    net = F('received_amount')-F('refund_amount')
    due = Case(When(status='unpaid', then=F('amount')-F('credit_amount')-net),
               default=Value(Decimal('0.00')), output_field=money)
    totals = rows.exclude(status='void').order_by().values('currency').annotate(paid=Sum(net),unpaid=Sum(due))
    return [{'currency':r['currency'],'paid':format(r['paid'],'.2f'),'unpaid':format(r['unpaid'],'.2f')}
            for r in sorted(totals,key=lambda r:r['currency'])]


def invoice_data(row, provider=True, today=None):
    from .billing_time import billing_today
    today=today or billing_today(row.organization)
    payment = getattr(row, 'payment', None)
    entries = [entry_data(entry,provider) for entry in row.entries.all() if provider or entry.status=='approved' or entry.workspace_submitted]
    return {'id': str(row.pk), 'number': row.number, 'company_name': row.company_name,
            'issuer_name': row.issuer_name, 'contact_email': row.contact_email,
            'contact_phone': row.contact_phone, 'transaction_id': row.transaction_id,
            'description': row.description, 'line_items': row.billing_items, 'amount': str(row.amount), 'currency': row.currency,
            'issued_on': row.issued_on.isoformat(), 'due_on': row.due_on.isoformat() if row.due_on else None,
            'status': row.status, 'overdue': row.status == 'unpaid' and bool(row.due_on and row.due_on < today),
            'receipt_number': f'RC-{row.number}' if row.received_amount > 0 else None,
            'billing_details':row.billing_details,'received_amount':format(row.received_amount,'.2f'),
            'credit_amount':format(row.credit_amount,'.2f'),'refund_amount':format(row.refund_amount,'.2f'),
            'balance_due':format(row.balance_due,'.2f'),'refundable_amount':format(row.refundable_amount,'.2f'),
            'display_status':'partial' if row.status=='unpaid' and row.received_amount>0 else row.status,
            'entries':entries,
            'reminders':[{'stage':r.stage,'status':r.status,'sent_at':r.sent_at.isoformat() if r.sent_at else None} for r in row.reminders.all() if provider or r.status=='sent'],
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
        from .billing_time import billing_today, organization_billing_zone
        today = billing_today(org)
        all_rows = org.billing_invoices.all()
        overdue = Q(status='unpaid',due_on__lt=today)
        counts = all_rows.aggregate(all=Count('pk'),unpaid=Count('pk',filter=Q(status='unpaid')),
            paid=Count('pk',filter=Q(status='paid')),void=Count('pk',filter=Q(status='void')),
            overdue=Count('pk',filter=overdue))
        rows = all_rows.select_related('payment').prefetch_related('entries','reminders')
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
                    Q(display_number__icontains=q)|Q(description__icontains=q)|Q(line_items__icontains=q)|Q(entries__reference__icontains=q)|Q(payment__reference__icontains=q)|Q(transaction_id__icontains=q)).distinct()
        offset = (page-1)*PAGE_SIZE
        return Response({'items':[invoice_data(row,today=today) for row in rows[offset:offset+PAGE_SIZE]],
                         'total':rows.count(),'page':page,'page_size':PAGE_SIZE,
                         'totals':invoice_totals(all_rows), 'counts':counts, 'today':today.isoformat(), 'time_zone':str(organization_billing_zone(org))})

    @transaction.atomic
    def post(self, request, company_id):
        form = InvoiceInput(data=request.data)
        form.is_valid(raise_exception=True)
        data = dict(form.validated_data)
        org = get_object_or_404(Organization.objects.select_for_update(), pk=company_id, deleted_at__isnull=True)
        old = org.billing_invoices.filter(request_id=data['request_id']).first()
        if old:
            if any(getattr(old, key) != value for key,value in data.items()):
                raise ValidationError({'request_id':'Invoice request already used with different details'})
            return Response(invoice_data(old))
        from .billing_time import billing_today
        today = billing_today(org)
        if data['due_on'] and data['due_on'] < today:
            raise ValidationError({'due_on':'Due date cannot precede the issue date'})
        license_row = getattr(org,'license',None)
        data.setdefault('contact_email', (license_row.contact_email if license_row else '') or '')
        phone=getattr(license_row,'phone','') or ''
        dialing_code=getattr(license_row,'country_code','') or ''
        data.setdefault('contact_phone', (dialing_code+' '+phone).strip() if phone and dialing_code else phone)
        if 'billing_details' not in data:
            data['billing_details'] = {
                'customer_address':getattr(license_row,'address','') or '',
                'customer_tax_id':getattr(license_row,'tax_number','') or '',
            }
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
        from .billing_time import billing_today
        if data['paid_on']>billing_today(row.organization):
            raise ValidationError({'paid_on':'Payment date cannot be in the future'})
        if row.status == 'paid':
            payment=getattr(row,'payment',None)
            if payment and all(getattr(payment,key)==value for key,value in data.items()):
                return Response(invoice_data(row))
            raise ValidationError({'detail':'Payment already recorded; duplicate or conflicting payment is not allowed'})
        if row.status != 'unpaid' or row.entries.exists():
            raise ValidationError({'detail':'Use the payment verification workflow for adjusted or partially paid invoices.'})
        if data['paid_on'] < row.issued_on:
            raise ValidationError({'paid_on':'Payment date cannot precede invoice issue date'})
        BillingPayment.objects.create(invoice=row,actor=request.user,**data)
        row.status='paid'
        row.received_amount=row.amount
        row.save(update_fields=['status','received_amount'])
        audit(row.organization,request.user,'payment_recorded',{'invoice':row.number,'amount':str(row.amount),'currency':row.currency})
        return Response(invoice_data(BillingInvoice.objects.select_related('payment').get(pk=row.pk)),status=201)


class InvoiceVoidView(PlatformView):
    @transaction.atomic
    def post(self,request,company_id,invoice_id):
        row=locked_invoice(company_id,invoice_id)
        if row.status=='void':
            return Response(invoice_data(row))
        if row.status!='unpaid' or row.entries.exclude(status='rejected').exists() or row.received_amount:
            raise ValidationError({'detail':'Invoices with payments, pending verification or financial adjustments cannot be voided.'})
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
        requested=request.data.get('document')
        if requested is not None and requested not in ('invoice','receipt'):
            raise ValidationError({'document':'Choose invoice or receipt.'})
        is_receipt=requested=='receipt' or (requested is None and row.status=='paid' and row.received_amount>0)
        pdf=invoice_pdf_response(row, 'receipt' if is_receipt else 'invoice')
        attachment=pdf.file_to_stream.read()
        pdf.close()
        document='payment receipt' if is_receipt else 'invoice'
        subject=f'{document.title()} {row.number} from {row.issuer_name}'
        body=(f'Hello {row.company_name},\n\nPlease find the {document} for invoice {row.number} attached.\n'
              f'Invoice number: {row.number}\n'
              +(f'Receipt number: RC-{row.number}\nPayment received: {row.currency} {row.received_amount}\n' if is_receipt else '')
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
        document = 'receipt' if row.status == 'paid' and row.received_amount > 0 else 'invoice'
    if document not in ('invoice', 'receipt'):
        raise ValidationError({'document': 'Choose invoice or receipt.'})
    if document == 'receipt' and row.received_amount <= 0:
        raise ValidationError({'document': 'A receipt requires a recorded payment.'})
    from .billing_time import billing_today
    output, filename = build_document(row, billing_today(row.organization), document)
    response = FileResponse(output, as_attachment=True, filename=filename, content_type='application/pdf')
    response['X-Content-Type-Options'] = 'nosniff'
    response['Cache-Control'] = 'private, no-store'
    return response


def workspace_invoice_filters(rows, params, today=None):
    status=params.get('status','')
    q=params.get('q','').strip()
    if status not in ('','unpaid','paid','void','overdue','partial') or len(q)>300:
        raise ValidationError('Invalid invoice filters.')
    if status=='overdue': rows=rows.filter(status='unpaid',due_on__lt=today or timezone.localdate())
    elif status=='partial': rows=rows.filter(status='unpaid',received_amount__gt=0)
    elif status: rows=rows.filter(status=status)
    start=params.get('start')
    end=params.get('end')
    date_field=serializers.DateField()
    if start: start=date_field.run_validation(start); rows=rows.filter(issued_on__gte=start)
    if end: end=date_field.run_validation(end); rows=rows.filter(issued_on__lte=end)
    if start and end and start>end:
        raise ValidationError('Start date must not follow end date.')
    if q:
        rows=rows.annotate(display_number=Concat(Value('TW-'),Upper(Replace(Cast('pk',output_field=CharField()),Value('-'),Value(''))),output_field=CharField())).filter(
            Q(display_number__icontains=q)|Q(description__icontains=q)|Q(line_items__icontains=q)|Q(transaction_id__icontains=q)|Q(payment__reference__icontains=q)|Q(entries__reference__icontains=q,entries__status='approved')|Q(entries__reference__icontains=q,entries__workspace_submitted=True)).distinct()
    return rows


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
        if status not in ('','unpaid','paid','void','overdue','partial'): raise ValidationError({'status':'Invalid invoice status'})
        from .billing_time import billing_today, organization_billing_zone
        today=billing_today(membership.organization)
        rows=membership.organization.billing_invoices.select_related('payment').prefetch_related('entries','reminders').order_by('-issued_on','-created_at')
        counts=rows.aggregate(all=Count('pk'),unpaid=Count('pk',filter=Q(status='unpaid')),
            paid=Count('pk',filter=Q(status='paid')),void=Count('pk',filter=Q(status='void')),
            overdue=Count('pk',filter=Q(status='unpaid',due_on__lt=today)))
        rows=workspace_invoice_filters(rows,request.query_params,today)
        offset=(page-1)*PAGE_SIZE
        return Response({'items':[invoice_data(row,provider=False,today=today) for row in rows[offset:offset+PAGE_SIZE]],
            'total':rows.count(),'page':page,'page_size':PAGE_SIZE,'totals':invoice_totals(membership.organization.billing_invoices.all()),
            'counts':counts,'today':today.isoformat(),'time_zone':str(organization_billing_zone(membership.organization))})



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
