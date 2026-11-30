"""Read-only provider audit directory over existing company and global events."""
from datetime import timedelta
from django.db.models import Q
from django.utils import timezone
from rest_framework import serializers
from rest_framework.exceptions import ValidationError
from rest_framework.response import Response
from .models import PlatformAuditEntry
from .platform_admin import PlatformView, PAGE_SIZE

EXPORT_LIMIT = 1000


def event_data(row):
    return {'id':str(row.pk),'company_id':str(row.organization_id) if row.organization_id else None,
            'company':row.organization.name if row.organization_id else 'Platform-wide',
            'actor':row.actor.email,'action':row.action,'created_at':row.created_at.isoformat(),'changes':row.changes}


class AuditFilters(serializers.Serializer):
    q = serializers.CharField(required=False, allow_blank=True, max_length=254, default='')
    company = serializers.UUIDField(required=False)
    scope = serializers.ChoiceField(choices=('all','company','platform'),default='all')
    action = serializers.CharField(required=False,allow_blank=True,max_length=40,default='')
    days = serializers.ChoiceField(choices=(0,7,30,90),default=30)
    page = serializers.IntegerField(min_value=1,max_value=100000,default=1)
    export = serializers.BooleanField(default=False)

    def validate(self,data):
        if data.get('company') and data['scope']=='platform':
            raise ValidationError('A company filter cannot be combined with platform-wide scope')
        return data


class PlatformAuditView(PlatformView):
    def get(self,request):
        form=AuditFilters(data=request.query_params)
        form.is_valid(raise_exception=True)
        filters=form.validated_data
        rows=PlatformAuditEntry.objects.select_related('organization','actor')
        if filters['days']:
            rows=rows.filter(created_at__gte=timezone.now()-timedelta(days=filters['days']))
        if filters['scope']=='company':
            rows=rows.filter(organization__isnull=False)
        elif filters['scope']=='platform':
            rows=rows.filter(organization__isnull=True)
        if filters.get('company'):
            rows=rows.filter(organization_id=filters['company'])
        if filters['q']:
            q=filters['q']
            rows=rows.filter(Q(organization__name__icontains=q)|Q(actor__email__icontains=q)|Q(action__icontains=q))
        actions=list(rows.order_by('action').values_list('action',flat=True).distinct())
        if filters['action']:
            rows=rows.filter(action=filters['action'])
        total=rows.count()
        page=filters['page']
        if filters['export']:
            return Response({'items':[event_data(r) for r in rows[:EXPORT_LIMIT]],'total':total,'limit':EXPORT_LIMIT})
        offset=(page-1)*PAGE_SIZE
        return Response({'items':[event_data(r) for r in rows[offset:offset+PAGE_SIZE]],'total':total,'page':page,
                         'page_size':PAGE_SIZE,'actions':actions})
