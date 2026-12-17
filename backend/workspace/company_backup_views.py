from django.http import FileResponse
from rest_framework import serializers
from rest_framework.exceptions import NotFound
from rest_framework.response import Response
from .platform_admin import PlatformView
from .platform_backups import BackupUnavailable
from . import company_backups as archives, backup_control as control
from .models import Organization, PlatformAuditEntry


class CompanyBackupInput(serializers.Serializer):
    kind = serializers.ChoiceField(choices=('company_create', 'company_verify', 'company_delete'))
    company_id = serializers.UUIDField(required=False)
    backup_id = serializers.RegexField(r'^[0-9a-f]{32}$', required=False)
    confirmation = serializers.CharField(required=False, max_length=80)


class CompanyBackupView(PlatformView):
    def get(self, request):
        companies = Organization.objects.filter(deleted_at__isnull=True).order_by('name', 'pk')
        return Response({'companies': list(companies.values('id', 'name')), 'items': archives.records()})

    def post(self, request):
        form = CompanyBackupInput(data=request.data)
        form.is_valid(raise_exception=True)
        data = form.validated_data
        kind = data['kind']
        if kind == 'company_create':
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
        try:
            job = control.enqueue(kind, identifier, actor=str(request.user.pk))
        except ValueError as exc:
            raise BackupUnavailable(str(exc)) from None
        PlatformAuditEntry.objects.create(actor=request.user, organization=company,
            action='backup.' + kind + '.requested', changes={'identifier': identifier, 'job_id': job['id']})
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
