import os
import tempfile
import zipfile
from django.http import FileResponse
from rest_framework import serializers
from rest_framework.exceptions import APIException, NotFound
from rest_framework.response import Response
from .backup_storage import backup_records, backup_directory, read_manifest, verify_backup, deletable_backup, deletable_backups, FILES
from .platform_admin import PlatformView, PAGE_SIZE


class BackupUnavailable(APIException):
    status_code=409
    default_detail='This backup is not available for download.'


class BackupDirectoryView(PlatformView):
    def get(self,request):
        page=serializers.IntegerField(min_value=1,max_value=100000).run_validation(request.query_params.get('page','1'))
        rows=backup_records()
        offset=(page-1)*PAGE_SIZE
        return Response({'items':rows[offset:offset+PAGE_SIZE],'total':len(rows),'page':page,'page_size':PAGE_SIZE})


class BackupDownloadView(PlatformView):
    """Download a verified database + private-upload snapshot as one ZIP."""
    def get(self,request,backup_id):
        try:
            directory=backup_directory(backup_id)
            manifest=read_manifest(directory)
        except (ValueError,OSError,KeyError,TypeError):
            raise NotFound('Backup not found.')
        if manifest['status']!='complete':
            raise BackupUnavailable('Only completed backups can be downloaded.')
        try:
            # API containers mount the backup volume read-only; download checks
            # hashes without attempting to update the operator manifest.
            manifest=verify_backup(backup_id,record=False)
        except (ValueError,OSError,KeyError,TypeError):
            raise BackupUnavailable('Backup verification failed. The archive is not available for download.')
        files=FILES[manifest['engine']]
        archive=tempfile.TemporaryFile(mode='w+b')
        try:
            with zipfile.ZipFile(archive,'w',compression=zipfile.ZIP_STORED) as bundle:
                for name in files:
                    path=directory/name
                    if path.is_symlink() or not path.is_file():
                        raise BackupUnavailable('Backup verification failed. The archive is not available for download.')
                    bundle.write(path,arcname=name)
                bundle.writestr('manifest.json',(directory/'manifest.json').read_bytes())
            archive.seek(0)
            response=FileResponse(archive,as_attachment=True,
                filename=f'teamworkspace-backup-{backup_id}.zip',content_type='application/zip')
            response['Content-Length']=str(os.fstat(archive.fileno()).st_size)
            response['Cache-Control']='private, no-store'
            response['X-Content-Type-Options']='nosniff'
            return response
        except Exception:
            archive.close()
            raise


class BackupPolicyInput(serializers.Serializer):
    enabled = serializers.BooleanField()
    frequency = serializers.ChoiceField(choices=('daily', 'weekly'))
    time = serializers.RegexField(r'^\d{2}:\d{2}$')
    timezone = serializers.CharField(max_length=100)
    weekday = serializers.IntegerField(min_value=0, max_value=6)
    retention_days = serializers.IntegerField(min_value=1, max_value=365)
    keep_count = serializers.IntegerField(min_value=2, max_value=100)


class BackupControlView(PlatformView):
    def get(self, request):
        from . import backup_control as control, backup_offsite as offsite
        result = control.status()
        try:
            result['offsite'] = offsite.state()
        except ValueError:
            result['offsite'] = {'configured': False, 'ready': False, 'encryption_ready': False,
                                 'provider': 'S3-compatible', 'destination': '', 'configuration_error': True}
        return Response(result)

    def patch(self, request):
        from . import backup_control as control
        from .models import PlatformAuditEntry
        form = BackupPolicyInput(data=request.data)
        form.is_valid(raise_exception=True)
        try:
            saved = control.save_policy(form.validated_data)
        except ValueError as exc:
            raise serializers.ValidationError({'detail': str(exc)}) from None
        PlatformAuditEntry.objects.create(actor=request.user, action='backup.policy.updated', changes=saved)
        return Response(saved)


class BackupOperationInput(serializers.Serializer):
    kind = serializers.ChoiceField(choices=('create', 'verify', 'drill', 'restore', 'upload', 'fetch', 'delete', 'delete_many'))
    backup_id = serializers.RegexField(r'^[0-9a-f]{32}$', required=False)
    backup_ids = serializers.ListField(
        child=serializers.RegexField(r'^[0-9a-f]{32}$', trim_whitespace=False, max_length=32),
        required=False, write_only=True, max_length=1024,
    )
    confirmation = serializers.CharField(required=False, max_length=80)


