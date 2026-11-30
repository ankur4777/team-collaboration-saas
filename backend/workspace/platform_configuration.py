"""Non-secret provider settings. Runtime infrastructure remains environment-managed."""
from django.conf import settings
from django.db import transaction
from rest_framework import serializers
from rest_framework.response import Response
from .models import PlatformConfiguration
from .platform_admin import PlatformView, audit

CURRENCIES = ('INR','CAD','AUD','USD','GBP','EUR')


def configuration():
    return PlatformConfiguration.objects.filter(pk=1).first() or PlatformConfiguration(pk=1)


def billing_issuer():
    return configuration().issuer_name or settings.BILLING_ISSUER_NAME


class ConfigurationSerializer(serializers.ModelSerializer):
    default_currency = serializers.ChoiceField(choices=CURRENCIES)
    effective_issuer_name = serializers.SerializerMethodField()
    server_timezone = serializers.SerializerMethodField()

    class Meta:
        model = PlatformConfiguration
        fields = ('platform_name','issuer_name','support_email','business_website',
                  'default_currency','effective_issuer_name','server_timezone','updated_at')
        read_only_fields = ('updated_at',)

    def get_effective_issuer_name(self, row):
        return row.issuer_name or settings.BILLING_ISSUER_NAME

    def get_server_timezone(self, row):
        return settings.TIME_ZONE


class PlatformConfigurationView(PlatformView):
    def get(self, request):
        return Response(ConfigurationSerializer(configuration()).data)

    @transaction.atomic
    def patch(self, request):
        row, _ = PlatformConfiguration.objects.select_for_update().get_or_create(pk=1)
        form = ConfigurationSerializer(row,data=request.data,partial=True)
        form.is_valid(raise_exception=True)
        before = ConfigurationSerializer(row).data
        result = ConfigurationSerializer(form.save()).data
        changes = {key:{'from':before[key],'to':result[key]} for key in form.validated_data if before[key]!=result[key]}
        if changes:
            audit(None,request.user,'platform_settings_updated',changes)
        return Response(result)
