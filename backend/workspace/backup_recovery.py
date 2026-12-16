"""Offline restore primitives, recovery drills, safety snapshots and retention."""
import hashlib
import os
import shutil
import sqlite3
import subprocess
import tarfile
import tempfile
from contextlib import contextmanager
from datetime import datetime, timedelta, timezone
from pathlib import Path, PurePosixPath
from django.conf import settings
from . import backup_storage as storage


def engine():
    return {'django.db.backends.mysql': 'mysql', 'django.db.backends.sqlite3': 'sqlite'}.get(settings.DATABASES['default']['ENGINE'])


@contextmanager
def database(db=None):
    db = db or settings.DATABASES['default']
    if db['ENGINE'] == 'django.db.backends.sqlite3':
        conn = sqlite3.connect(str(db['NAME']))
    else:
        import MySQLdb
        conn = MySQLdb.connect(host=str(db['HOST'] or 'localhost'), port=int(db['PORT'] or 3306),
                               user=str(db['USER']), passwd=str(db['PASSWORD']), db=str(db['NAME']), charset='utf8mb4')
    try:
        yield conn
    finally:
        conn.close()


def inventory(db=None):
    db = db or settings.DATABASES['default']
    sqlite = db['ENGINE'] == 'django.db.backends.sqlite3'
    with database(db) as conn:
        cursor = conn.cursor()
        cursor.execute("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'" if sqlite else 'SHOW TABLES')
        tables = [row[0] for row in cursor.fetchall()]
        counts = {}
        for name in tables:
            quote = '"' if sqlite else '`'
            escaped = name.replace(quote, quote + quote)
            cursor.execute(f'SELECT COUNT(*) FROM {quote}{escaped}{quote}')
            counts[name] = cursor.fetchone()[0]
        migrations = []
        if 'django_migrations' in tables:
            cursor.execute('SELECT app, name FROM django_migrations ORDER BY app, name')
            migrations = [list(row) for row in cursor.fetchall()]
        cursor.close()
    return {'tables': counts, 'migrations': migrations}


def validate_archive(path):
    """Validate the entire archive before extracting any member."""
    with tarfile.open(path, 'r:gz') as archive:
        seen = set()
        for item in archive:
            parts = PurePosixPath(item.name).parts
            if not parts or parts[0] != 'private_uploads' or '..' in parts or item.name.startswith('/'):
                raise ValueError('Unsafe upload archive path')
            canonical = str(PurePosixPath(item.name))
            if (canonical == 'private_uploads' and not item.isdir()) or canonical in seen or not (item.isdir() or item.isfile()):
                raise ValueError('Upload archive contains links, duplicate paths or special files')
            seen.add(canonical)
        if 'private_uploads' not in seen:
            raise ValueError('Upload archive root is missing')


def extract_uploads(path, destination):
    validate_archive(path)
    destination = Path(destination)
    destination.mkdir(parents=True, exist_ok=True)
    with tarfile.open(path, 'r:gz') as archive:
        archive.extractall(destination, filter='data')
    return destination / 'private_uploads'


def import_database(path, manifest):
    if manifest['engine'] != engine():
        raise ValueError('The backup database engine does not match this server')
    from django.db import connections
    connections.close_all()
    db = settings.DATABASES['default']
    if manifest['engine'] == 'sqlite':
        with sqlite3.connect(path) as source, sqlite3.connect(str(db['NAME'])) as destination:
            source.backup(destination)
            if destination.execute('PRAGMA integrity_check').fetchone() != ('ok',):
                raise ValueError('SQLite integrity check failed')
    else:
        args = ['mysql', '--host=' + str(db['HOST'] or 'localhost'), '--port=' + str(db['PORT'] or 3306),
                '--user=' + str(db['USER']), '--binary-mode', '--', str(db['NAME'])]
        with Path(path).open('rb') as source:
            subprocess.run(args, env={**os.environ, 'MYSQL_PWD': str(db['PASSWORD'])}, stdin=source,
                           stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, check=True, timeout=3600)


def verify_inventory(manifest):
    expected = manifest.get('inventory')
    actual = inventory()
    if expected and expected != actual:
        raise ValueError('Restored table counts or migration history do not match the backup')
    if not actual['tables']:
        raise ValueError('The restored database has no tables')
    if 'workspace_user' in actual['tables']:
        with database() as conn:
            cursor = conn.cursor()
            cursor.execute('SELECT COUNT(*) FROM workspace_user WHERE is_active=1 AND is_staff=1 AND is_superuser=1')
            if cursor.fetchone()[0] == 0:
                raise ValueError('The backup has no active Super Admin account')
            cursor.close()
    return {'tables_checked': len(actual['tables']), 'rows_checked': sum(actual['tables'].values())}


def invalidate_sessions():
    """Never revive login sessions or outstanding account recovery tokens."""
    with database() as conn:
        cursor = conn.cursor()
        known = inventory()['tables']
        for table in ('django_session', 'workspace_accountsession', 'workspace_pendingpasswordchange'):
            if table in known:
                cursor.execute('DELETE FROM ' + table)
        if 'workspace_user' in known:
            # Django reset links bind to last_login; restored old links must not revive.
            placeholder = '?' if settings.DATABASES['default']['ENGINE'].endswith('sqlite3') else '%s'
            cursor.execute('UPDATE workspace_user SET last_login=' + placeholder, (datetime.now(timezone.utc).replace(tzinfo=None),))
        conn.commit()
        cursor.close()


