"""Tenant-scoped billing requests and private payment evidence."""
import hashlib
import warnings
import zipfile
from datetime import timedelta
from decimal import Decimal
from io import BytesIO
from PIL import Image, ImageOps, UnidentifiedImageError
from django.db import transaction
from django.shortcuts import get_object_or_404
from django.http import FileResponse
from django.utils import timezone
from rest_framework import serializers
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.permissions import IsAuthenticated
from rest_framework.views import APIView
from rest_framework.parsers import MultiPartParser, FormParser
from rest_framework.response import Response
from .models import (Organization, OrganizationMember, CompanyLicense, SubscriptionPlan,
                     SubscriptionChangeRequest, BillingInvoice, BillingEntry, BillingPayment, BillingPaymentProof, BillingSchedule)
from .permissions import get_active_membership
from .platform_admin import PlatformView, audit
from .platform_plans import PlanSerializer
from .platform_billing import METHODS, invoice_data, workspace_invoice_filters
from .invoice_documents import build_document

MAX_PROOF=2*1024*1024


def admin_member(request):
    membership=get_active_membership(request)
    if membership.role!=OrganizationMember.Role.ADMIN:
        raise PermissionDenied('Only workspace administrators can manage billing.')
    return membership


def lock_member(request):
    membership=admin_member(request)
    org=get_object_or_404(Organization.objects.select_for_update(),pk=membership.organization_id,deleted_at__isnull=True)
    # Recheck membership under lock after the organization lock.
    current=OrganizationMember.objects.select_for_update().filter(pk=membership.pk,user=request.user,organization=org,role='admin').first()
    if not current or (current.suspended_until and current.suspended_until>timezone.now()):
        raise PermissionDenied('Workspace administrator access is required.')
    return org


class CustomerBillingView(APIView):
    permission_classes=[IsAuthenticated]
    def finalize_response(self,request,response,*args,**kwargs):
        result=super().finalize_response(request,response,*args,**kwargs)
        result['Cache-Control']='private, no-store'
        return result


class ContactInput(serializers.Serializer):
    contact_email=serializers.EmailField(max_length=254)
    phone=serializers.RegexField(r'^[0-9]{4,15}$',required=False,allow_blank=True)
    address=serializers.CharField(max_length=500,required=False,allow_blank=True)
    tax_number=serializers.CharField(max_length=60,required=False,allow_blank=True)


def contact_data(row):
    return {key:getattr(row,key,'') for key in ('contact_email','phone','address','tax_number')}


class WorkspaceBillingContactView(CustomerBillingView):
    def get(self,request):
        member=admin_member(request)
        return Response(contact_data(CompanyLicense.objects.filter(organization_id=member.organization_id).first()))

    @transaction.atomic
    def post(self,request):
        form=ContactInput(data=request.data);form.is_valid(raise_exception=True)
        org=lock_member(request)
        row,_=CompanyLicense.objects.select_for_update().get_or_create(organization=org)
        previous=contact_data(row)
        for key,value in form.validated_data.items(): setattr(row,key,value)
        row.save(update_fields=[*form.validated_data.keys(),'updated_at'])
        changed=[key for key,value in contact_data(row).items() if previous[key]!=value]
        if changed: audit(org,request.user,'billing_contact_updated',{'fields':changed})
        return Response(contact_data(row))


class WorkspacePlansView(CustomerBillingView):
    def get(self,request):
        admin_member(request)
        return Response({'items':PlanSerializer(SubscriptionPlan.objects.filter(is_active=True),many=True).data})


class RequestInput(serializers.Serializer):
    request_id=serializers.UUIDField()
    kind=serializers.ChoiceField(choices=('renewal','upgrade','downgrade','seats'))
    plan_id=serializers.UUIDField(required=False,allow_null=True)
    billing_cycle=serializers.ChoiceField(choices=('monthly','yearly'),default='monthly')
    additional_seats=serializers.IntegerField(min_value=1,max_value=1000000,required=False,allow_null=True)
    note=serializers.CharField(max_length=500,required=False,allow_blank=True,default='')

    def validate(self,data):
        if data['kind'] in ('upgrade','downgrade') and not data.get('plan_id'):
            raise ValidationError({'plan_id':'Choose an available plan.'})
        if data['kind']=='seats' and not data.get('additional_seats'):
            raise ValidationError({'additional_seats':'Enter the requested additional seats.'})
        return data


