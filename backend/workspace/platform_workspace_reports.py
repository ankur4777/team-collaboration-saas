"""Cross-workspace usage and support reports for platform administrators."""
from datetime import datetime, time, timedelta

from django.core.exceptions import ObjectDoesNotExist
from django.db.models import Count, Min, Q, Sum
from django.utils import timezone
from rest_framework import serializers
from rest_framework.response import Response

from .models import (
    Channel, ChatConversation, ChatMessage, ChatParticipant, Department, EmployeeTask, DeletedGroupHistory, Meeting, MeetingAttendee, Message, Organization,
    OrganizationMember, PrivateAttachment, SupportTicket, Team, WorkspaceFile,
)
from .platform_admin import PlatformView


class PlatformReportFilters(serializers.Serializer):
    start = serializers.DateField(required=False)
    end = serializers.DateField(required=False)


class PlatformWorkspaceReportsView(PlatformView):
    """Compare tenant-level usage and support metadata without conversation contents."""
    def get(self, request):
        filters=PlatformReportFilters(data=request.query_params)
        filters.is_valid(raise_exception=True)
        today=timezone.localdate()
        end_date=filters.validated_data.get('end',today)
        start_date=filters.validated_data.get('start',end_date-timedelta(days=29))
        if start_date>end_date or (end_date-start_date).days>365:
            raise serializers.ValidationError('Choose a valid date range of up to 366 days.')
        tz=timezone.get_default_timezone()
        start_at=timezone.make_aware(datetime.combine(start_date,time.min),tz)
        end_at=timezone.make_aware(datetime.combine(end_date,time.max),tz)
        now=timezone.now()
        organizations=list(Organization.objects.filter(deleted_at__isnull=True).select_related('license').order_by('name','pk')[:1000])
        ids=[row.pk for row in organizations]
        if not ids:
            return Response({'as_of':now.isoformat(),'start':start_date.isoformat(),'end':end_date.isoformat(),
                'workspaces':[],'totals':{'workspaces':0,'employees':0,'active_employees':0,'recently_active':0,
                    'messages_in_period':0,'tasks_completed':0,'deleted_conversations':0,'files':0,'meetings_scheduled':0,'tickets':0,'open_tickets':0,
                    'average_first_response_minutes':None}})

        data={org_id:{} for org_id in ids}
        def put(query,key,field='organization_id'):
            for item in query:
                data[item[field]][key]=item

        put(OrganizationMember.objects.filter(organization_id__in=ids).values('organization_id').annotate(
            employees=Count('pk'),
            active_employees=Count('pk',filter=Q(user__is_active=True)),
            recently_active=Count('pk',filter=Q(last_seen_at__gte=start_at,last_seen_at__lte=end_at,user__is_active=True)),
        ),'members')
        put(Team.objects.filter(organization_id__in=ids).order_by().values('organization_id').annotate(total=Count('pk')),'teams')
        put(Department.objects.filter(organization_id__in=ids).order_by().values('organization_id').annotate(total=Count('pk')),'departments')
        put(Channel.objects.filter(team__organization_id__in=ids).order_by().values('team__organization_id').annotate(total=Count('pk')),'channels','team__organization_id')
        put(ChatConversation.objects.filter(organization_id__in=ids).order_by().values('organization_id').annotate(
            total=Count('pk'),
            direct=Count('pk',filter=Q(kind=ChatConversation.Kind.DIRECT)),
            groups=Count('pk',filter=Q(kind=ChatConversation.Kind.GROUP)),
            created=Count('pk',filter=Q(created_at__range=(start_at,end_at))),
        ),'conversations')
        put(ChatConversation.objects.filter(organization_id__in=ids,kind=ChatConversation.Kind.GROUP).order_by().values('organization_id').annotate(
            created=Count('pk',filter=Q(created_at__range=(start_at,end_at))),
        ),'group_creations')
        put(ChatParticipant.objects.filter(conversation__organization_id__in=ids,conversation__kind=ChatConversation.Kind.GROUP,deleted_at__isnull=True).order_by().values(
            'conversation__organization_id').annotate(total=Count('pk')),'group_members','conversation__organization_id')
        put(DeletedGroupHistory.objects.filter(organization_id__in=ids,deleted_at__range=(start_at,end_at)).order_by().values('organization_id').annotate(
            total=Count('pk'),
            groups=Count('pk',filter=Q(kind=ChatConversation.Kind.GROUP)),
            direct=Count('pk',filter=Q(kind=ChatConversation.Kind.DIRECT)),
        ),'deleted')
        put(EmployeeTask.objects.filter(organization_id__in=ids).order_by().values('organization_id').annotate(
            total=Count('pk'),
            done=Count('pk',filter=Q(status=EmployeeTask.Status.DONE)),
            in_progress=Count('pk',filter=Q(status=EmployeeTask.Status.IN_PROGRESS)),
            overdue=Count('pk',filter=Q(due_date__lt=today)&~Q(status=EmployeeTask.Status.DONE)),
            completed_in_period=Count('pk',filter=Q(status=EmployeeTask.Status.DONE,updated_at__range=(start_at,end_at))),
            created_in_period=Count('pk',filter=Q(created_at__range=(start_at,end_at))),
        ),'tasks')
        put(ChatMessage.objects.filter(conversation__organization_id__in=ids).order_by().values(
            'conversation__organization_id').annotate(
            total=Count('pk',filter=Q(deleted_at__isnull=True)),
            recent=Count('pk',filter=Q(deleted_at__isnull=True,created_at__range=(start_at,end_at))),
        ),'chat_messages','conversation__organization_id')
        put(Message.objects.filter(channel__team__organization_id__in=ids).order_by().values(
            'channel__team__organization_id').annotate(
            total=Count('pk',filter=Q(deleted_at__isnull=True)),
            recent=Count('pk',filter=Q(deleted_at__isnull=True,created_at__range=(start_at,end_at))),
        ),'channel_messages','channel__team__organization_id')
        put(Meeting.objects.filter(organization_id__in=ids,cancelled=False).order_by().values('organization_id').annotate(
            scheduled=Count('pk',filter=Q(starts_at__range=(start_at,end_at))),
            upcoming=Count('pk',filter=Q(starts_at__gte=now)),
        ),'meetings')
        put(MeetingAttendee.objects.filter(meeting__organization_id__in=ids,meeting__cancelled=False,meeting__starts_at__range=(start_at,end_at)).order_by().values(
            'meeting__organization_id').annotate(
            invited=Count('pk'),accepted=Count('pk',filter=Q(response=MeetingAttendee.Response.ACCEPTED)),
            declined=Count('pk',filter=Q(response=MeetingAttendee.Response.DECLINED)),
        ),'attendance','meeting__organization_id')
        put(WorkspaceFile.objects.filter(organization_id__in=ids).order_by().values('organization_id').annotate(
            total=Count('pk'),recent=Count('pk',filter=Q(created_at__range=(start_at,end_at))),
            storage=Sum('size'),
        ),'files')
        put(PrivateAttachment.objects.filter(organization_id__in=ids).order_by().values('organization_id').annotate(
            total=Count('pk'),recent=Count('pk',filter=Q(created_at__range=(start_at,end_at))),
            storage=Sum('size'),
        ),'attachments')
        ticket_base=SupportTicket.objects.filter(organization_id__in=ids,created_at__range=(start_at,end_at))
        put(ticket_base.order_by().values('organization_id').annotate(
            total=Count('pk'),
            open=Count('pk',filter=Q(status='open')),
            in_progress=Count('pk',filter=Q(status='in_progress')),
            resolved=Count('pk',filter=Q(status='resolved')),
            closed=Count('pk',filter=Q(status='closed')),
        ),'tickets')
        replies=ticket_base.annotate(
            first_provider_reply=Min('replies__created_at',filter=Q(replies__from_provider=True)),
        ).filter(first_provider_reply__isnull=False).order_by().values_list(
            'organization_id','created_at','first_provider_reply',
        )
        for organization_id,created_at,first_reply_at in replies.iterator(chunk_size=1000):
            stats=data[organization_id].setdefault('response',{'total_seconds':0.0,'responded':0})
            stats['total_seconds']+=(first_reply_at-created_at).total_seconds()
            stats['responded']+=1
        for bucket in data.values():
            stats=bucket.get('response')
            if stats and stats['responded']:
                stats['average_first_response_minutes']=round(
                    stats['total_seconds']/stats['responded']/60,1,
                )

        rows=[]
        for org in organizations:
            bucket=data[org.pk]
            member=bucket.get('members',{})
            conv=bucket.get('conversations',{})
            chat=bucket.get('chat_messages',{})
            channel=bucket.get('channel_messages',{})
            meet=bucket.get('meetings',{})
            files=bucket.get('files',{})
            attachments=bucket.get('attachments',{})
            tickets=bucket.get('tickets',{})
            response=bucket.get('response',{})
            tasks=bucket.get('tasks',{})
            deleted=bucket.get('deleted',{})
            attendance=bucket.get('attendance',{})
            try:
                license_row=org.license
                plan=license_row.plan or '—'
                license_status=license_row.status
                if license_status in ('active','trial') and license_row.starts_on and license_row.starts_on>today:
                    license_status='scheduled'
                elif license_status in ('active','trial') and license_row.ends_on and license_row.ends_on<today:
                    license_status='expired'
            except ObjectDoesNotExist:
                plan='Unassigned'
                license_status='unassigned'
            rows.append({
                'id':str(org.pk),'name':org.name,'created_at':org.created_at.isoformat(),
                'plan':plan,'license_status':license_status,
                'employees':member.get('employees',0),'active_employees':member.get('active_employees',0),
                'recently_active':member.get('recently_active',0),
                'departments':bucket.get('departments',{}).get('total',0),
                'teams':bucket.get('teams',{}).get('total',0),'channels':bucket.get('channels',{}).get('total',0),
                'direct_chats':conv.get('direct',0),'groups':conv.get('groups',0),
                'conversations_created_in_period':conv.get('created',0),
                'group_members':bucket.get('group_members',{}).get('total',0),
                'groups_created_in_period':bucket.get('group_creations',{}).get('created',0),
                'deleted_conversations':deleted.get('total',0),'deleted_groups':deleted.get('groups',0),
                'chat_messages':chat.get('total',0),'channel_messages':channel.get('total',0),
                'messages_in_period':chat.get('recent',0)+channel.get('recent',0),
                'meetings_scheduled':meet.get('scheduled',0),'upcoming_meetings':meet.get('upcoming',0),
                'meeting_invites':attendance.get('invited',0),'meeting_acceptances':attendance.get('accepted',0),
                'meeting_declines':attendance.get('declined',0),
                'shared_files':files.get('total',0),'attachments':attachments.get('total',0),
                'files_shared_in_period':files.get('recent',0)+attachments.get('recent',0),
                'tasks_total':tasks.get('total',0),'tasks_done':tasks.get('done',0),
                'tasks_in_progress':tasks.get('in_progress',0),'tasks_overdue':tasks.get('overdue',0),
                'tasks_completed_in_period':tasks.get('completed_in_period',0),'tasks_created_in_period':tasks.get('created_in_period',0),
                'storage_bytes':(files.get('storage') or 0)+(attachments.get('storage') or 0),
                'tickets':tickets.get('total',0),'tickets_open':tickets.get('open',0),
                'tickets_in_progress':tickets.get('in_progress',0),'tickets_resolved':tickets.get('resolved',0),
                'tickets_closed':tickets.get('closed',0),
                'average_first_response_minutes':response.get('average_first_response_minutes'),
                'responded_tickets':response.get('responded',0),
            })

        response_total=0.0
        response_count=0
        for row in rows:
            if row['average_first_response_minutes'] is not None and row['responded_tickets']:
                response_total+=row['average_first_response_minutes']*row['responded_tickets']
                response_count+=row['responded_tickets']
        totals={
            'workspaces':len(organizations),
            'employees':sum(row['employees'] for row in rows),
            'active_employees':sum(row['active_employees'] for row in rows),
            'recently_active':sum(row['recently_active'] for row in rows),
            'messages_in_period':sum(row['messages_in_period'] for row in rows),
            'tasks_completed':sum(row['tasks_completed_in_period'] for row in rows),
            'deleted_conversations':sum(row['deleted_conversations'] for row in rows),
            'files':sum(row['shared_files']+row['attachments'] for row in rows),
            'meetings_scheduled':sum(row['meetings_scheduled'] for row in rows),
            'tickets':sum(row['tickets'] for row in rows),
            'open_tickets':sum(row['tickets_open']+row['tickets_in_progress'] for row in rows),
            'average_first_response_minutes':round(response_total/response_count,1) if response_count else None,
        }
        return Response({
            'as_of':now.isoformat(),'start':start_date.isoformat(),'end':end_date.isoformat(),
            'workspaces':rows,'totals':totals,
        })
