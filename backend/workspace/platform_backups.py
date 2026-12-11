import os
import tempfile
import zipfile
from django.http import FileResponse
from rest_framework import serializers
from rest_framework.exceptions import APIException, NotFound
from rest_framework.response import Response
from .backup_storage import backup_records, backup_directory, read_manifest, verify_backup, FILES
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