def apply_snapshot(backup_id, *, replace_uploads=True, isolated_uploads=None):
    manifest = storage.verify_backup(backup_id)
    directory = storage.backup_directory(backup_id)
    if manifest['engine'] != engine():
        raise ValueError('Backup engine does not match this server')
    # Stage and validate uploads before changing the destination database.
    media = Path(isolated_uploads or settings.MEDIA_ROOT)
    if media.is_symlink():
        raise ValueError('Upload destination cannot be a symbolic link')
    media.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=media.parent) as staging:
        extracted = extract_uploads(directory / 'uploads.tar.gz', staging)
        import_database(directory / storage.FILES[manifest['engine']][0], manifest)
        result = verify_inventory(manifest)
        if replace_uploads:
            # MEDIA_ROOT is a Docker mountpoint; preserve the mount directory itself.
            for child in media.iterdir():
                if child.is_symlink() or child.is_file():
                    child.unlink()
                elif child.is_dir():
                    shutil.rmtree(child)
                else:
                    raise ValueError('Unexpected special file in upload destination')
            for child in extracted.iterdir():
                shutil.move(str(child), media / child.name)
            # Compare every extracted upload to the immutable archived bytes.
            with tarfile.open(directory / 'uploads.tar.gz', 'r:gz') as archive:
                count = 0
                for item in archive:
                    if item.isfile():
                        digest = hashlib.sha256()
                        with archive.extractfile(item) as stream:
                            while chunk := stream.read(1024 * 1024):
                                digest.update(chunk)
                        relative = PurePosixPath(item.name).relative_to('private_uploads')
                        if storage.checksum(media / str(relative)) != digest.hexdigest():
                            raise ValueError('Restored upload checksum failed')
                        count += 1
                result['uploads_checked'] = count
    invalidate_sessions()
    return result


def drill(backup_id):
    """The host agent supplies an isolated database with deliberately limited credentials."""
    db = settings.DATABASES['default']
    if os.environ.get('BACKUP_DRILL_MODE') != '1':
        raise ValueError('Recovery drills require an explicitly isolated database')
    if engine() == 'mysql' and (db['HOST'] != 'recovery-mysql' or db['NAME'] != 'teamworkspace_recovery'):
        raise ValueError('Refusing to run a recovery drill against this database')
    if engine() == 'sqlite' and not str(db['NAME']).endswith('-recovery.sqlite3'):
        raise ValueError('SQLite recovery drills require a separate -recovery.sqlite3 database')
    manifest = storage.verify_backup(backup_id)
    manifest['recovery_test'] = {'status': 'running', 'tested_at': datetime.now(timezone.utc).isoformat()}
    storage.manifest_write(storage.backup_directory(backup_id), manifest)
    try:
        with tempfile.TemporaryDirectory() as tmp:
            result = apply_snapshot(backup_id, isolated_uploads=Path(tmp) / 'uploads')
    except Exception:
        manifest = storage.read_manifest(storage.backup_directory(backup_id))
        manifest['recovery_test'] = {'status': 'failed', 'tested_at': datetime.now(timezone.utc).isoformat()}
        storage.manifest_write(storage.backup_directory(backup_id), manifest)
        raise
    manifest = storage.read_manifest(storage.backup_directory(backup_id))
    manifest['recovery_test'] = {'status': 'passed', 'tested_at': datetime.now(timezone.utc).isoformat(), **result}
    storage.manifest_write(storage.backup_directory(backup_id), manifest)
    return manifest['recovery_test']


def restore(backup_id):
    target = storage.verify_backup(backup_id)
    if target.get('recovery_test', {}).get('status') != 'passed':
        raise ValueError('Run a successful recovery test before restoring this backup')
    if target.get('inventory', {}).get('migrations') != inventory()['migrations']:
        raise ValueError('This backup has a different schema. Restore with its matching application version in isolation.')
    if target['engine'] != engine():
        raise ValueError('Backup engine does not match this server')
    validate_archive(storage.backup_directory(backup_id) / 'uploads.tar.gz')
    safety = storage.create_backup()
    storage.verify_backup(safety['id'])
    from . import backup_offsite as offsite
    if offsite.configuration()['bucket']:
        offsite.upload(safety['id'])
    try:
        result = apply_snapshot(backup_id)
    except Exception as failure:
        try:
            apply_snapshot(safety['id'])
        except Exception:
            raise RuntimeError('RESTORE AND ROLLBACK FAILED. Keep the API stopped and recover from safety backup ' + safety['id']) from None
        raise RuntimeError('Restore failed; the previous data was recovered from safety backup ' + safety['id']) from failure
    return {'backup_id': backup_id, 'safety_backup_id': safety['id'], **result}


def prune(config, protected=()):
    cutoff = datetime.now(timezone.utc) - timedelta(days=config['retention_days'])
    rows = storage.backup_records()
    complete = [row for row in rows if row['status'] == 'complete']
    preserved = {row['id'] for row in complete[:config['keep_count']]} | set(protected)
    removed = []
    for row in rows:
        if row['id'] in preserved or datetime.fromisoformat(row['created_at']) >= cutoff:
            continue
        if row['status'] == 'complete' and not row['verified_at']:
            continue
        shutil.rmtree(storage.backup_directory(row['id']))
        removed.append(row['id'])
    return removed
