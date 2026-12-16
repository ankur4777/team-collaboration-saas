"""Optional S3-compatible storage. Keys and credentials never enter API responses."""
import base64
import hashlib
import json
import shutil
import os
import re
import tempfile
import zipfile
from pathlib import Path
from cryptography.hazmat.primitives.ciphers import Cipher, algorithms, modes
from . import backup_storage as storage

MAGIC = b'TWBK1'


def configuration():
    bucket = os.environ.get('BACKUP_S3_BUCKET', '').strip()
    endpoint = os.environ.get('BACKUP_S3_ENDPOINT', '').strip()
    prefix = os.environ.get('BACKUP_S3_PREFIX', 'teamworkspace').strip('/')
    if not prefix or '..' in prefix.split('/') or not re.fullmatch(r'[A-Za-z0-9_./-]+', prefix):
        raise ValueError('Invalid off-site storage prefix')
    if endpoint and not endpoint.startswith('https://'):
        raise ValueError('Off-site storage requires an HTTPS endpoint')
    return {'bucket': bucket, 'endpoint': endpoint, 'prefix': prefix, 'region': os.environ.get('BACKUP_S3_REGION', 'us-east-1')}


def encryption_key():
    try:
        key = base64.urlsafe_b64decode(os.environ.get('BACKUP_ENCRYPTION_KEY', '').encode())
    except (ValueError, TypeError):
        key = b''
    if len(key) != 32:
        raise ValueError('Set BACKUP_ENCRYPTION_KEY to a base64-encoded 32-byte encryption key')
    return key


def state():
    config = configuration()
    configured = bool(config['bucket'])
    key_ready = False
    try:
        encryption_key()
        key_ready = True
    except ValueError:
        pass
    return {'configured': configured, 'ready': configured and key_ready, 'encryption_ready': key_ready,
            'provider': 'S3-compatible', 'destination': (config['bucket'] + '/' + config['prefix']) if configured else ''}


def client():
    import boto3
    from botocore.config import Config
    config = configuration()
    if not config['bucket']:
        raise ValueError('Off-site storage is not configured')
    encryption_key()
    # Use the standard AWS credential chain; avoid exposing credentials to the dashboard.
    return boto3.client('s3', endpoint_url=config['endpoint'] or None, region_name=config['region'],
                        config=Config(connect_timeout=15, read_timeout=120, retries={'max_attempts': 3}))


def encrypt(source, destination, key):
    nonce = os.urandom(12)
    encryptor = Cipher(algorithms.AES(key), modes.GCM(nonce)).encryptor()
    encryptor.authenticate_additional_data(MAGIC)
    with Path(source).open('rb') as src, Path(destination).open('wb') as dst:
        dst.write(MAGIC + nonce)
        while chunk := src.read(1024 * 1024):
            dst.write(encryptor.update(chunk))
        dst.write(encryptor.finalize())
        dst.write(encryptor.tag)


def decrypt(source, destination, key):
    source, destination = Path(source), Path(destination)
    try:
        with source.open('rb') as src, destination.open('wb') as dst:
            if src.read(len(MAGIC)) != MAGIC or source.stat().st_size < len(MAGIC) + 28:
                raise ValueError('Invalid encrypted backup')
            nonce = src.read(12)
            src.seek(-16, 2)
            tag = src.read(16)
            remaining = source.stat().st_size - len(MAGIC) - 28
            src.seek(len(MAGIC) + 12)
            decryptor = Cipher(algorithms.AES(key), modes.GCM(nonce, tag)).decryptor()
            decryptor.authenticate_additional_data(MAGIC)
            while remaining:
                chunk = src.read(min(1024 * 1024, remaining))
                if not chunk:
                    raise ValueError('Truncated encrypted backup')
                dst.write(decryptor.update(chunk))
                remaining -= len(chunk)
            dst.write(decryptor.finalize())
    except Exception:
        destination.unlink(missing_ok=True)
        raise