class BackupOperationView(PlatformView):
    def post(self, request):
        from . import backup_control as control, backup_offsite as offsite
        from .models import PlatformAuditEntry
        form = BackupOperationInput(data=request.data)
        form.is_valid(raise_exception=True)
        data = form.validated_data
        kind, backup_id = data['kind'], data.get('backup_id')
        backup_ids = data.get('backup_ids')
        if kind == 'delete_many':
            if backup_id or not backup_ids or len(set(backup_ids)) != len(backup_ids):
                raise serializers.ValidationError({'backup_ids': 'Select unique backup IDs'})
            if data.get('confirmation') != f'DELETE {len(backup_ids)} BACKUPS':
                raise serializers.ValidationError({'confirmation': 'Confirm deletion of all selected backups'})
            try:
                deletable_backups(backup_ids)
            except (ValueError, OSError, KeyError, TypeError) as exc:
                raise BackupUnavailable(str(exc) if isinstance(exc, ValueError) else 'Selected backup is unavailable') from None
        elif backup_ids is not None:
            raise serializers.ValidationError({'backup_ids': 'Only bulk deletion accepts multiple IDs'})
        if kind not in ('create', 'delete_many') and not backup_id:
            raise serializers.ValidationError({'backup_id': 'Select a backup'})
        if kind not in ('create', 'fetch', 'delete_many'):
            try:
                manifest = read_manifest(backup_directory(backup_id))
            except (ValueError, OSError, KeyError, TypeError):
                raise NotFound('Backup not found.') from None
            if kind != 'delete' and manifest['status'] != 'complete':
                raise BackupUnavailable('Select a completed backup')
        if kind == 'delete':
            if data.get('confirmation') != f'DELETE {backup_id}':
                raise serializers.ValidationError({'confirmation': 'Confirm deletion of the selected backup'})
            try:
                deletable_backup(backup_id)
            except (ValueError, OSError, KeyError, TypeError):
                raise BackupUnavailable('Cannot delete this backup. Keep at least one completed backup and try again.') from None
        if kind in ('upload', 'fetch'):
            try:
                offsite_ready = offsite.state()['ready']
            except ValueError:
                raise BackupUnavailable('Correct the off-site storage configuration on the server first') from None
            if not offsite_ready:
                raise BackupUnavailable('Configure off-site storage and its encryption key on the server first')
        if kind == 'restore':
            from datetime import datetime, timedelta, timezone
            from django.core.cache import cache
            key = f'backup-restore-auth:{request.user.pk}'
            attempts = cache.get(key, 0)
            if attempts >= 5:
                raise BackupUnavailable('Too many restore password attempts. Try again in one hour.')
            if not request.user.check_password(data.get('password', '')):
                cache.set(key, attempts + 1, 3600)
                raise serializers.ValidationError({'password': 'Your current Super Admin password is incorrect'})
            if data.get('confirmation') != f'RESTORE {backup_id}':
                raise serializers.ValidationError({'confirmation': 'Type RESTORE followed by the complete backup ID'})
            test = manifest.get('recovery_test') or {}
            stamp = test.get('tested_at')
            try:
                recent = stamp and datetime.fromisoformat(stamp) >= datetime.now(timezone.utc) - timedelta(days=7)
            except (ValueError, TypeError):
                recent = False
            if test.get('status') != 'passed' or not recent or not manifest.get('inventory'):
                raise BackupUnavailable('Run a successful recovery test within the last seven days before restoring')
            cache.delete(key)
        try:
            job = control.enqueue(kind, backup_id, actor=str(request.user.pk), backup_ids=backup_ids)
        except ValueError as exc:
            raise BackupUnavailable(str(exc)) from None
        PlatformAuditEntry.objects.create(actor=request.user, action='backup.' + kind + '.requested',
                                           changes={'backup_id': backup_id, 'job_id': job['id'], **({'backup_ids': backup_ids} if backup_ids is not None else {})})
        return Response(job, status=202)
), required=False, min_length=1, max_length=100)
    password = serializers.CharField(required=False, write_only=True, trim_whitespace=False, max_length=1024)
    confirmation = serializers.CharField(required=False, max_length=80)


class BackupOperationView(PlatformView):
    def post(self, request):
        from . import backup_control as control, backup_offsite as offsite
        from .models import PlatformAuditEntry
        form = BackupOperationInput(data=request.data)
        form.is_valid(raise_exception=True)
        data = form.validated_data
        kind, backup_id = data['kind'], data.get('backup_id')
        if kind != 'create' and not backup_id:
            raise serializers.ValidationError({'backup_id': 'Select a backup'})
        if kind not in ('create', 'fetch'):
            try:
                manifest = read_manifest(backup_directory(backup_id))
            except (ValueError, OSError, KeyError, TypeError):
                raise NotFound('Backup not found.') from None
            if kind != 'delete' and manifest['status'] != 'complete':
                raise BackupUnavailable('Select a completed backup')
        if kind == 'delete':
            if data.get('confirmation') != f'DELETE {backup_id}':
                raise serializers.ValidationError({'confirmation': 'Confirm deletion of the selected backup'})
            try:
                deletable_backup(backup_id)
            except (ValueError, OSError, KeyError, TypeError):
                raise BackupUnavailable('Cannot delete this backup. Keep at least one completed backup and try again.') from None
        if kind in ('upload', 'fetch'):
            try:
                offsite_ready = offsite.state()['ready']
            except ValueError:
                raise BackupUnavailable('Correct the off-site storage configuration on the server first') from None
            if not offsite_ready:
                raise BackupUnavailable('Configure off-site storage and its encryption key on the server first')
        if kind == 'restore':
            from datetime import datetime, timedelta, timezone
            from django.core.cache import cache
            key = f'backup-restore-auth:{request.user.pk}'
            attempts = cache.get(key, 0)
            if attempts >= 5:
                raise BackupUnavailable('Too many restore password attempts. Try again in one hour.')
            if not request.user.check_password(data.get('password', '')):
                cache.set(key, attempts + 1, 3600)
                raise serializers.ValidationError({'password': 'Your current Super Admin password is incorrect'})
            if data.get('confirmation') != f'RESTORE {backup_id}':
                raise serializers.ValidationError({'confirmation': 'Type RESTORE followed by the complete backup ID'})
            test = manifest.get('recovery_test') or {}
            stamp = test.get('tested_at')
            try:
                recent = stamp and datetime.fromisoformat(stamp) >= datetime.now(timezone.utc) - timedelta(days=7)
            except (ValueError, TypeError):
                recent = False
            if test.get('status') != 'passed' or not recent or not manifest.get('inventory'):
                raise BackupUnavailable('Run a successful recovery test within the last seven days before restoring')
            cache.delete(key)
        try:
            job = control.enqueue(kind, backup_id, actor=str(request.user.pk))
        except ValueError as exc:
            raise BackupUnavailable(str(exc)) from None
        PlatformAuditEntry.objects.create(actor=request.user, action='backup.' + kind + '.requested',
                                           changes={'backup_id': backup_id, 'job_id': job['id']})
        return Response(job, status=202)