def change_data(row):
    return {'id':str(row.pk),'kind':row.kind,'status':row.status,'details':row.details,'note':row.note,
            'decision_reason':row.decision_reason,'created_at':row.created_at.isoformat(),
            'decided_at':row.decided_at.isoformat() if row.decided_at else None}


def change_list(org,params):
    try: page=int(params.get('page','1'))
    except (TypeError,ValueError): raise ValidationError('Invalid page.')
    if not 1<=page<=100000: raise ValidationError('Invalid page.')
    rows=org.subscription_requests.all()
    status=params.get('status','')
    if status not in ('','pending','approved','rejected'): raise ValidationError('Invalid request status.')
    if status: rows=rows.filter(status=status)
    return {'items':[change_data(row) for row in rows[(page-1)*25:page*25]],'total':rows.count(),'page':page,'page_size':25}


class WorkspaceSubscriptionRequestsView(CustomerBillingView):
    def get(self,request):
        return Response(change_list(admin_member(request).organization,request.query_params))

    @transaction.atomic
    def post(self,request):
        form=RequestInput(data=request.data);form.is_valid(raise_exception=True)
        data=form.validated_data
        org=lock_member(request)
        key=data['request_id']
        kind=data['kind']
        # Persist the exact request payload separately from the quoted plan snapshot.
        payload={'plan_id':str(data['plan_id']) if data.get('plan_id') else None,'billing_cycle':data['billing_cycle'],
                 'additional_seats':data.get('additional_seats') if kind=='seats' else None}
        old=org.subscription_requests.filter(pk=key).first()
        if old:
            if old.kind!=kind or old.note!=data['note'] or any(old.details.get(k)!=v for k,v in payload.items()):
                raise ValidationError('Request ID already used with different details.')
            return Response(change_data(old))
        if SubscriptionChangeRequest.objects.filter(pk=key).exists():
            raise ValidationError('Request ID is already in use.')
        if org.subscription_requests.filter(kind=kind,status='pending').exists():
            raise ValidationError('A request of this type is already pending.')
        license_row=getattr(org,'license',None)
        details={**payload,'current_plan':getattr(license_row,'plan',''),'current_seat_limit':getattr(license_row,'seat_limit',None),
                 'current_expiry':license_row.ends_on.isoformat() if license_row and license_row.ends_on else None}
        if kind in ('upgrade','downgrade'):
            plan=get_object_or_404(SubscriptionPlan,pk=data['plan_id'],is_active=True)
            if plan.name==details['current_plan']:
                raise ValidationError('Choose a different plan.')
            details.update(plan_name=plan.name,currency=plan.currency,quoted_price=str(plan.monthly_price if data['billing_cycle']=='monthly' else plan.yearly_price),target_seat_limit=plan.seat_limit)
        if kind=='seats' and details['current_seat_limit'] is None:
            raise ValidationError('No fixed seat limit is assigned. Contact the provider for seat changes.')
        row=SubscriptionChangeRequest.objects.create(pk=key,organization=org,requester=request.user,kind=kind,details=details,note=data['note'])
        audit(org,request.user,'subscription_request_submitted',{'request':str(key),'kind':kind})
        return Response(change_data(row),status=201)


class PlatformSubscriptionRequestsView(PlatformView):
    def get(self,request,company_id):
        return Response(change_list(get_object_or_404(Organization,pk=company_id),request.query_params))


class RequestDecision(serializers.Serializer):
    decision=serializers.ChoiceField(choices=('approve','reject'))
    reason=serializers.CharField(max_length=500,required=False,allow_blank=True,default='')


