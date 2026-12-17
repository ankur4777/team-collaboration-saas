"""Private offline database + attachment snapshots; never serve archive bytes."""
import hashlib
import json
import os
import re
import shutil
import sqlite3
import subprocess
import tarfile
import tempfile
import uuid
from pathlib import Path
from django.conf import settings
from django.utils import timezone

ID_PATTERN = re.compile(r'^[0-9a-f]{32}$')
FILES = {'mysql': ('database.sql','uploads.tar.gz'), 'sqlite': ('database.sqlite3','uploads.tar.gz')}


def root_path():
    return Path(os.environ.get('BACKUP_ROOT', Path(settings.BASE_DIR) / 'platform_backups'))


def checksum(path):
    digest = hashlib.sha256()
    with path.open('rb') as source:
        for chunk in iter(lambda: source.read(1024*1024), b''):
            digest.update(chunk)
    return digest.hexdigest()


def manifest_write(directory, metadata):
    # Atomic publication; failed writes cannot leave a partial manifest.
    with tempfile.NamedTemporaryFile(mode='w', encoding='utf-8', dir=directory, delete=False) as f:
        tmp = Path(f.name)
        json.dump(metadata,f)
        f.flush()
        os.fsync(f.fileno())
    try:
        os.replace(tmp,directory/'manifest.json')
        handle=os.open(directory,os.O_RDONLY|os.O_DIRECTORY)
        try:
            os.fsync(handle)
        finally:
            os.close(handle)
    finally:
        tmp.unlink(missing_ok=True)


def backup_directory(backup_id):
    if not ID_PATTERN.fullmatch(backup_id):
        raise ValueError('Invalid backup ID')
    directory = root_path()/backup_id
    if directory.is_symlink() or not directory.is_dir():
        raise ValueError('Backup not found')
    return directory


def read_manifest(directory):
    manifest=directory/'manifest.json'
    if manifest.is_symlink() or not manifest.is_file() or manifest.stat().st_size>65536:
        raise ValueError('Invalid manifest')
    data=json.loads(manifest.read_text(encoding='utf-8'))
    if data.get('id')!=directory.name or data.get('status') not in ('complete','failed') or data.get('engine') not in FILES:
        raise ValueError('Invalid manifest')
    return data


def dump_database(engine, destination, db):
    if engine=='sqlite':
        # Open read-only, avoiding accidental creation of an empty source database.
        uri=Path(db['NAME']).resolve().as_uri()+'?mode=ro'
        with sqlite3.connect(uri,uri=True) as source, sqlite3.connect(destination) as target:
            source.backup(target)
        return
    args=['mysqldump','--single-transaction','--quick','--skip-lock-tables','--no-tablespaces',
          '--host='+str(db['HOST'] or 'localhost'),'--port='+str(db['PORT'] or '3306'),
          '--user='+str(db['USER']),'--',str(db['NAME'])]
    env={**os.environ,'MYSQL_PWD':str(db['PASSWORD'] or '')}
    with destination.open('wb') as output:
        subprocess.run(args,env=env,stdout=output,stderr=subprocess.PIPE,check=True,timeout=3600)


def archive_uploads(destination):
    media=Path(settings.MEDIA_ROOT)
    if not media.is_dir():
        raise ValueError('Private upload directory does not exist')
    # The operator must stop all application writers before invoking the command.
    # Do not include symlinks, device files or other special files.
    def regular(info):
        if info.isdir() or info.isfile():
            return info
        raise ValueError('Unsupported special file in private uploads')
    with tarfile.open(destination,'w:gz',dereference=False) as archive:
        archive.add(media,arcname='private_uploads',filter=regular)


def create_backup():
    db=settings.DATABASES['default']
    engine={'django.db.backends.mysql':'mysql','django.db.backends.sqlite3':'sqlite'}.get(db['ENGINE'])
    if engine is None:
        raise ValueError('Unsupported database engine')
    root=root_path()
    root.mkdir(mode=0o700,parents=True,exist_ok=True)
    backup_id=uuid.uuid4().hex
    directory=root/backup_id
    directory.mkdir(mode=0o700)
    meta={'id':backup_id,'created_at':timezone.now().isoformat(),'engine':engine,'status':'failed',
          'size_bytes':0,'verified_at':None}
    try:
        db_file, uploads_file=FILES[engine]
        dump_database(engine,directory/db_file,db)
        from .backup_recovery import inventory, database
        meta['inventory']=inventory(db)
        # Writers are stopped; record the company names at snapshot time, not at list time.
        # Bound the manifest size even on very large multi-tenant installations.
        if 'workspace_organization' in meta['inventory']['tables']:
            with database(db) as connection:
                cursor = connection.cursor()
                try:
                    cursor.execute('SELECT name FROM workspace_organization ORDER BY name, id LIMIT 20')
                    meta['company_names'] = [str(row[0]) for row in cursor.fetchall()]
                finally:
                    cursor.close()
        meta['format_version']=2
        if not (directory/db_file).stat().st_size:
            raise ValueError('Empty database backup')
        archive_uploads(directory/uploads_file)
        meta['files']={name:{'sha256':checksum(directory/name),'size_bytes':(directory/name).stat().st_size} for name in FILES[engine]}
        meta['size_bytes']=sum(f['size_bytes'] for f in meta['files'].values())
        meta['status']='complete'
        manifest_write(directory,meta)
        return meta
    except Exception:
        for name in FILES[engine]:
            (directory/name).unlink(missing_ok=True)
        meta.update(status='failed',size_bytes=0)
        meta.pop('files',None)
        manifest_write(directory,meta)
        raise RuntimeError('Backup failed. Failed record: '+backup_id) from None


