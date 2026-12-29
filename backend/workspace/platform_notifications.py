"""Current provider alerts and explicitly published workspace announcements."""
from datetime import timedelta
import logging
from django.conf import settings
from django.core.mail import send_mail
from django.db.models import Q
from django.db import transaction
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import serializers
from rest_framework.exceptions import ValidationError, PermissionDenied
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView
from .models import Organization, OrganizationMember, CompanyLicense, BillingInvoice, SupportTicket, PlatformAnnouncement
from .platform_admin import PlatformView, PAGE_SIZE, audit
from .support import member


logger=logging.getLogger(__name__)


def send_announcement_email(row):
    memberships=OrganizationMember.objects.filter(
        role=OrganizationMember.Role.ADMIN,
        user__is_active=True,
    )
    if row.organization_id:
        memberships=memberships.filter(organization_id=row.organization_id)
        workspace=row.organization.name
    else:
        workspace='all company workspaces'
    recipients=list(memberships.exclude(user__email='').values_list('user__email',flat=True).distinct())
    if not recipients:
        return
    subject=f'TeamWorkspace announcement: {row.title}'
    message=(
        f'A new announcement was published for {workspace}.\\n\\n'
        f'{row.title}\\n'
        f'Importance: {row.get_severity_display()}\\n\\n'
        f'{row.body}\\n\\n'
        f'Open TeamWorkspace: {settings.FRONTEND_ORIGIN}/'
    )
    try:
        send_mail(subject,message,settings.DEFAULT_FROM_EMAIL,recipients,fail_silently=False)
    except Exception:
        logger.exception('Could not email workspace administrators about announcement %s',row.pk)


class AlertsView(PlatformView):
    def get(self, request):
        today = timezone.localdate()
        terms = CompanyLicense.objects.filter(status__in=('active','trial')).select_related('organization')
        expiring = terms.filter(ends_on__range=(today,today+timedelta(days=7))).filter(Q(starts_on__isnull=True)|Q(starts_on__lte=today))
        expired = terms.filter(ends_on__lt=today)
        overdue = BillingInvoice.objects.filter(status='unpaid',due_on__lt=today).select_related('organization')
        pending = SupportTicket.objects.filter(status__in=('open','in_progress')).select_related('organization')
        high = pending.filter(priority='high')
        return Response({
            'as_of':today.isoformat(),
            'counts':{'expiring':expiring.count(),'expired':expired.count(),'overdue':overdue.count(),'pending_support':pending.count(),'high_priority_support':high.count()},
            'expiring':[{'company_id':str(r.organization_id),'company':r.organization.name,'ends_on':r.ends_on.isoformat()} for r in expiring.order_by('ends_on','pk')[:20]],
            'expired':[{'company_id':str(r.organization_id),'company':r.organization.name,'ends_on':r.ends_on.isoformat()} for r in expired.order_by('-ends_on','pk')[:20]],
            'overdue':[{'company_id':str(r.organization_id),'company':r.organization.name,'number':r.number,'currency':r.currency,'amount':format(r.amount,'.2f'),'due_on':r.due_on.isoformat()} for r in overdue.order_by('due_on','pk')[:20]],
            'support':[{'id':str(r.pk),'company':r.organization.name,'subject':r.subject,'priority':r.priority,'status':r.status} for r in high.order_by('created_at','pk')[:20]],
        })


class AnnouncementInput(serializers.Serializer):
    organization_id = serializers.UUIDField(required=False,allow_null=True,default=None)
    title = serializers.CharField(max_length=160)
    body = serializers.CharField(max_length=2000)
    severity = serializers.ChoiceField(choices=('info','important'),default='info')


def announcement_data(row,provider=False):
    result={'id':str(row.pk),'title':row.title,'body':row.body,'severity':row.severity,'created_at':row.created_at.isoformat()}
    if provider:
        result.update(organization_id=str(row.organization_id) if row.organization_id else None,
                      company=row.organization.name if row.organization_id else 'All companies',
                      is_active=row.is_active)
    return result


class AnnouncementsView(PlatformView):
    def get(self, request):
        page=serializers.IntegerField(min_value=1,max_value=100000).run_validation(request.query_params.get('page','1'))
        rows=PlatformAnnouncement.objects.select_related('organization')
        offset=(page-1)*PAGE_SIZE
        return Response({'items':[announcement_data(r,True) for r in rows[offset:offset+PAGE_SIZE]],
                         'total':rows.count(),'page':page,'page_size':PAGE_SIZE})

    @transaction.atomic
    def post(self, request):
        form=AnnouncementInput(data=request.data)
        form.is_valid(raise_exception=True)
        data=dict(form.validated_data)
        org_id=data.pop('organization_id')
        org=get_object_or_404(Organization,pk=org_id) if org_id else None
        row=PlatformAnnouncement.objects.create(actor=request.user,organization=org,**data)
        audit(org,request.user,'announcement_published',{'announcement_id':str(row.pk),'title':row.title})
        transaction.on_commit(lambda: send_announcement_email(row))
        return Response(announcement_data(row,True),status=201)


class AnnouncementDetailView(PlatformView):
    @transaction.atomic
    def patch(self, request, announcement_id):
        row=get_object_or_404(PlatformAnnouncement.objects.select_for_update(),pk=announcement_id)
        active=serializers.BooleanField().run_validation(request.data.get('is_active'))
        if row.is_active!=active:
            row.is_active=active
            row.save(update_fields=['is_active'])
            audit(row.organization,request.user,'announcement_status_changed',{'announcement_id':str(row.pk),'is_active':active})
        return Response(announcement_data(row,True))


class WorkspaceAnnouncementsView(APIView):
    permission_classes=[IsAuthenticated]

    def get(self, request, company_id):
        membership=member(request)
        if membership.organization_id!=company_id:
            raise PermissionDenied('Choose the requested workspace first')
        rows=PlatformAnnouncement.objects.filter(is_active=True).filter(Q(organization__isnull=True)|Q(organization_id=company_id))
        # Withdrawn content stays hidden, including in history.
        if request.query_params.get('history') == '1':
            page=serializers.IntegerField(min_value=1,max_value=100000).run_validation(request.query_params.get('page','1'))
            offset=(page-1)*20
            result=Response({'items':[announcement_data(r) for r in rows[offset:offset+20]],'total':rows.count(),'page':page,'page_size':20})
        else:
            result=Response({'items':[announcement_data(r) for r in rows[:20]],'total':rows.count()})
        result['Cache-Control']='private, no-store'
        return result
