"""Conservative tenant recovery: recover tasks and text in unchanged existing chats.
No account, membership, ACL, billing, file, or platform mutation is performed.
A recovery test exercises the same database writes in a rolled-back transaction.
The host agent stops application writers during both test and restore.
"""
import json
import zipfile
from datetime import datetime, timedelta
from django.core import serializers
from django.db import transaction
from django.utils import timezone
from . import company_backups as archives, models as m


def recent(meta):
    test = meta.get('recovery_test') or {}
    try:
        return (test.get('status') == 'passed' and test.get('eligible', 0) > 0
                and timezone.now() - timedelta(days=7) <= datetime.fromisoformat(test['tested_at']) <= timezone.now()
                and test.get('sha256') == meta['sha256'])
    except (KeyError, ValueError, TypeError):
        return False


def rows(bundle, model):
    data = json.loads(bundle.read('data/' + model._meta.label_lower + '.json'))
    if not isinstance(data, list) or any(r.get('model') != model._meta.label_lower for r in data):
        raise ValueError('Invalid company recovery data')
    if len({str(r['pk']) for r in data}) != len(data):
        raise ValueError('Duplicate company recovery record')
    return data


def objects(data, model):
    required = {f.name for f in model._meta.fields if not f.primary_key}
    if any(set(row['fields']) != required for row in data):
        raise ValueError('Company archive uses a different schema; create a new backup')
    return [item.object for item in serializers.deserialize('json', json.dumps(data))]


def same_participants(conversation, old):
    current = set((str(user), joined.isoformat(), bool(deleted), bool(archived))
                  for user, joined, deleted, archived in m.ChatParticipant.objects.filter(conversation=conversation)
                  .values_list('user_id', 'joined_at', 'deleted_at', 'archived_at'))
    from django.utils.dateparse import parse_datetime
    archived = set((str(row['fields']['user']), parse_datetime(row['fields']['joined_at']).isoformat(),
                    bool(row['fields']['deleted_at']), bool(row['fields']['archived_at'])) for row in old)
    # Django JSON serialization truncates microseconds to milliseconds.
    def normalized(items):
        return {(user, datetime.fromisoformat(stamp).isoformat(timespec='milliseconds'), deleted, hidden)
                for user, stamp, deleted, hidden in items}
    return bool(current) and normalized(current) == normalized(archived)


def apply(meta, *, dry_run):
    company = m.Organization.objects.filter(pk=meta['company_id'], deleted_at__isnull=True).first()
    if not company:
        raise ValueError('The original company must still exist')
    archive = archives.directory(meta['id']) / 'company.zip'
    with zipfile.ZipFile(archive) as bundle:
        if bundle.testzip() is not None or len(set(bundle.namelist())) != len(bundle.namelist()):
            raise ValueError('Company archive integrity check failed')
        embedded = json.loads(bundle.read('metadata.json'))
        if embedded.get('company_id') != str(company.pk) or embedded.get('id') != meta['id']:
            raise ValueError('Company archive identity mismatch')
        tasks = objects(rows(bundle, m.EmployeeTask), m.EmployeeTask)
        messages = objects(rows(bundle, m.ChatMessage), m.ChatMessage)
        conversations = {str(r['pk']): r['fields'] for r in rows(bundle, m.ChatConversation)}
        participants = {}
        for row in rows(bundle, m.ChatParticipant):
            participants.setdefault(str(row['fields']['conversation']), []).append(row)
        attachment_ids = {str(r['fields']['chat_message']) for r in rows(bundle, m.PrivateAttachment)
                          if r['fields'].get('chat_message')}
    counts = {'eligible': 0, 'tasks': 0, 'messages': 0, 'skipped': 0}
    with transaction.atomic():
        # Prevent a company identifier from changing during a recovery.
        m.Organization.objects.select_for_update().get(pk=company.pk)
        users = set(m.OrganizationMember.objects.filter(organization=company, user__is_active=True).values_list('user_id', flat=True))
        for task in tasks:
            if task.organization_id != company.pk:
                raise ValueError('Task belongs to another company')
            existing = m.EmployeeTask.objects.filter(pk=task.pk).first()
            if existing and existing.organization_id != company.pk:
                raise ValueError('Task ID is owned by another company')
            # Do not reassign existing tasks or restore access to a former employee.
            if task.assignee_id not in users or task.assigned_by_id not in users or (existing and existing.assignee_id != task.assignee_id):
                counts['skipped'] += 1
                continue
            task.save_base(raw=True, force_insert=existing is None, force_update=existing is not None)
            counts['tasks'] += 1
        valid_chats = {}
        pending = []
        for msg in messages:
            key = str(msg.conversation_id)
            old = conversations.get(key)
            if not old or str(old['organization']) != str(company.pk):
                raise ValueError('Message belongs to another company')
            existing = m.ChatMessage.objects.filter(pk=msg.pk).first()
            if existing and existing.conversation_id != msg.conversation_id:
                raise ValueError('Message ID belongs to another conversation')
            if key not in valid_chats:
                chat = m.ChatConversation.objects.filter(pk=msg.conversation_id, organization=company).first()
                valid_chats[key] = bool(chat and chat.kind == old['kind']
                    and str(chat.department_id or '') == str(old['department'] or '')
                    and same_participants(chat, participants.get(key, []))
                    and all(p.user_id in users for p in chat.participants.all()))
            if (not valid_chats[key] or msg.sender_id not in users or
                (existing and existing.sender_id != msg.sender_id) or str(msg.pk) in attachment_ids
                or m.PrivateAttachment.objects.filter(chat_message_id=msg.pk).exists()):
                counts['skipped'] += 1
                continue
            reply = msg.reply_to_id
            msg.reply_to_id = None
            msg.save_base(raw=True, force_insert=existing is None, force_update=existing is not None)
            pending.append((msg, reply))
            counts['messages'] += 1
        for msg, reply in pending:
            if reply and m.ChatMessage.objects.filter(pk=reply, conversation_id=msg.conversation_id).exists():
                m.ChatMessage.objects.filter(pk=msg.pk).update(reply_to_id=reply)
        counts['eligible'] = counts['tasks'] + counts['messages']
        if dry_run:
            transaction.set_rollback(True)
    return counts


def drill(backup_id):
    meta = archives.verify(backup_id)
    # Invalidate any earlier pass before testing; a failed test cannot authorize restore.
    meta['recovery_test'] = {'status': 'failed', 'tested_at': timezone.now().isoformat()}
    archives.storage.manifest_write(archives.directory(backup_id), meta)
    counts = apply(meta, dry_run=True)
    result = {'status': 'passed', 'tested_at': timezone.now().isoformat(), 'sha256': meta['sha256'], **counts}
    meta['recovery_test'] = result
    archives.storage.manifest_write(archives.directory(backup_id), meta)
    return result


def restore(backup_id):
    meta = archives.verify(backup_id)
    if not recent(meta):
        raise ValueError('Run a successful recovery test with eligible records in the last seven days')
    # Check current eligibility again before taking a fresh safety archive.
    check = apply(meta, dry_run=True)
    if not check['eligible']:
        raise ValueError('No eligible records remain; nothing was changed')
    safety = archives.create(meta['company_id'], backup_type='safety', restore_source_id=backup_id)
    result = apply(meta, dry_run=False)
    return {'backup_id': backup_id, 'safety_backup_id': safety['id'], **result}
