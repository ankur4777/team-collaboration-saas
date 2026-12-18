"""Aggregate provider reports. No message bodies, filenames or mailbox contents."""
from datetime import timedelta
from decimal import Decimal
from django.db.models import Sum, Count, Q
from django.db.models.functions import TruncMonth, TruncDate
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import serializers
from rest_framework.response import Response
from .platform_admin import PlatformView, companies, company_data
from .platform_billing import CURRENCIES
from .models import (Organization, OrganizationMember, Department, Team, Channel, Message, ChatConversation,
                     ChatMessage, Meeting, EmployeeTask, WorkspaceFile, PrivateAttachment, BillingInvoice, SupportTicket,
                     PlatformAuditEntry, BillingEntry)


class PlatformOverviewView(PlatformView):
    """Operational summary using aggregate tenant metadata only."""
    def get(self, request):
        now = timezone.now()
        today = timezone.localdate(now)
        horizon = today + timedelta(days=30)
        rows = Organization.objects.filter(deleted_at__isnull=True)
        current = Q(license__status__in=['active', 'trial'])
        expired = current & Q(license__ends_on__lt=today)
        scheduled = current & Q(license__starts_on__gt=today) & (
            Q(license__ends_on__isnull=True) | Q(license__ends_on__gte=today))
        active = Q(license__status='active') & ~expired & ~scheduled
        trial = Q(license__status='trial') & ~expired & ~scheduled
        expiring = (active | trial) & Q(license__ends_on__range=(today, horizon))
        counts = rows.aggregate(
            companies=Count('pk'), active=Count('pk', filter=active),
            trial=Count('pk', filter=trial), expired=Count('pk', filter=expired),
            scheduled=Count('pk', filter=scheduled),
            suspended=Count('pk', filter=Q(license__status='suspended')),
            cancelled=Count('pk', filter=Q(license__status='cancelled')),
            unassigned=Count('pk', filter=Q(license__isnull=True) | Q(license__status='unassigned')),
            expiring=Count('pk', filter=expiring),
        )
        active_org_ids = rows.values('pk')
        counts['memberships'] = OrganizationMember.objects.filter(organization_id__in=active_org_ids).count()
        counts['online_memberships'] = OrganizationMember.objects.filter(
            organization_id__in=active_org_ids, user__is_active=True,
            last_seen_at__gte=now-timedelta(seconds=90)).count()
        counts['pending_tickets'] = SupportTicket.objects.filter(
            organization_id__in=active_org_ids, status__in=['open','in_progress']).count()
        return Response({
            'as_of': now.isoformat(), 'today': today.isoformat(), 'renewal_window_days': 30,
            'stats': counts,
            'recent_companies': [company_data(org) for org in companies().order_by('-created_at','-pk')[:5]],
            'upcoming_renewals': [
                {'id': str(row.pk), 'name': row.name, 'ends_on': row.license.ends_on.isoformat(),
                 'days_remaining': (row.license.ends_on-today).days}
                for row in rows.filter(expiring).select_related('license').order_by('license__ends_on','pk')[:5]
            ],
        })


