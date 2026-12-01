"""Security history for the signed-in provider; no tenant login records."""
from datetime import timedelta
from django.db.models import Count, Q
from django.utils import timezone
from rest_framework import serializers
from rest_framework.response import Response
from .models import PlatformLoginEvent
from .platform_admin import PlatformView, PAGE_SIZE


class PlatformSecurityView(PlatformView):
    def get(self, request):
        page=serializers.IntegerField(min_value=1,max_value=100000).run_validation(request.query_params.get('page','1'))
        outcome=serializers.ChoiceField(choices=('','success','failed'),allow_blank=True).run_validation(request.query_params.get('outcome',''))
        days=serializers.ChoiceField(choices=(7,30,90)).run_validation(request.query_params.get('days','30'))
        now=timezone.now()
        all_rows=PlatformLoginEvent.objects.filter(user=request.user,created_at__gte=now-timedelta(days=days))
        counts=all_rows.aggregate(success=Count('pk',filter=Q(outcome='success')),failed=Count('pk',filter=Q(outcome='failed')))
        failed_24h=PlatformLoginEvent.objects.filter(user=request.user,outcome='failed',created_at__gte=now-timedelta(hours=24)).count()
        rows=all_rows.filter(outcome=outcome) if outcome else all_rows
        offset=(page-1)*PAGE_SIZE
        return Response({'items':[{'id':str(r.pk),'outcome':r.outcome,'ip_address':r.ip_address,
            'user_agent':r.user_agent,'created_at':r.created_at.isoformat()} for r in rows[offset:offset+PAGE_SIZE]],
            'counts':counts,'failed_24h':failed_24h,'total':rows.count(),'page':page,'page_size':PAGE_SIZE,'days':days})
