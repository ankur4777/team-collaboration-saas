"""Commercial access policy shared by REST, account status and live sockets.

Only active and trial subscriptions grant workspace modules. Unassigned, inactive,
expired, scheduled, suspended and cancelled subscriptions are blocked.
Date-only licenses are inclusive; timed licenses use each company's saved IANA time zone.
"""
from datetime import date, datetime, time, timedelta
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError
from django.utils import timezone
from .models import CompanyLicense

BLOCKED = {'unassigned', 'inactive', 'expired', 'scheduled', 'suspended', 'cancelled'}
MODULES = ('teams', 'chats', 'search', 'email', 'meetings', 'calendar', 'files', 'reports')


def _company_zone(row):
    if row and row.time_zone:
        try:
            return ZoneInfo(row.time_zone)
        except (ZoneInfoNotFoundError, ValueError):
            pass
    return timezone.get_default_timezone()


def effective_status(row, today=None, now=None):
    if row is None:
        return 'unassigned'
    now = now or timezone.now()
    zone = _company_zone(row)
    local_now = timezone.localtime(now, zone)
    today = local_now.date() if row.time_zone else (today or local_now.date())
    if row.status in ('active', 'trial'):
        if row.ends_on and row.ends_time:
            ends_at = datetime.combine(row.ends_on, row.ends_time).replace(tzinfo=zone)
            if local_now >= ends_at:
                return 'expired'
        elif row.ends_on and row.ends_on < today:
            return 'expired'
        if row.starts_on and row.starts_time:
            starts_at = datetime.combine(row.starts_on, row.starts_time).replace(tzinfo=zone)
            if local_now < starts_at:
                return 'scheduled'
        elif row.starts_on and row.starts_on > today:
            return 'scheduled'
    return row.status


def workspace_license(organization_id):
    return CompanyLicense.objects.filter(organization_id=organization_id).first() if organization_id else None


def access_allowed(organization_id):
    return effective_status(workspace_license(organization_id)) not in BLOCKED


def enabled_modules(row):
    if row is None or effective_status(row) in BLOCKED:
        return set()
    if not row.enforce_modules:
        return set(MODULES)
    return set(row.modules) & set(MODULES)


def module_allowed(organization_id, *modules):
    row = workspace_license(organization_id)
    return effective_status(row) not in BLOCKED and bool(enabled_modules(row).intersection(modules))


def require_module(organization_id, *modules):
    from rest_framework.exceptions import PermissionDenied
    if not module_allowed(organization_id, *modules):
        raise PermissionDenied('This module is not included in your company subscription.', code='module_disabled')


def route_modules(path):
    """All module-specific API namespaces; shared endpoints check the target separately."""
    path = path.removeprefix('/api/').strip('/')
    first = path.split('/')[0]
    if first in ('teams', 'channels', 'channel-notifications'):
        return ('teams',)
    if first == 'chats':
        return ('chats',)
    if first in ('chat-directory', 'departments', 'tasks'):
        return ('chats',)
    if first == 'search':
        return ('search',)
    if first == 'mail':
        return ('email',)
    if first == 'reports':
        return ('reports',)
    if first == 'files':
        return ('files',)
    if first == 'meetings':
        if '/call' in path:
            return ('meetings',)
        return ('meetings', 'calendar')
    return ()


def expiry_summary(row, now=None):
    """Return exact expiry for timed licenses, otherwise the end of the inclusive date."""
    now = now or timezone.now()
    zone = _company_zone(row)
    end = row.ends_on if row else None
    expires_at = None
    if end and row and row.ends_time:
        expires_at = datetime.combine(end, row.ends_time).replace(tzinfo=zone)
    elif end and end < date.max:
        expires_at = datetime.combine(end + timedelta(days=1), time.min).replace(tzinfo=zone)
    return {
        'server_now': now.isoformat(),
        'expires_at': expires_at.isoformat() if expires_at else None,
        'subscription_timezone': str(zone),
        'remaining_seconds': max(0, int((expires_at-now).total_seconds())) if expires_at else None,
    }

def access_summary(row):
    now = timezone.now()
    status = effective_status(row, now=now)
    return {**expiry_summary(row, now), 'status': status, 'allowed': status not in BLOCKED,
            'plan': row.plan if row else '',
            'modules': sorted(enabled_modules(row)),
            'enforce_modules': bool(row and row.enforce_modules),
            'starts_on': row.starts_on.isoformat() if row and row.starts_on else None,
            'ends_on': row.ends_on.isoformat() if row and row.ends_on else None,
            'starts_time': row.starts_time.isoformat() if row and row.starts_time else None,
            'ends_time': row.ends_time.isoformat() if row and row.ends_time else None,
            'time_zone': row.time_zone if row else '',
            'billing_cycle': row.billing_cycle if row else 'monthly'}

