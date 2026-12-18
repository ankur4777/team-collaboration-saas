"""Small, private, file-backed queue shared by the API and the host backup agent."""
import calendar
import fcntl
import json
import os
import tempfile
import uuid
from contextlib import contextmanager
from datetime import datetime, timedelta, timezone
from pathlib import Path
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError
from django.conf import settings

DEFAULT_POLICY = {'enabled': False, 'frequency': 'daily', 'time': '02:00',
                  'timezone': 'Asia/Kolkata', 'weekday': 6, 'monthday': 1, 'retention_days': 14, 'keep_count': 3}
KINDS = ('create', 'verify', 'drill', 'restore', 'upload', 'fetch', 'delete', 'delete_many', 'company_create', 'company_verify', 'company_delete', 'company_drill', 'company_restore', 'company_delete_many')


def root_path():
    return Path(os.environ.get('BACKUP_CONTROL_ROOT', Path(settings.BASE_DIR) / 'platform_backup_control'))


def now():
    return datetime.now(timezone.utc)


def read_json(path, default=None):
    if not path.exists():
        return default
    if path.is_symlink() or path.stat().st_size > 1048576:
        raise ValueError('Invalid backup control record')
    with path.open(encoding='utf-8') as source:
        return json.load(source)


def write_json(path, data):
    path.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile(mode='w', encoding='utf-8', dir=path.parent, delete=False) as f:
        temp = Path(f.name)
        json.dump(data, f)
        f.flush()
        os.fsync(f.fileno())
    try:
        os.chmod(temp, 0o600)
        os.replace(temp, path)
        directory_fd = os.open(path.parent, os.O_RDONLY | os.O_DIRECTORY)
        try:
            os.fsync(directory_fd)
        finally:
            os.close(directory_fd)
    finally:
        temp.unlink(missing_ok=True)


@contextmanager
def locked():
    root = root_path()
    root.mkdir(mode=0o700, parents=True, exist_ok=True)
    with (root / '.lock').open('a') as handle:
        fcntl.flock(handle, fcntl.LOCK_EX)
        try:
            yield root
        finally:
            fcntl.flock(handle, fcntl.LOCK_UN)


def validate_policy(data):
    data = {'monthday': 1, **data}  # Accept older clients and saved daily/weekly policies.
    if set(data) != set(DEFAULT_POLICY):
        raise ValueError('Provide all schedule and retention fields')
    if not isinstance(data['enabled'], bool) or data['frequency'] not in ('daily', 'weekly', 'monthly'):
        raise ValueError('Invalid backup schedule')
    try:
        datetime.strptime(data['time'], '%H:%M')
        if len(data['time']) != 5:
            raise ValueError()
        ZoneInfo(data['timezone'])
    except (ValueError, TypeError, ZoneInfoNotFoundError):
        raise ValueError('Use a valid time and timezone') from None
    for field, minimum, maximum in [('weekday', 0, 6), ('monthday', 1, 31), ('retention_days', 1, 365), ('keep_count', 2, 100)]:
        if type(data[field]) is not int or not minimum <= data[field] <= maximum:
            raise ValueError(f'Invalid {field}')
    return dict(data)


def policy():
    return {**DEFAULT_POLICY, **read_json(root_path() / 'policy.json', {})}


def save_policy(data):
    clean = validate_policy(data)
    with locked() as root:
        write_json(root / 'policy.json', clean)
    return clean


def next_run(config, after=None):
    if not config['enabled']:
        return None
    current = (after or now()).astimezone(ZoneInfo(config['timezone']))
    hour, minute = map(int, config['time'].split(':'))
    if config['frequency'] == 'monthly':
        # Clamp to the final day in shorter months, without changing the chosen day.
        for offset in range(2):
            year, month_index = divmod(current.year * 12 + current.month - 1 + offset, 12)
            month = month_index + 1
            day = min(config.get('monthday', 1), calendar.monthrange(year, month)[1])
            candidate = current.replace(year=year, month=month, day=day, hour=hour, minute=minute,
                                        second=0, microsecond=0)
            if candidate > current:
                return candidate.astimezone(timezone.utc)
        raise ValueError('Could not calculate next monthly backup time')
    for day in range(9):
        candidate = (current + timedelta(days=day)).replace(hour=hour, minute=minute, second=0, microsecond=0)
        if candidate <= current:
            continue
        if config['frequency'] == 'daily' or candidate.weekday() == config['weekday']:
            # UTC conversion shifts a nonexistent local time forward across a DST gap.
            return candidate.astimezone(timezone.utc)
    raise ValueError('Could not calculate next backup time')


def jobs():
    directory = root_path() / 'jobs'
    if not directory.exists():
        return []
    return sorted((read_json(p) for p in directory.glob('*.json') if not p.is_symlink()),
                  key=lambda r: r['created_at'], reverse=True)


def job_path(job_id):
    if len(job_id) != 32 or any(c not in '0123456789abcdef' for c in job_id):
        raise ValueError('Invalid job ID')
    return root_path() / 'jobs' / (job_id + '.json')


def heartbeat():
    value = read_json(root_path() / 'worker.json', {})
    stamp = value.get('heartbeat')
    value['online'] = bool(stamp and (now() - datetime.fromisoformat(stamp)).total_seconds() < 120)
    return value


