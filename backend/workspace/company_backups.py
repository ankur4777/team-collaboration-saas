"""Company-scoped data archives; deliberately not a platform restore format."""
import json
import shutil
import uuid
import zipfile
from datetime import datetime, timedelta
from pathlib import Path, PurePosixPath
from django.conf import settings
from django.core import serializers
from django.core.serializers.json import DjangoJSONEncoder
from django.utils import timezone
from . import models as m, backup_storage as storage
from mailbox_app import models as mail


def root_path():
    root = storage.root_path() / 'company_exports'
    if root.is_symlink():
        raise ValueError('Invalid company archive storage')
    return root


def directory(backup_id):
    if not isinstance(backup_id, str) or not storage.ID_PATTERN.fullmatch(backup_id):
        raise ValueError('Invalid company backup ID')
    path = root_path() / backup_id
    if path.is_symlink() or not path.is_dir():
        raise ValueError('Company backup not found')
    return path


def manifest(backup_id):
    path = directory(backup_id) / 'manifest.json'
    if path.is_symlink() or not path.is_file() or path.stat().st_size > 65536:
        raise ValueError('Invalid company backup manifest')
    result = json.loads(path.read_text(encoding='utf-8'))
    if result.get('id') != backup_id or result.get('scope') != 'company' or result.get('status') != 'complete':
        raise ValueError('Invalid company backup manifest')
    return result


def records():
    root = root_path()
    if not root.is_dir():
        return []
    rows = []
    for path in root.iterdir():
        if storage.ID_PATTERN.fullmatch(path.name):
            try:
                rows.append(manifest(path.name))
            except (OSError, ValueError, KeyError, TypeError):
                continue
    return sorted(rows, key=lambda item: item['created_at'], reverse=True)


def scoped_models(company):
    # Explicit allowlist: new models must be reviewed for tenant ownership.
    direct = (m.OrganizationMember, m.OrganizationTheme, m.CompanyLicense,
              m.SubscriptionRenewal, m.BillingInvoice, m.BillingSchedule, m.SubscriptionChangeRequest, m.SupportTicket,
              m.PlatformAnnouncement, m.PlatformAuditEntry, m.Invitation,
              m.Department, m.Team, m.ChatConversation, m.DeletedGroupHistory,
              m.MentionNotification, m.PrivateAttachment, m.NotificationPreference,
              m.Meeting, m.WorkspaceFile, m.EmployeeTask)
    yield m.Organization, m.Organization.objects.filter(pk=company.pk)
    for model in direct:
        yield model, model.objects.filter(organization=company)
    nested = (
        (m.BillingPayment, 'invoice__organization'),
        (m.BillingEntry, 'invoice__organization'),
        (m.BillingPaymentProof, 'entry__invoice__organization'),
        (m.BillingReminder, 'invoice__organization'),
        (m.SupportReply, 'ticket__organization'),
        (m.TeamMember, 'team__organization'),
        (m.Channel, 'team__organization'),
        (m.PrivateChannelMember, 'channel__team__organization'),
        (m.Message, 'channel__team__organization'),
        (m.ChannelReadCursor, 'channel__team__organization'),
        (m.ChatParticipant, 'conversation__organization'),
        (m.ChatMessage, 'conversation__organization'),
        (m.ChatReaction, 'message__conversation__organization'),
        (m.MeetingAttendee, 'meeting__organization'),
        (m.MeetingActionItem, 'meeting__organization'),
    )
    for model, key in nested:
        yield model, model.objects.filter(**{key: company})
    yield mail.MailAccount, mail.MailAccount.objects.filter(organization=company, provider='local')
    yield mail.LocalMessage, mail.LocalMessage.objects.filter(account__organization=company, account__provider='local')
    yield mail.LocalAttachment, mail.LocalAttachment.objects.filter(message__account__organization=company, message__account__provider='local')


def add_uploads(bundle, company):
    media = Path(settings.MEDIA_ROOT).resolve()
    prefix = PurePosixPath('organizations') / str(company.pk)
    seen = set()
    for model in (m.PrivateAttachment, m.WorkspaceFile):
        for field in model.objects.filter(organization=company).values_list('file', flat=True).iterator():
            relative = PurePosixPath(field)
            if relative.is_absolute() or '..' in relative.parts or not relative.is_relative_to(prefix):
                raise ValueError('A company file has an invalid storage path')
            if str(relative) in seen:
                continue
            path = media.joinpath(*relative.parts)
            if path.resolve() != path or not path.is_file():
                raise ValueError('A company file is missing or unsafe')
            bundle.write(path, 'files/' + str(relative))
            seen.add(str(relative))
    return len(seen)