class CompanyUsageView(PlatformView):
    def get(self, request, company_id):
        org = get_object_or_404(Organization, pk=company_id)
        now = timezone.now()
        window = serializers.ChoiceField(choices=(7,30,90)).run_validation(request.query_params.get('days','30'))
        cutoff = now - timedelta(days=window)
        members = OrganizationMember.objects.filter(organization=org)
        channels = Message.objects.filter(channel__team__organization=org, deleted_at__isnull=True)
        chats = ChatMessage.objects.filter(conversation__organization=org, deleted_at__isnull=True)
        files = WorkspaceFile.objects.filter(organization=org)
        attachments = PrivateAttachment.objects.filter(organization=org)
        meetings = Meeting.objects.filter(organization=org)
        active_members = members.filter(user__is_active=True)
        tz = timezone.get_default_timezone()
        start_date, end_date = timezone.localdate(cutoff,tz), timezone.localdate(now,tz)
        daily = {}
        for i in range((end_date-start_date).days+1):
            day = (start_date+timedelta(days=i)).isoformat()
            daily[day] = {'date':day,'channel_messages':0,'chat_messages':0,'meetings':0,'shared_files':0,'attachments':0}
        for key,query in [('channel_messages',channels),('chat_messages',chats),('meetings',meetings),
                          ('shared_files',files),('attachments',attachments)]:
            for record in query.filter(created_at__gte=cutoff,created_at__lte=now).order_by().annotate(
                    day=TruncDate('created_at',tzinfo=tz)).values('day').annotate(total=Count('pk')):
                if record['day'] is not None:
                    day=record['day'].isoformat()
                    if day in daily:
                        daily[day][key]=record['total']
        return Response({
            'company_id': str(org.pk), 'as_of': now.isoformat(), 'window_days': window,
            'window_start': cutoff.isoformat(), 'timezone':str(tz), 'daily':list(daily.values()),
            'active_accounts':active_members.count(), 'inactive_accounts':members.filter(user__is_active=False).count(),
            'recent_files':sum(r['shared_files']+r['attachments'] for r in daily.values()),
            'members': members.count(),
            'recent_members': active_members.filter(last_seen_at__gte=cutoff,last_seen_at__lte=now).count(),
            'online_members': active_members.filter(last_seen_at__gte=now-timedelta(seconds=90),last_seen_at__lte=now).count(),
            'teams': Team.objects.filter(organization=org).count(),
            'channels': Channel.objects.filter(team__organization=org).count(),
            'conversations': ChatConversation.objects.filter(organization=org).count(),
            'channel_messages': channels.count(), 'chat_messages': chats.count(),
            'recent_messages': sum(r['channel_messages']+r['chat_messages'] for r in daily.values()),
            'meetings': meetings.count(), 'recent_meetings': sum(r['meetings'] for r in daily.values()),
            'shared_files': files.count(), 'attachments': attachments.count(),
            'storage_bytes': (files.aggregate(n=Sum('size'))['n'] or 0)+(attachments.aggregate(n=Sum('size'))['n'] or 0),
        })


class CompanyAdminDashboardPreviewView(PlatformView):
    """Audited, read-only company dashboard summary for platform administrators."""
    def get(self, request, company_id):
        org = get_object_or_404(Organization, pk=company_id, deleted_at__isnull=True)
        now = timezone.now()
        members = OrganizationMember.objects.filter(organization=org)
        active_members = members.filter(user__is_active=True).filter(
            Q(suspended_until__isnull=True) | Q(suspended_until__lte=now)
        )
        tasks = EmployeeTask.objects.filter(organization=org)
        channels = Channel.objects.filter(team__organization=org)
        channel_messages = Message.objects.filter(channel__team__organization=org, deleted_at__isnull=True)
        chat_messages = ChatMessage.objects.filter(conversation__organization=org, deleted_at__isnull=True)
        upcoming_meetings = Meeting.objects.filter(organization=org, cancelled=False, starts_at__gte=now)
        departments = list(Department.objects.filter(organization=org).annotate(
            employee_count=Count('employees', filter=Q(employees__user__is_active=True), distinct=True),
            team_count=Count('teams', distinct=True),
        ).values('id', 'name', 'employee_count', 'team_count'))
        active_administrators = active_members.filter(role=OrganizationMember.Role.ADMIN)
        administrators = list(active_administrators
            .select_related('user').order_by('user__full_name', 'user__email')
            .values('user__full_name', 'user__email', 'last_seen_at')[:10])
        task_counts = tasks.aggregate(
            total=Count('pk'),
            completed=Count('pk', filter=Q(status=EmployeeTask.Status.DONE)),
            in_progress=Count('pk', filter=Q(status=EmployeeTask.Status.IN_PROGRESS)),
            to_do=Count('pk', filter=Q(status=EmployeeTask.Status.TODO)),
        )
        PlatformAuditEntry.objects.create(
            organization=org,
            actor=request.user,
            action='superadmin_admin_dashboard_view',
            changes={'access': 'read_only'},
        )
        license_row = getattr(org, 'license', None)
        return Response({
            'company': {'id': str(org.pk), 'name': org.name,
                        'plan': license_row.plan if license_row else '',
                        'status': effective_status(license_row)},
            'as_of': now.isoformat(),
            'read_only': True,
            'administrators': [
                {'name': row['user__full_name'], 'email': row['user__email'],
                 'last_seen_at': row['last_seen_at'].isoformat() if row['last_seen_at'] else None}
                for row in administrators
            ],
            'departments': departments,
            'stats': {
                'employees': members.count(), 'active_employees': active_members.count(),
                'administrators': active_administrators.count(),
                'departments': len(departments),
                'teams': Team.objects.filter(organization=org).count(), 'channels': channels.count(),
                'direct_chats': ChatConversation.objects.filter(organization=org, kind=ChatConversation.Kind.DIRECT).count(),
                'group_chats': ChatConversation.objects.filter(organization=org, kind=ChatConversation.Kind.GROUP).count(),
                'messages': channel_messages.count() + chat_messages.count(),
                'tasks': task_counts['total'], 'tasks_completed': task_counts['completed'],
                'tasks_in_progress': task_counts['in_progress'], 'tasks_to_do': task_counts['to_do'],
                'upcoming_meetings': upcoming_meetings.count(),
                'shared_files': WorkspaceFile.objects.filter(organization=org).count(),
            },
        })


