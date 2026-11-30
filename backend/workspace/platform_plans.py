"""Reusable provider-only plan templates. Applying a template copies access policy."""
from decimal import Decimal
from django.db import IntegrityError, transaction
from django.shortcuts import get_object_or_404
from rest_framework import serializers
from rest_framework.exceptions import ValidationError
from rest_framework.response import Response
from .models import SubscriptionPlan, Organization, CompanyLicense
from .license_access import MODULES
from .platform_billing import CURRENCIES
from .platform_admin import PlatformView, audit, license_data, companies, company_data
from .seat_limits import seat_usage


class PlanSerializer(serializers.ModelSerializer):
    currency = serializers.ChoiceField(choices=CURRENCIES)
    monthly_price = serializers.DecimalField(max_digits=12, decimal_places=2, min_value=Decimal('0'))
    yearly_price = serializers.DecimalField(max_digits=12, decimal_places=2, min_value=Decimal('0'))
    seat_limit = serializers.IntegerField(min_value=1, max_value=1000000, allow_null=True)
    storage_limit_mib = serializers.IntegerField(min_value=1, max_value=2147483647, allow_null=True)
    modules = serializers.ListField(child=serializers.ChoiceField(choices=MODULES), max_length=len(MODULES))

    class Meta:
        model = SubscriptionPlan
        fields = ('id','name','description','currency','monthly_price','yearly_price','seat_limit',
                  'storage_limit_mib','modules','enforce_modules','is_active','created_at','updated_at')
        read_only_fields = ('id','created_at','updated_at')

    def validate_name(self, value):
        rows = SubscriptionPlan.objects.filter(name__iexact=value)
        if self.instance:
            rows = rows.exclude(pk=self.instance.pk)
        if rows.exists():
            raise serializers.ValidationError('A plan with this name already exists')
        return value

    def validate_modules(self, value):
        if len(set(value)) != len(value):
            raise serializers.ValidationError('Duplicate modules are not allowed')
        return value


def save_plan(form):
    try:
        with transaction.atomic():
            return form.save()
    except IntegrityError:
        raise ValidationError({'name':'A plan with this name already exists'})


class PlanListView(PlatformView):
    def get(self, request):
        rows = SubscriptionPlan.objects.all()
        return Response({'items':PlanSerializer(rows,many=True).data})

    @transaction.atomic
    def post(self, request):
        form = PlanSerializer(data=request.data)
        form.is_valid(raise_exception=True)
        row = save_plan(form)
        result = PlanSerializer(row).data
        audit(None,request.user,'plan_created',{'plan_id':str(row.pk),'name':row.name,'values':dict(result)})
        return Response(result,status=201)


class PlanDetailView(PlatformView):
    @transaction.atomic
    def patch(self, request, plan_id):
        row = get_object_or_404(SubscriptionPlan.objects.select_for_update(),pk=plan_id)
        form = PlanSerializer(row,data=request.data,partial=True)
        form.is_valid(raise_exception=True)
        before = PlanSerializer(row).data
        result = PlanSerializer(save_plan(form)).data
        changes = {key:{'from':before[key],'to':result[key]} for key in result if key!='updated_at' and before[key]!=result[key]}
        if changes:
            audit(None,request.user,'plan_updated',{'plan_id':str(row.pk),'name':row.name,'changes':changes})
        return Response(result)


class ApplyPlanInput(serializers.Serializer):
    plan_id = serializers.UUIDField()
    billing_cycle = serializers.ChoiceField(choices=('monthly','yearly'))


class ApplyPlanView(PlatformView):
    @transaction.atomic
    def post(self, request, company_id):
        form = ApplyPlanInput(data=request.data)
        form.is_valid(raise_exception=True)
        plan = get_object_or_404(SubscriptionPlan.objects.select_for_update(),pk=form.validated_data['plan_id'])
        if not plan.is_active:
            raise ValidationError({'plan_id':'Inactive plans cannot be assigned'})
        org = get_object_or_404(Organization.objects.select_for_update(),pk=company_id)
        row,_ = CompanyLicense.objects.get_or_create(organization=org)
        if plan.seat_limit is not None and plan.seat_limit < seat_usage(org.pk,locked=True)['seats_used']:
            raise ValidationError({'seat_limit':'Plan has fewer seats than the company already uses'})
        previous = license_data(row)
        row.plan, row.seat_limit, row.modules, row.enforce_modules = plan.name,plan.seat_limit,plan.modules,plan.enforce_modules
        row.save(update_fields=['plan','seat_limit','modules','enforce_modules','updated_at'])
        current = license_data(row)
        cycle = form.validated_data['billing_cycle']
        audit(org,request.user,'subscription_plan_applied',{
            'plan_id':str(plan.pk),'plan_name':plan.name,'billing_cycle':cycle,
            'quoted_price':str(plan.monthly_price if cycle=='monthly' else plan.yearly_price),
            'currency':plan.currency,'storage_limit_mib':plan.storage_limit_mib,
            'changes':{k:{'from':previous[k],'to':current[k]} for k in current if previous[k]!=current[k]},
        })
        return Response(company_data(companies().get(pk=org.pk)))