def create(company_id, *, backup_type='manual', restore_source_id=None):
    company = m.Organization.objects.get(pk=company_id, deleted_at__isnull=True)
    root = root_path()
    root.mkdir(mode=0o700, parents=True, exist_ok=True)
    backup_id = uuid.uuid4().hex
    path = root / backup_id
    path.mkdir(mode=0o700)
    meta = {'id': backup_id, 'scope': 'company', 'company_id': str(company.pk),
            'company_name': company.name, 'created_at': timezone.now().isoformat(),
            'status': 'complete', 'format_version': 1, 'restorable': False,
            'backup_type': backup_type, 'restore_source_id': restore_source_id}
    archive = path / 'company.zip'
    try:
        with zipfile.ZipFile(archive, 'w', compression=zipfile.ZIP_DEFLATED, allowZip64=True) as bundle:
            counts = {}
            for model, qs in scoped_models(company):
                # Never export credential hashes, OAuth tokens or global authentication records.
                excluded = {'token_hash', 'encrypted_tokens'}
                if model is m.PlatformAuditEntry:
                    excluded.add('changes')
                fields = [f.name for f in model._meta.fields + model._meta.many_to_many
                          if not f.primary_key and f.name not in excluded]
                key = model._meta.label_lower
                counts[key] = qs.count()
                bundle.writestr('data/' + key + '.json', serializers.serialize('json', qs.iterator(chunk_size=200), fields=fields))
            members = m.User.objects.filter(organization_memberships__organization=company).distinct()
            profiles = list(members.values('id', 'email', 'full_name'))
            bundle.writestr('data/member_profiles.json', json.dumps(profiles, cls=DjangoJSONEncoder))
            meta['record_counts'] = counts
            meta['member_profiles'] = len(profiles)
            meta['files_count'] = add_uploads(bundle, company)
            bundle.writestr('metadata.json', json.dumps(meta, cls=DjangoJSONEncoder, indent=2))
        meta['size_bytes'] = archive.stat().st_size
        meta['sha256'] = storage.checksum(archive)
        meta['verified_at'] = timezone.now().isoformat()
        storage.manifest_write(path, meta)
        return meta
    except Exception:
        shutil.rmtree(path)
        raise


def verify(backup_id, *, record=True):
    meta = manifest(backup_id)
    archive = directory(backup_id) / 'company.zip'
    if archive.is_symlink() or not archive.is_file() or archive.stat().st_size != meta['size_bytes'] or storage.checksum(archive) != meta['sha256']:
        if record:
            meta['verified_at'] = None
            storage.manifest_write(directory(backup_id), meta)
        raise ValueError('Company backup integrity check failed')
    if record:
        meta['verified_at'] = timezone.now().isoformat()
        storage.manifest_write(directory(backup_id), meta)
    return meta


def delete(backup_id):
    manifest(backup_id)
    shutil.rmtree(directory(backup_id))

def deletable_many(ids):
    if not isinstance(ids, list) or not 1 <= len(ids) <= 100 or len(set(ids)) != len(ids):
        raise ValueError('Select between 1 and 100 unique company backups')
    for identifier in ids:
        manifest(identifier)


def delete_many(ids):
    deletable_many(ids)
    removed, failed = [], []
    for identifier in ids:
        try:
            delete(identifier)
            removed.append(identifier)
        except (ValueError, OSError):
            failed.append(identifier)
    return {'deleted_ids': removed, 'failed_ids': failed,
            'message': f'Deleted {len(removed)} company backups; {len(failed)} failed'}


def prune(company_id, config, protected=()):
    """Remove expired verified archives only for this company, after a new verified copy.
    Never remove the latest minimum count, safety archives, or active backups.
    """
    from .backup_control import validate_policy
    config = validate_policy(config)
    cutoff = timezone.now() - timedelta(days=config['retention_days'])
    company_id = str(uuid.UUID(str(company_id)))
    rows = [row for row in records() if row['company_id'] == company_id]
    # Preserve the latest completed copies AND enough currently verifiable copies.
    preserved = {row['id'] for row in rows[:config['keep_count']]} | set(protected)
    valid = 0
    for row in rows:
        if valid >= config['keep_count']:
            break
        if not row.get('verified_at'):
            continue
        try:
            verify(row['id'], record=False)
        except (ValueError, OSError, KeyError, TypeError):
            continue
        preserved.add(row['id'])
        valid += 1
    if valid < config['keep_count']:
        return {'removed_ids': [], 'failed_ids': []}
    removed, failed = [], []
    for row in rows:
        if (row['id'] in preserved or row.get('backup_type') == 'safety'
                or not row.get('verified_at') or datetime.fromisoformat(row['created_at']) >= cutoff):
            continue
        try:
            delete(row['id'])
            removed.append(row['id'])
        except (ValueError, OSError):
            failed.append(row['id'])
    return {'removed_ids': removed, 'failed_ids': failed}