def verify_backup(backup_id, *, record=True):
    directory=backup_directory(backup_id)
    meta=read_manifest(directory)
    if meta['status']!='complete':
        raise ValueError('Backup is not complete')
    for name in FILES[meta['engine']]:
        path=directory/name
        expected=meta['files'][name]
        if path.is_symlink() or not path.is_file() or path.stat().st_size!=expected['size_bytes'] or checksum(path)!=expected['sha256']:
            # Revoke a previously successful integrity check after corruption.
            if record:
                meta['verified_at']=None
                manifest_write(directory,meta)
            raise ValueError('Backup integrity check failed')
    if record:
        meta['verified_at']=timezone.now().isoformat()
        manifest_write(directory,meta)
    return meta


def backup_records():
    root=root_path()
    if not root.is_dir():
        return []
    rows=[]
    for directory in root.iterdir():
        if not ID_PATTERN.fullmatch(directory.name) or directory.is_symlink() or not directory.is_dir():
            continue
        try:
            row=read_manifest(directory)
            rows.append({**{key:row[key] for key in ('id','created_at','engine','status','size_bytes','verified_at')}, 'offsite': row.get('offsite'), 'recovery_test': row.get('recovery_test'), 'format_version': row.get('format_version', 1), 'company_names': row.get('company_names'), 'company_count': (row.get('inventory') or {}).get('tables', {}).get('workspace_organization')})
        except (OSError,ValueError,KeyError,TypeError):
            continue
    return sorted(rows,key=lambda r:r['created_at'],reverse=True)


def deletable_backup(backup_id):
    """Resolve only a recorded local snapshot; retain the last completed copy."""
    directory = backup_directory(backup_id)
    manifest = read_manifest(directory)
    if manifest['status'] == 'complete' and not any(
        row['status'] == 'complete' and row['id'] != backup_id for row in backup_records()
    ):
        raise ValueError('Keep at least one completed backup. Create another backup before deleting this one.')
    return directory


def delete_backup(backup_id):
    """Called by the serialized backup worker, never the read-only API."""
    directory = deletable_backup(backup_id)
    shutil.rmtree(directory)
    return {'backup_id': backup_id, 'message': 'Backup permanently deleted from server storage'}


def deletable_backups(backup_ids):
    """Validate the entire selection before removing any snapshot."""
    if not isinstance(backup_ids, list) or not 1 <= len(backup_ids) <= 100:
        raise ValueError('Select between 1 and 100 backups.')
    if any(not isinstance(item, str) or not ID_PATTERN.fullmatch(item) for item in backup_ids):
        raise ValueError('Invalid backup ID')
    if len(set(backup_ids)) != len(backup_ids):
        raise ValueError('Duplicate backup IDs')
    directories = [backup_directory(item) for item in backup_ids]
    manifests = [read_manifest(directory) for directory in directories]
    if any(row['status'] == 'complete' for row in manifests) and not any(
        row['status'] == 'complete' and row['id'] not in backup_ids for row in backup_records()
    ):
        raise ValueError('Keep at least one completed backup. Deselect a completed backup and try again.')
    return directories


def delete_backups(backup_ids):
    """Remove only validated local snapshots, reporting any filesystem failure."""
    directories = deletable_backups(backup_ids)
    deleted, failed = [], []
    for directory in directories:
        try:
            delete_backup(directory.name)
            deleted.append(directory.name)
        except (OSError, ValueError, KeyError, TypeError):
            failed.append(directory.name)
    message = f'{len(deleted)} of {len(backup_ids)} backups permanently deleted from server storage.'
    if failed:
        message += f' {len(failed)} could not be deleted; inspect the backup agent logs.'
    return {'deleted_ids': deleted, 'failed_ids': failed, 'message': message}