def upload(backup_id):
    manifest = storage.verify_backup(backup_id)
    config, remote = configuration(), client()
    directory = storage.backup_directory(backup_id)
    object_key = f"{config['prefix']}/{backup_id}.zip.aes"
    with tempfile.TemporaryDirectory() as tmp:
        archive, encrypted = Path(tmp) / 'snapshot.zip', Path(tmp) / 'snapshot.zip.aes'
        with zipfile.ZipFile(archive, 'w', compression=zipfile.ZIP_STORED) as bundle:
            for name in (*storage.FILES[manifest['engine']], 'manifest.json'):
                bundle.write(directory / name, arcname=name)
        encrypt(archive, encrypted, encryption_key())
        digest = storage.checksum(encrypted)
        remote.delete_object(Bucket=config['bucket'], Key=object_key + '.verified.json')
        remote.upload_file(str(encrypted), config['bucket'], object_key,
                           ExtraArgs={'Metadata': {'sha256': digest, 'backup-id': backup_id}, 'ContentType': 'application/octet-stream'})
        # Read back the ciphertext; do not mistake metadata alone for a verified copy.
        body = remote.get_object(Bucket=config['bucket'], Key=object_key)['Body']
        actual = hashlib.sha256()
        try:
            for chunk in body.iter_chunks(chunk_size=1024 * 1024):
                actual.update(chunk)
        finally:
            body.close()
        if actual.hexdigest() != digest:
            raise ValueError('Off-site copy verification failed')
        receipt = {'id': backup_id, 'sha256': digest, 'size_bytes': encrypted.stat().st_size}
        remote.put_object(Bucket=config['bucket'], Key=object_key + '.verified.json',
                          Body=json.dumps(receipt).encode(), ContentType='application/json')
    from django.utils import timezone
    manifest['offsite'] = {'status': 'verified', 'uploaded_at': timezone.now().isoformat(), 'object_key': object_key,
                          'encrypted': True, 'sha256': digest}
    storage.manifest_write(directory, manifest)
    return manifest['offsite']


def fetch(backup_id):
    if not storage.ID_PATTERN.fullmatch(backup_id):
        raise ValueError('Invalid backup ID')
    config, remote = configuration(), client()
    destination = storage.root_path() / backup_id
    if destination.exists():
        raise ValueError('A local backup with this ID already exists')
    storage.root_path().mkdir(mode=0o700, parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=storage.root_path()) as tmp:
        tmp = Path(tmp)
        encrypted, archive = tmp / 'remote.aes', tmp / 'remote.zip'
        remote.download_file(config['bucket'], f"{config['prefix']}/{backup_id}.zip.aes", str(encrypted))
        decrypt(encrypted, archive, encryption_key())
        staged = tmp / backup_id
        staged.mkdir(mode=0o700)
        with zipfile.ZipFile(archive) as bundle:
            names = bundle.namelist()
            if len(names) != 3 or len(set(names)) != 3 or 'manifest.json' not in names:
                raise ValueError('Unexpected files in off-site backup')
            manifest = json.loads(bundle.read('manifest.json'))
            if manifest.get('id') != backup_id or manifest.get('engine') not in storage.FILES:
                raise ValueError('Invalid off-site manifest')
            if set(names) != {*storage.FILES[manifest['engine']], 'manifest.json'}:
                raise ValueError('Unexpected files in off-site backup')
            for name in names:
                with bundle.open(name) as src, (staged / name).open('wb') as dst:
                    shutil.copyfileobj(src, dst)
        for name in storage.FILES[manifest['engine']]:
            if (staged / name).stat().st_size != manifest['files'][name]['size_bytes'] or storage.checksum(staged / name) != manifest['files'][name]['sha256']:
                raise ValueError('Off-site archive checksum failed')
        from django.utils import timezone
        manifest['offsite'] = {'status': 'verified', 'uploaded_at': timezone.now().isoformat(),
            'object_key': f"{config['prefix']}/{backup_id}.zip.aes", 'encrypted': True, 'sha256': storage.checksum(encrypted)}
        storage.manifest_write(staged, manifest)
        staged.rename(destination)
    return storage.verify_backup(backup_id)


def prune(config, protected=()):
    """Only delete our exact backup object names, preserving a minimum recent set."""
    remote, location = client(), configuration()
    prefix = location['prefix'] + '/'
    listed = []
    receipts = set()
    for page in remote.get_paginator('list_objects_v2').paginate(Bucket=location['bucket'], Prefix=prefix):
        for obj in page.get('Contents', []):
            leaf = obj['Key'][len(prefix):]
            if re.fullmatch(r'[0-9a-f]{32}\.zip\.aes', leaf):
                listed.append(obj)
            elif re.fullmatch(r'[0-9a-f]{32}\.zip\.aes\.verified\.json', leaf):
                receipts.add(obj['Key'])
    # Failed/unverified uploads never count toward the protected recent copies.
    objects = [obj for obj in listed if obj['Key'] + '.verified.json' in receipts]
    objects.sort(key=lambda row: row['LastModified'], reverse=True)
    from datetime import datetime, timedelta, timezone
    cutoff = datetime.now(timezone.utc) - timedelta(days=config['retention_days'])
    removed = []
    for obj in objects[config['keep_count']:]:
        backup_id = obj['Key'][len(prefix):].split('.')[0]
        if backup_id not in protected and obj['LastModified'] < cutoff:
            remote.delete_object(Bucket=location['bucket'], Key=obj['Key'])
            remote.delete_object(Bucket=location['bucket'], Key=obj['Key'] + '.verified.json')
            removed.append(backup_id)
    return removed