class PlatformSubscriptionDecisionView(PlatformView):
    @transaction.atomic
    def post(self,request,company_id,request_id):
        form=RequestDecision(data=request.data);form.is_valid(raise_exception=True)
        org=get_object_or_404(Organization.objects.select_for_update(),pk=company_id,deleted_at__isnull=True)
        row=get_object_or_404(SubscriptionChangeRequest.objects.select_for_update(),organization=org,pk=request_id)
        decision=form.validated_data['decision']
        target='approved' if decision=='approve' else 'rejected'
        reason=form.validated_data['reason']
        if row.status==target: return Response(change_data(row))
        if row.status!='pending': raise ValidationError('Request has already been reviewed.')
        if not reason: raise ValidationError('Provide a decision note or next steps.')
        row.status=target;row.decision_reason=reason;row.reviewer=request.user;row.decided_at=timezone.now()
        row.save(update_fields=['status','decision_reason','reviewer','decided_at'])
        audit(org,request.user,'subscription_request_'+target,{'request':str(row.pk),'kind':row.kind})
        # Approval is intentionally not a license mutation or payment confirmation.
        return Response(change_data(row))


class ProofInput(serializers.Serializer):
    request_id=serializers.UUIDField()
    amount=serializers.DecimalField(max_digits=12,decimal_places=2,min_value=Decimal('0.01'))
    occurred_on=serializers.DateField()
    method=serializers.ChoiceField(choices=METHODS)
    reference=serializers.CharField(max_length=120)
    note=serializers.CharField(max_length=300,required=False,allow_blank=True,default='')
    proof=serializers.FileField(max_length=200)



def normalize_proof(upload):
    if upload.size>MAX_PROOF: raise ValidationError({'proof':'Upload a PNG or JPEG of at most 2 MB.'})
    raw=upload.read(MAX_PROOF+1)
    if len(raw)>MAX_PROOF: raise ValidationError({'proof':'Image exceeds 2 MB.'})
    try:
        with warnings.catch_warnings():
            warnings.simplefilter('error',Image.DecompressionBombWarning)
            with Image.open(BytesIO(raw)) as image:
                if image.format not in ('PNG','JPEG') or image.width*image.height>12000000 or getattr(image,'n_frames',1)!=1:
                    raise ValueError('Invalid image')
                image.load()
                image=ImageOps.exif_transpose(image).convert('RGB')
                image.thumbnail((2200,2200))
                output=BytesIO();image.save(output,format='JPEG',quality=85,optimize=True)
                result=output.getvalue()
    except (OSError,ValueError,UnidentifiedImageError,Image.DecompressionBombError,Image.DecompressionBombWarning):
        raise ValidationError({'proof':'Upload a valid single-page PNG or JPEG screenshot.'})
    if len(result)>MAX_PROOF: raise ValidationError({'proof':'Image is too large after normalization.'})
    return result,hashlib.sha256(raw).hexdigest()


class WorkspacePaymentProofView(CustomerBillingView):
    parser_classes=[MultiPartParser,FormParser]

    def post(self,request,invoice_id):
        admin_member(request)
        form=ProofInput(data=request.data);form.is_valid(raise_exception=True)
        data=dict(form.validated_data);key=data.pop('request_id')
        image,digest=normalize_proof(data.pop('proof'))
        with transaction.atomic():
            org=lock_member(request)
            row=get_object_or_404(BillingInvoice.objects.select_for_update(),pk=invoice_id,organization=org)
            old=BillingEntry.objects.filter(pk=key,invoice=row,workspace_submitted=True).first()
            if old:
                if any(getattr(old,k)!=v for k,v in data.items()) or old.proof.sha256!=digest:
                    raise ValidationError('Request ID already used for a different payment.')
                return Response(invoice_data(row,provider=False))
            if BillingEntry.objects.filter(pk=key).exists():
                raise ValidationError('Request ID is already in use.')
            from .billing_time import billing_today
            if data['occurred_on']>billing_today(org):
                raise ValidationError('Payment date cannot be in the future.')
            if row.status!='unpaid' or data['amount']>row.balance_due or data['occurred_on']<row.issued_on:
                raise ValidationError('Payment must be within the outstanding amount and dated on or after invoice issue.')
            if BillingEntry.objects.filter(invoice__organization=org,kind='payment',reference__iexact=data['reference']).exclude(status='rejected').exists() or BillingPayment.objects.filter(invoice__organization=org,reference__iexact=data['reference']).exists():
                raise ValidationError({'reference':'This transaction reference is already recorded.'})
            if row.entries.filter(workspace_submitted=True,status='pending').count()>=10:
                raise ValidationError('Too many pending payment submissions. Wait for verification.')
            entry=BillingEntry.objects.create(pk=key,invoice=row,actor=request.user,kind='payment',status='pending',workspace_submitted=True,**data)
            BillingPaymentProof.objects.create(entry=entry,image=image,sha256=digest)
            audit(org,request.user,'payment_proof_submitted',{'invoice':row.number,'entry':entry.number,'amount':str(entry.amount),'currency':row.currency})
            return Response(invoice_data(row,provider=False),status=201)