class RevenueQuery(serializers.Serializer):
    start = serializers.DateField(required=False)
    end = serializers.DateField(required=False)
    company = serializers.UUIDField(required=False)
    currency = serializers.ChoiceField(choices=CURRENCIES,required=False)

    def validate(self, data):
        end = data.get('end', timezone.localdate())
        start = data.get('start')
        if start is None:
            start = end-timedelta(days=min(364,end.toordinal()-1))
        if end < start or (end-start).days > 3660:
            raise serializers.ValidationError('Choose a valid range of at most 10 years')
        data.update(start=start,end=end)
        return data


class RevenueView(PlatformView):
    def get(self, request):
        form = RevenueQuery(data=request.query_params)
        form.is_valid(raise_exception=True)
        start,end = form.validated_data['start'],form.validated_data['end']
        rows = BillingInvoice.objects.exclude(status='void')
        company = form.validated_data.get('company')
        company_name = None
        if company:
            company_name = get_object_or_404(Organization,pk=company).name
            rows = rows.filter(organization_id=company)
        currency = form.validated_data.get('currency')
        if currency:
            rows = rows.filter(currency=currency)
        # Gross invoices and dated credit notes determine billed value; dated confirmed
        # payments/refunds determine net cash received. Outstanding is current balance.
        totals, monthly, billed_monthly, pairs, received_pairs = {}, {}, {}, {}, set()
        def add(company_id, name, currency, field, value, day=None):
            key=(str(company_id),currency)
            pair=pairs.setdefault(key,{'company_id':key[0],'company':name,'currency':currency,
                         **{k:Decimal('0.00') for k in ('billed','received','outstanding','overdue')}})
            total=totals.setdefault(currency,{'currency':currency,
                         **{k:Decimal('0.00') for k in ('billed','received','outstanding','overdue')}})
            pair[field]+=value
            total[field]+=value
            if field=='received': received_pairs.add(key)
            if day is not None and field in ('received','billed'):
                target=monthly if field=='received' else billed_monthly
                bucket=(day.strftime('%Y-%m'),currency)
                target[bucket]=target.get(bucket,Decimal('0.00'))+value
        for row in rows.select_related('organization','payment').iterator(chunk_size=500):
            args=(row.organization_id,row.organization.name,row.currency)
            if start<=row.issued_on<=end:
                add(*args,'billed',row.amount,row.issued_on)
            if row.status=='unpaid' and row.balance_due:
                add(*args,'outstanding',row.balance_due)
                if row.due_on and row.due_on<timezone.localdate():
                    add(*args,'overdue',row.balance_due)
            payment=getattr(row,'payment',None)
            if payment and start<=payment.paid_on<=end:
                add(*args,'received',row.amount,payment.paid_on)
        entries=BillingEntry.objects.filter(invoice__in=rows,status='approved',occurred_on__range=(start,end)).select_related('invoice__organization')
        for entry in entries.iterator(chunk_size=500):
            row=entry.invoice
            field='billed' if entry.kind=='credit' else 'received'
            sign=1 if entry.kind=='payment' else -1
            add(row.organization_id,row.organization.name,row.currency,field,sign*entry.amount,entry.occurred_on)
        def serialized(row):
            return {key:format(value,'.2f') if isinstance(value,Decimal) else value for key,value in row.items()}
        balances=sorted(pairs.values(),key=lambda r:(r['company'].lower(),r['company_id'],r['currency']))
        customers=[{key:serialized(row)[key] for key in ('company_id','company','currency','received')}
                   for row in balances if (row['company_id'],row['currency']) in received_pairs][:500]
        return Response({'start':start.isoformat(),'end':end.isoformat(),'as_of':timezone.localdate().isoformat(),
                         'company_name':company_name,'currency':currency,
                         'billed_monthly':[{'month':m,'currency':c,'billed':format(v,'.2f')} for (m,c),v in sorted(billed_monthly.items())],
                         'company_balances':[serialized(row) for row in balances[:500]],'balances_truncated':len(balances)>500,
                         'totals':[serialized(totals[c]) for c in sorted(totals)],
                         'monthly':[{'month':m,'currency':c,'received':format(v,'.2f')} for (m,c),v in sorted(monthly.items())],
                         'customers':customers,'customers_limit':500})