def enqueue(kind, backup_id=None, actor='server', require_worker=True, *, backup_ids=None):
    if kind not in KINDS:
        raise ValueError('Invalid backup operation')
    if kind == 'delete_many':
        if backup_id is not None:
            raise ValueError('Use backup_ids for bulk deletion')
        from .backup_storage import deletable_backups
        deletable_backups(backup_ids)
    elif kind == 'company_delete_many':
        if backup_id is not None:
            raise ValueError('Use backup_ids for bulk deletion')
        from .company_backups import deletable_many
        deletable_many(backup_ids)
    elif backup_ids is not None:
        raise ValueError('Unexpected backup IDs')
    if kind not in ('create', 'delete_many', 'company_delete_many') and (not backup_id or len(backup_id) != 32 or any(c not in '0123456789abcdef' for c in backup_id)):
        raise ValueError('Invalid backup ID')
    with locked() as root:
        if require_worker and not heartbeat()['online']:
            raise ValueError('The backup agent is offline. Start the server agent before requesting an operation.')
        if any(row['status'] in ('queued', 'running') for row in jobs()):
            raise ValueError('Another backup operation is queued or running')
        row = {'id': uuid.uuid4().hex, 'kind': kind, 'backup_id': backup_id, 'actor': str(actor),
               'status': 'queued', 'created_at': now().isoformat(), 'started_at': None,
               'finished_at': None, 'message': '', 'result': None}
        if kind in ('delete_many', 'company_delete_many'):
            row['backup_ids'] = list(backup_ids)
        write_json(job_path(row['id']), row)
        # Bounded queue history; never delete active operations.
        for old in jobs()[99:]:
            if old['status'] not in ('queued', 'running'):
                job_path(old['id']).unlink(missing_ok=True)
        return row


def update_job(job_id, **fields):
    with locked():
        path = job_path(job_id)
        row = read_json(path)
        if row is None:
            raise ValueError('Backup operation not found')
        row.update(fields)
        write_json(path, row)
        return row


def claim():
    """Claim one operation. A running operation is never silently retried."""
    with locked() as root:
        running = any(row['status'] == 'running' for row in jobs())
        write_json(root / 'worker.json', {'heartbeat': now().isoformat(), 'blocked': running})
        if running:
            return None
        queued = [row for row in jobs() if row['status'] == 'queued']
        if not queued:
            config = policy()
            scheduler = read_json(root / 'scheduler.json', {})
            due = scheduler.get('next_run')
            if not config['enabled']:
                write_json(root / 'scheduler.json', {'policy': config, 'next_run': None})
                return claim_company_schedule(root)
            if {'monthday': 1, **(scheduler.get('policy') or {})} != config or not due:
                write_json(root / 'scheduler.json', {'policy': config, 'next_run': next_run(config).isoformat()})
                return claim_company_schedule(root)
            if datetime.fromisoformat(due) > now():
                return claim_company_schedule(root)
            # Persist the next run before starting; a failed backup is not retried in a tight loop.
            write_json(root / 'scheduler.json', {'policy': config, 'next_run': next_run(config).isoformat()})
            row = {'id': uuid.uuid4().hex, 'kind': 'create', 'backup_id': None, 'actor': 'schedule',
                   'status': 'queued', 'created_at': now().isoformat(), 'started_at': None,
                   'finished_at': None, 'message': '', 'result': None}
        else:
            row = queued[-1]
        row.update(status='running', started_at=now().isoformat())
        write_json(job_path(row['id']), row)
        return row


def status():
    config = policy()
    scheduler = read_json(root_path() / 'scheduler.json', {})
    due = scheduler.get('next_run') if {'monthday': 1, **(scheduler.get('policy') or {})} == config else None
    return {'policy': config, 'worker': heartbeat(), 'next_run': due or (next_run(config).isoformat() if config['enabled'] else None),
            'jobs': jobs()[:20]}


def ping():
    with locked() as root:
        value = read_json(root / 'worker.json', {})
        value['heartbeat'] = now().isoformat()
        write_json(root / 'worker.json', value)
    return value

def company_schedules():
    return read_json(root_path() / 'company_schedules.json', {})


def save_company_schedule(company_id, config):
    with locked() as root:
        schedules = company_schedules()
        previous = schedules.get(company_id, {})
        # Older clients/schedules did not opt into automatic company cleanup.
        retention_fields = {'retention_days', 'keep_count'}
        if retention_fields.intersection(config) and not retention_fields.issubset(config):
            raise ValueError('Provide both retention days and minimum backup count')
        clean = validate_policy({**DEFAULT_POLICY, **previous.get('policy', {}), **config})
        schedules[company_id] = {
            'policy': clean,
            'next_run': next_run(clean).isoformat() if clean['enabled'] else None,
            'retention_configured': retention_fields.issubset(config) or previous.get('retention_configured', False),
        }
        write_json(root / 'company_schedules.json', schedules)
    return schedules


def claim_company_schedule(root):
    """Called only with the queue lock held and no other active operation."""
    from .models import Organization
    schedules = company_schedules()
    due = sorted((value['next_run'], key) for key, value in schedules.items()
                 if value.get('policy', {}).get('enabled') and value.get('next_run') and datetime.fromisoformat(value['next_run']) <= now())
    for _, key in due:
        if not Organization.objects.filter(pk=key, deleted_at__isnull=True).exists():
            schedules.pop(key)
            write_json(root / 'company_schedules.json', schedules)
            continue
        schedules[key]['next_run'] = next_run(schedules[key]['policy']).isoformat()
        write_json(root / 'company_schedules.json', schedules)
        stamp = now().isoformat()
        row = {'id': uuid.uuid4().hex, 'kind': 'company_create', 'backup_id': uuid.UUID(key).hex,
               'actor': 'schedule', 'status': 'running', 'created_at': stamp, 'started_at': stamp,
               'finished_at': None, 'message': '', 'result': None}
        write_json(job_path(row['id']), row)
        return row
    return None
