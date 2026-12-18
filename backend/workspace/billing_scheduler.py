"""Opt-in scheduled invoicing and email reminders. Invoked by the existing host agent."""
import calendar
import logging
import uuid
import time
from datetime import timedelta, date
from django.conf import settings
from django.core.mail import EmailMessage, get_connection
from django.db import transaction
from django.utils import timezone
from .models import BillingSchedule, BillingReminder, BillingInvoice, Organization
from .platform_admin import audit
from .billing_time import local_instant, schedule_zone

log=logging.getLogger(__name__)


def advance(day,cycle,anchor):
    month=day.month+(12 if cycle=='yearly' else 1)
    year=day.year+(month-1)//12
    month=(month-1)%12+1
    return date(year,month,min(anchor,calendar.monthrange(year,month)[1]))


@transaction.atomic
def issue_due(company_id,today=None,now=None):
    now=now or timezone.now()
    org=Organization.objects.select_for_update().get(pk=company_id)
    schedule=BillingSchedule.objects.select_for_update().select_related('source_invoice','actor').get(organization=org)
    zone=schedule_zone(schedule)
    # Explicit today remains supported by the existing date-based tests/caller.
    local_today=today or timezone.localdate(now,zone)
    if org.deleted_at or not schedule.enabled or not schedule.next_on or schedule.next_on>local_today:
        return False
    if today is None and local_instant(schedule.next_on,schedule.next_time,zone)>now:
        return False
    today=local_today
    source=schedule.source_invoice
    if not source or source.status=='void' or not schedule.actor.is_active or not schedule.actor.is_superuser or not schedule.actor.is_staff:
        schedule.enabled=False
        schedule.save(update_fields=['enabled','updated_at'])
        audit(org,schedule.actor,'billing_schedule_paused',{'reason':'Template or administrator unavailable'})
        return False
    scheduled_on=schedule.next_on
    key=uuid.uuid5(uuid.NAMESPACE_URL,f'teamworkspace:billing:{org.pk}:{schedule.pk}:{scheduled_on.isoformat()}')
    invoice,created=BillingInvoice.objects.get_or_create(organization=org,request_id=key,defaults={
        'actor':schedule.actor,'company_name':org.name,'issuer_name':source.issuer_name,
        'description':source.description,'currency':source.currency,'amount':source.amount,'line_items':source.line_items,
        'billing_details':source.billing_details,'contact_email':source.contact_email,'contact_phone':source.contact_phone,
        'issued_on':today,'due_on':today+timedelta(days=schedule.due_days)})
    next_on=advance(scheduled_on,schedule.cycle,schedule.anchor_day)
    skipped=0
    while next_on<today or (next_on==today and (now>=local_instant(next_on,schedule.next_time,zone))):
        next_on=advance(next_on,schedule.cycle,schedule.anchor_day)
        skipped+=1
    schedule.next_on=next_on
    schedule.last_invoice=invoice
    schedule.save(update_fields=['next_on','last_invoice','updated_at'])
    if created:
        audit(org,schedule.actor,'recurring_invoice_issued',{'invoice':invoice.number,'scheduled_on':scheduled_on.isoformat(),
              'scheduled_time':schedule.next_time.isoformat(),'time_zone':str(zone),'skipped_cycles':skipped,'amount':str(invoice.amount),'currency':invoice.currency})
    return created


def send_reminder(company_id,invoice_id,stage,today):
    # Claim before external delivery. An uncertain send is never automatically replayed.
    with transaction.atomic():
        org=Organization.objects.select_for_update().get(pk=company_id)
        schedule=BillingSchedule.objects.select_for_update().get(organization=org)
        row=BillingInvoice.objects.select_for_update().get(pk=invoice_id,organization=org)
        if org.deleted_at or not schedule.reminders_enabled or not row.contact_email or row.status!='unpaid' or row.balance_due<=0 or not row.due_on:
            return False
        if stage=='due' and not today<=row.due_on<=today+timedelta(days=schedule.reminder_days):
            return False
        if stage=='overdue' and row.due_on>=today:
            return False
        reminder,created=BillingReminder.objects.get_or_create(invoice=row,stage=stage,defaults={'status':'sending'})
        if not created:
            return False
        subject=f'{"Overdue invoice" if stage=="overdue" else "Invoice payment reminder"} {row.number}'
        message=EmailMessage(subject,
            f'Hello {row.company_name},\n\nInvoice {row.number} has an outstanding balance of {row.currency} {row.balance_due:,.2f}.\n'
            f'Due date: {row.due_on:%d %b %Y}.\nPlease contact {row.issuer_name} for payment instructions.\n\nRegards,\n{row.issuer_name}',
            settings.DEFAULT_FROM_EMAIL,[row.contact_email],connection=get_connection(timeout=10))
    try:
        sent=bool(message.send(fail_silently=False))
    except Exception:
        log.exception('Billing reminder delivery failed for %s',row.pk)
        sent=False
    reminder.status='sent' if sent else 'failed'
    reminder.sent_at=timezone.now() if sent else None
    reminder.save(update_fields=['status','sent_at'])
    audit(org,schedule.actor,'billing_reminder_'+reminder.status,{'invoice':row.number,'stage':stage})
    return sent


def run_tick(today=None,now=None):
    now=now or timezone.now()
    explicit_today=today
    # Include dates one day ahead of UTC for zones east of the date boundary.
    candidate_day=(today or timezone.localdate(now))+timedelta(days=1)
    issued=sent=0
    deadline=time.monotonic()+35
    for company_id in BillingSchedule.objects.filter(enabled=True,next_on__lte=candidate_day,organization__deleted_at__isnull=True).values_list('organization_id',flat=True).iterator():
        if time.monotonic()>=deadline: return {'issued':issued,'sent':sent}
        try: issued+=int(issue_due(company_id,explicit_today,now))
        except Exception: log.exception('Recurring invoice failed for %s',company_id)
    for schedule in BillingSchedule.objects.filter(reminders_enabled=True,organization__deleted_at__isnull=True).iterator():
        today=explicit_today or timezone.localdate(now,schedule_zone(schedule))
        rows=BillingInvoice.objects.filter(organization_id=schedule.organization_id,status='unpaid',due_on__isnull=False).exclude(contact_email='')
        for stage,candidates in [('due',rows.filter(due_on__range=(today,today+timedelta(days=schedule.reminder_days)))),
                                 ('overdue',rows.filter(due_on__lt=today))]:
            for pk in candidates.exclude(reminders__stage=stage).order_by('due_on','pk').values_list('pk',flat=True)[:100]:
                if time.monotonic()>=deadline: return {'issued':issued,'sent':sent}
                try: sent+=int(send_reminder(schedule.organization_id,pk,stage,today))
                except Exception: log.exception('Billing reminder processing failed for %s',pk)
    return {'issued':issued,'sent':sent}
