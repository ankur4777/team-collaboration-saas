"""Local calendar policy; persisted IANA zones, UTC instants for comparisons."""
from datetime import datetime, timezone as utc
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError
from django.utils import timezone


def valid_zone(name):
    if name:
        try:
            return ZoneInfo(name)
        except (ZoneInfoNotFoundError, ValueError):
            pass
    return timezone.get_default_timezone()


def local_instant(day, clock, zone):
    # First occurrence on fall-back; spring-forward gaps shift forward by the gap.
    wall=datetime.combine(day,clock).replace(tzinfo=zone,fold=0)
    return wall.astimezone(utc.utc)


def schedule_zone(schedule):
    # Preserve the server-zone behavior of pre-migration schedules until explicitly saved.
    return valid_zone(schedule.time_zone)


def organization_billing_zone(org):
    schedule=getattr(org,'billing_schedule',None)
    if schedule:
        return schedule_zone(schedule)
    return valid_zone(getattr(getattr(org,'license',None),'time_zone',''))


def billing_today(org,now=None):
    return timezone.localdate(now or timezone.now(),organization_billing_zone(org))