def proof_response(entry):
    proof=get_object_or_404(BillingPaymentProof,entry=entry)
    result=FileResponse(BytesIO(bytes(proof.image)),as_attachment=True,filename=entry.number+'.jpg',content_type='image/jpeg')
    result['X-Content-Type-Options']='nosniff';result['Cache-Control']='private, no-store'
    return result


class PlatformProofDownloadView(PlatformView):
    def get(self,request,company_id,invoice_id,entry_id):
        entry=get_object_or_404(BillingEntry,pk=entry_id,invoice_id=invoice_id,invoice__organization_id=company_id,workspace_submitted=True)
        return proof_response(entry)


class WorkspaceProofDownloadView(CustomerBillingView):
    def get(self,request,invoice_id,entry_id):
        member=admin_member(request)
        entry=get_object_or_404(BillingEntry,pk=entry_id,invoice_id=invoice_id,invoice__organization_id=member.organization_id,workspace_submitted=True)
        return proof_response(entry)


class WorkspaceBillingAlertsView(CustomerBillingView):
    def get(self,request):
        org=admin_member(request).organization
        from .billing_time import billing_today
        today=billing_today(org)
        schedule=BillingSchedule.objects.filter(organization=org).first()
        days=schedule.reminder_days if schedule and schedule.reminders_enabled else 7
        rows=org.billing_invoices.filter(status='unpaid',due_on__lte=today+timedelta(days=days)).order_by('due_on','pk')
        return Response({'items':[{'id':str(row.pk),'number':row.number,'due_on':row.due_on.isoformat(),
                         'currency':row.currency,'balance_due':format(row.balance_due,'.2f'),
                         'status':'overdue' if row.due_on<today else 'due_soon'} for row in rows[:100]],
                         'total':rows.count(),'email_reminders_enabled':bool(schedule and schedule.reminders_enabled),'reminder_days':days})


class WorkspaceInvoiceArchiveView(CustomerBillingView):
    def get(self,request):
        org=admin_member(request).organization
        from .billing_time import billing_today
        today=billing_today(org)
        rows=workspace_invoice_filters(org.billing_invoices.select_related('payment').order_by('issued_on','pk'),request.query_params,today)
        if rows.count()>200: raise ValidationError('Archive is limited to 200 invoices. Narrow the issue-date filters.')
        output=BytesIO()
        with zipfile.ZipFile(output,'w',compression=zipfile.ZIP_DEFLATED) as archive:
            for row in rows.iterator(chunk_size=20):
                pdf,name=build_document(row,today,'invoice')
                archive.writestr(name,pdf.getvalue())
                pdf.close()
                if row.received_amount>0:
                    pdf,name=build_document(row,today,'receipt')
                    archive.writestr(name,pdf.getvalue());pdf.close()
                if output.tell()>64*1024*1024: raise ValidationError('Archive exceeds 64 MB. Narrow the filters.')
        output.seek(0)
        result=FileResponse(output,as_attachment=True,filename='workspace-invoices.zip',content_type='application/zip')
        result['X-Content-Type-Options']='nosniff'
        return result
