"""Workspace-scoped aggregate reports. Never returns private message or file contents."""
from datetime import timedelta

from django.db.models import Count, Q, Sum
from django.db.models.functions import TruncDate
from django.utils import timezone
from rest_framework import serializers
from rest_framework.exceptions import PermissionDenied
from rest_framework.response import Response
from rest_framework.views import APIView

from .models import (
    Channel, ChatConversation, ChatMessage, Department, EmployeeTask, Meeting,
    Message, OrganizationMember, PrivateAttachment, Team, WorkspaceFile,
)
from .permissions import get_active_membership


class WorkspaceReportsView(APIView):
    """Return reporting aggregates only to an admin of the active workspace."""
    def get(self, request):
        membership = get_active_membership(request)
        if membership.role != OrganizationMember.Role.ADMIN:
            raise PermissionDenied('Only workspace admins can view reports.')

        days = serializers.ChoiceField(choices=(7, 30, 90)).run_validation(
            request.query_params.get('days', '30')
        )
        organization = membership.organization
        now = timezone.now()
        cutoff = now - timedelta(days=days)
        today = timezone.localdate(now)
        tz = timezone.get_default_timezone()

        members = OrganizationMember.objects.filter(organization=organization)
        active_members = members.filter(user__is_active=True)
        teams = Team.objects.filter(organization=organization)
        channels = Channel.objects.filter(team__organization=organization)
        conversations = ChatConversation.objects.filter(organization=organization)
        channel_messages = Message.objects.filter(
            channel__team__organization=organization, deleted_at__isnull=True,
        )
        chat_messages = ChatMessage.objects.filter(
            conversation__organization=organization, deleted_at__isnull=True,
        )
        tasks = EmployeeTask.objects.filter(organization=organization)
        meetings = Meeting.objects.filter(organization=organization, cancelled=False)
        files = WorkspaceFile.objects.filter(organization=organization)
        attachments = PrivateAttachment.objects.filter(organization=organization)

        daily = {}
        start_date = timezone.localdate(cutoff, tz)
        end_date = timezone.localdate(now, tz)
        for offset in range((end_date - start_date).days + 1):
            day = (start_date + timedelta(days=offset)).isoformat()
            daily[day] = {
                'date': day, 'channel_messages': 0, 'chat_messages': 0,
                'tasks_created': 0, 'meetings_created': 0, 'files_shared': 0,
            }

        recent_queries = [
            ('channel_messages', channel_messages),
            ('chat_messages', chat_messages),
            ('tasks_created', tasks),
            ('meetings_created', meetings),
            ('files_shared', files),
        ]
        for key, query in recent_queries:
            rows = query.filter(created_at__gte=cutoff, created_at__lte=now).order_by().annotate(
                day=TruncDate('created_at', tzinfo=tz),
            ).values('day').annotate(total=Count('pk'))
            for row in rows:
                if row['day'] is not None:
                    date_key = row['day'].isoformat()
                    if date_key in daily:
                        daily[date_key][key] = row['total']

        task_counts = tasks.aggregate(
            to_do=Count('pk', filter=Q(status=EmployeeTask.Status.TODO)),
            in_progress=Count('pk', filter=Q(status=EmployeeTask.Status.IN_PROGRESS)),
            done=Count('pk', filter=Q(status=EmployeeTask.Status.DONE)),
            overdue=Count('pk', filter=Q(due_date__lt=today) & ~Q(status=EmployeeTask.Status.DONE)),
        )
        active_recent = active_members.filter(last_seen_at__gte=cutoff, last_seen_at__lte=now).count()
        online = active_members.filter(
            last_seen_at__gte=now - timedelta(seconds=90), last_seen_at__lte=now,
        ).count()
        direct_count = conversations.filter(kind=ChatConversation.Kind.DIRECT).count()
        group_count = conversations.filter(kind=ChatConversation.Kind.GROUP).count()
        recent_messages = sum(
            day['chat_messages'] + day['channel_messages'] for day in daily.values()
        )
        recent_files = sum(day['files_shared'] for day in daily.values())

        return Response({
            'workspace_id': str(organization.pk),
            'workspace': organization.name,
            'as_of': now.isoformat(),
            'window_days': days,
            'window_start': cutoff.isoformat(),
            'timezone': str(tz),
            'people': {
                'employees': members.count(),
                'active': active_members.count(),
                'inactive': members.filter(user__is_active=False).count(),
                'recently_active': active_recent,
                'online': online,
            },
            'structure': {
                'departments': Department.objects.filter(organization=organization).count(),
                'teams': teams.count(),
                'channels': channels.count(),
            },
            'conversations': {
                'total': conversations.count(),
                'direct': direct_count,
                'groups': group_count,
                'messages': channel_messages.count() + chat_messages.count(),
                'recent_messages': recent_messages,
            },
            'tasks': {
                'total': tasks.count(),
                'to_do': task_counts['to_do'],
                'in_progress': task_counts['in_progress'],
                'done': task_counts['done'],
                'overdue': task_counts['overdue'],
                'recent': sum(day['tasks_created'] for day in daily.values()),
            },
            'meetings': {
                'total': meetings.count(),
                'recent': sum(day['meetings_created'] for day in daily.values()),
                'upcoming': meetings.filter(starts_at__gte=now).count(),
            },
            'files': {
                'shared_files': files.count(),
                'attachments': attachments.count(),
                'recent': recent_files,
                'storage_bytes': (files.aggregate(total=Sum('size'))['total'] or 0)
                    + (attachments.aggregate(total=Sum('size'))['total'] or 0),
            },
            'daily': list(daily.values()),
        })
