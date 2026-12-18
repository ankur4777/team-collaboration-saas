from django.http import FileResponse
from rest_framework import serializers
from rest_framework.exceptions import NotFound
from rest_framework.response import Response
from .platform_admin import PlatformView
from .platform_backups import BackupUnavailable
from . import company_backups as archives, backup_control as control, company_recovery
from .models import Organization, PlatformAuditEntry


class CompanyBackupInput(serializers.Serializer):
    kind = serializers.ChoiceField(choices=('company_create', 'company_verify', 'company_delete', 'company_drill', 'company_restore', 'company_delete_many'))
    company_id = serializers.UUIDField(required=False)
    backup_id = serializers.RegexField(r'^[0-9a-f]{32}$', required=False)
    backup_ids = serializers.ListField(child=serializers.RegexField(r'^[0-9a-f]{32}$'), required=False, min_length=1, max_length=100)
    password = serializers.CharField(required=False, write_only=True, trim_whitespace=False, max_length=1024)
    confirmation = serializers.CharField(required=False, max_length=80)


class CompanyBackupView(PlatformView):
    def get(self, request):
        companies = Organization.objects.filter(deleted_at__isnull=True).order_by('name', 'pk')
        return Response({'companies': list(companies.values('id', 'name')), 'items': archives.records(), 'schedules': control.company_schedules()})

    def post(self, request):
        form = CompanyBackupInput(data=request.data)
        form.is_valid(raise_exception=True)
        data = form.validated_data
        kind = data['kind']
        ids = data.get('backup_ids')
        if kind != 'company_delete_many' and ids is not None:
            raise serializers.ValidationError({'backup_ids': 'Only bulk deletion accepts multiple IDs'})
        if kind == 'company_delete_many':
            if 'company_id' in data or 'backup_id' in data or not ids or data.get('confirmation') != f'DELETE {len(ids)} BACKUPS':
                raise serializers.ValidationError({'confirmation': 'Confirm the selected company backups'})
            try:
                archives.deletable_many(ids)
            except (ValueError, OSError):
                raise BackupUnavailable('Selected company backups are unavailable') from None
            company, identifier = None, None
        elif kind == 'company_create':
            if 'backup_id' in data or 'company_id' not in data:
                raise serializers.ValidationError({'company_id': 'Select one company'})
            company = Organization.objects.filter(pk=data['company_id'], deleted_at__isnull=True).first()
            if not company:
                raise NotFound('Company not found')
            identifier = company.pk.hex
        else:
            if 'company_id' in data or 'backup_id' not in data:
                raise serializers.ValidationError({'backup_id': 'Select one company backup'})
            identifier = data['backup_id']
            try:
                meta = archives.manifest(identifier)
            except (ValueError, OSError, KeyError, TypeError):
                raise NotFound('Company backup not found') from None
            company = Organization.objects.filter(pk=meta['company_id']).first()
            if kind == 'company_delete' and data.get('confirmation') != 'DELETE ' + identifier:
                raise serializers.ValidationError({'confirmation': 'Confirm deletion of the selected backup'})
        if kind == 'company_restore':
            from django.core.cache import cache
            key = f'backup-restore-auth:{request.user.pk}'
            attempts = cache.get(key, 0)
            if attempts >= 5:
                raise BackupUnavailable('Too many restore password attempts. Try again in one hour.')
            if not request.user.check_password(data.get('password', '')):
                cache.set(key, attempts + 1, 3600)
                raise serializers.ValidationError({'password': 'Your current Super Admin password is incorrect'})
            if data.get('confirmation') != 'RESTORE ' + identifier or not company_recovery.recent(meta):
                raise BackupUnavailable('Confirm the backup ID and run a recent successful recovery test with eligible records')
            cache.delete(key)
        try:
            job = control.enqueue(kind, identifier, actor=str(request.user.pk), backup_ids=ids)
        except ValueError as exc:
            raise BackupUnavailable(str(exc)) from None
        PlatformAuditEntry.objects.create(actor=request.user, organization=company,
            action='backup.' + kind + '.requested', changes={'identifier': identifier, 'job_id': job['id'], 'backup_ids': ids})
        return Response(job, status=202)


class CompanyBackupDownloadView(PlatformView):
    def get(self, request, backup_id):
        try:
            archives.manifest(backup_id)
        except (ValueError, OSError, KeyError, TypeError):
            raise NotFound('Company backup not found') from None
        try:
            archives.verify(backup_id, record=False)
            archive = (archives.directory(backup_id) / 'company.zip').open('rb')
        except (ValueError, OSError, KeyError, TypeError):
            raise BackupUnavailable('Company backup integrity check failed') from None
        response = FileResponse(archive, as_attachment=True,
            filename=f'teamworkspace-company-backup-{backup_id}.zip', content_type='application/zip')
        response['X-Content-Type-Options'] = 'nosniff'
        return response

class CompanyScheduleInput(serializers.Serializer):
    company_id = serializers.UUIDField()
    enabled = serializers.BooleanField()
    frequency = serializers.ChoiceField(choices=('daily','weekly','monthly'))
    time = serializers.RegexField(r'^\d{2}:\d{2}$')
    timezone = serializers.CharField(max_length=80)
    weekday = serializers.IntegerField(min_value=0,max_value=6)
    monthday = serializers.IntegerField(min_value=1,max_value=31,default=1)
    retention_days = serializers.IntegerField(min_value=1,max_value=365,required=False)
    keep_count = serializers.IntegerField(min_value=2,max_value=100,required=False)


class CompanyScheduleView(PlatformView):
    def patch(self, request):
        form = CompanyScheduleInput(data=request.data)
        form.is_valid(raise_exception=True)
        config = dict(form.validated_data)
        company = Organization.objects.filter(pk=config.pop('company_id'), deleted_at__isnull=True).first()
        if not company:
            raise NotFound('Company not found')
        try:
            result = control.save_company_schedule(str(company.pk), config)
        except ValueError as exc:
            raise serializers.ValidationError({'detail': str(exc)}) from None
        PlatformAuditEntry.objects.create(actor=request.user, organization=company,
            action='backup.company_schedule.updated', changes=config)
        return Response(result)
