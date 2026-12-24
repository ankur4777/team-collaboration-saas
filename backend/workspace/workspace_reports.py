"""Workspace-scoped reports with aggregate and non-content activity details."""
import re
from datetime import datetime, time, timedelta
from html import escape
from io import BytesIO

from django.db.models import Count, Q, Sum
from django.http import HttpResponse
from django.shortcuts import get_object_or_404
from django.db.models.functions import TruncDate
from django.utils import timezone
from rest_framework import serializers
from rest_framework.exceptions import PermissionDenied
from rest_framework.response import Response
from rest_framework.views import APIView
from reportlab.lib import colors
from reportlab.lib.enums import TA_LEFT
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import mm
from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

from .models import (
    Channel, ChatConversation, ChatMessage, ChatParticipant, Department,
    DeletedGroupHistory, EmployeeTask, Meeting, MeetingAttendee, Message,
    OrganizationMember, PrivateAttachment, Team, WorkspaceFile,
)
from .permissions import get_active_membership
from .serializers import ChatMessageSerializer


class WorkspaceReportFilters(serializers.Serializer):
    start = serializers.DateField(required=False)
    end = serializers.DateField(required=False)
    department = serializers.UUIDField(required=False, allow_null=True)


def as_iso(value):
    return value.isoformat() if value else None


class WorkspaceReportsView(APIView):
    """Workspace admins can view reports for their active workspace only."""
    def get(self, request):
        membership = get_active_membership(request)
        if membership.role != OrganizationMember.Role.ADMIN:
            raise PermissionDenied('Only workspace admins can view reports.')

        filters = WorkspaceReportFilters(data=request.query_params)
        filters.is_valid(raise_exception=True)
        today = timezone.localdate()
        end_date = filters.validated_data.get('end', today)
        start_date = filters.validated_data.get('start', end_date - timedelta(days=29))
        if start_date > end_date or (end_date - start_date).days > 365:
            raise serializers.ValidationError('Choose a valid date range of up to 366 days.')

        organization = membership.organization
        tz = timezone.get_default_timezone()
        start_at = timezone.make_aware(datetime.combine(start_date, time.min), tz)
        end_at = timezone.make_aware(datetime.combine(end_date, time.max), tz)
        now = timezone.now()
        department_id = filters.validated_data.get('department')
        selected_department = None
        if department_id:
            selected_department = Department.objects.filter(
                pk=department_id, organization=organization,
            ).first()
            if selected_department is None:
                raise serializers.ValidationError({'department': 'Choose a department in this workspace.'})

        membership_rows = list(
            OrganizationMember.objects.filter(organization=organization)
            .select_related('user', 'department').order_by('user__full_name', 'user__email')
        )
        if selected_department:
            membership_rows = [row for row in membership_rows if row.department_id == selected_department.pk]
        user_ids = [row.user_id for row in membership_rows]
        user_id_set = set(user_ids)
        departments = list(Department.objects.filter(organization=organization).order_by('name'))
        department_map = {row.user_id:row.department.name if row.department_id else 'Unassigned' for row in membership_rows}

        channel_messages = Message.objects.filter(
            channel__team__organization=organization, deleted_at__isnull=True,
            created_at__range=(start_at, end_at),
        )
        chat_messages = ChatMessage.objects.filter(
            conversation__organization=organization, deleted_at__isnull=True,
            created_at__range=(start_at, end_at),
        )
        if selected_department:
            channel_messages = channel_messages.filter(sender_id__in=user_id_set)
            chat_messages = chat_messages.filter(sender_id__in=user_id_set)
        sent_channel = {row['sender_id']:row['total'] for row in channel_messages.order_by().values('sender_id').annotate(total=Count('pk'))}
        sent_chat = {row['sender_id']:row['total'] for row in chat_messages.order_by().values('sender_id').annotate(total=Count('pk'))}

        file_qs = WorkspaceFile.objects.filter(organization=organization, created_at__range=(start_at,end_at))
        attachment_qs = PrivateAttachment.objects.filter(organization=organization, created_at__range=(start_at,end_at))
        if selected_department:
            file_qs = file_qs.filter(uploaded_by_id__in=user_id_set)
            attachment_qs = attachment_qs.filter(uploaded_by_id__in=user_id_set)
        file_counts = {row['uploaded_by_id']:row['total'] for row in file_qs.order_by().values('uploaded_by_id').annotate(total=Count('pk'))}
        attachment_counts = {row['uploaded_by_id']:row['total'] for row in attachment_qs.order_by().values('uploaded_by_id').annotate(total=Count('pk'))}

        task_qs = EmployeeTask.objects.filter(organization=organization,assignee_id__in=user_id_set).filter(
            Q(created_at__range=(start_at,end_at)) | Q(updated_at__range=(start_at,end_at))
        )
        task_stats = {}
        for row in task_qs.order_by().values('assignee_id').annotate(
            assigned=Count('pk'),
            completed=Count('pk',filter=Q(status=EmployeeTask.Status.DONE,updated_at__range=(start_at,end_at))),
            in_progress=Count('pk',filter=Q(status=EmployeeTask.Status.IN_PROGRESS)),
            overdue=Count('pk',filter=Q(due_date__lt=today)&~Q(status=EmployeeTask.Status.DONE)),
        ):
            task_stats[row['assignee_id']] = row
        task_rows = list(task_qs.select_related('assignee').order_by('-updated_at','-pk')[:500])

        meeting_qs = Meeting.objects.filter(
            organization=organization,cancelled=False,starts_at__range=(start_at,end_at),
        )
        if selected_department:
            meeting_qs=meeting_qs.filter(
                Q(organizer_id__in=user_id_set)|Q(attendees__user_id__in=user_id_set)
            ).distinct()
        meeting_rows=list(meeting_qs.select_related('organizer').prefetch_related('attendees__user').order_by('starts_at')[:500])
        meeting_by_user={}
        meeting_report=[]
        for meeting in meeting_rows:
            attendees=list(meeting.attendees.all())
            counts={'accepted':0,'tentative':0,'declined':0,'pending':0}
            for attendee in attendees:
                counts[attendee.response]=counts.get(attendee.response,0)+1
                stats=meeting_by_user.setdefault(attendee.user_id,{'invited':0,'accepted':0})
                stats['invited']+=1
                if attendee.response==MeetingAttendee.Response.ACCEPTED:
                    stats['accepted']+=1
            meeting_report.append({
                'id':str(meeting.pk),'title':meeting.title,'starts_at':meeting.starts_at.isoformat(),
                'ends_at':meeting.ends_at.isoformat(),'organizer':meeting.organizer.full_name,
                'attendees':len(attendees),'accepted':counts['accepted'],'tentative':counts['tentative'],
                'declined':counts['declined'],'pending':counts['pending'],
                'attendee_responses':[{'name':attendee.user.full_name,'email':attendee.user.email,'response':attendee.response} for attendee in attendees],
            })

        employee_activity=[]
        department_activity={}
        for row in membership_rows:
            user_id=row.user_id
            task_counts=task_stats.get(user_id,{})
            sent=sent_chat.get(user_id,0)+sent_channel.get(user_id,0)
            shared=file_counts.get(user_id,0)+attachment_counts.get(user_id,0)
            attendance=meeting_by_user.get(user_id,{'invited':0,'accepted':0})
            dept_name=department_map.get(user_id,'Unassigned')
            employee_activity.append({
                'user_id':str(user_id),'name':row.user.full_name,'email':row.user.email,
                'job_title':row.job_title or '','department':dept_name,
                'last_active_at':as_iso(row.last_seen_at),'messages_sent':sent,'files_shared':shared,
                'tasks_assigned':task_counts.get('assigned',0),'tasks_completed':task_counts.get('completed',0),
                'tasks_in_progress':task_counts.get('in_progress',0),'tasks_overdue':task_counts.get('overdue',0),
                'meetings_invited':attendance['invited'],'meetings_accepted':attendance['accepted'],
            })
            summary=department_activity.setdefault(dept_name,{
                'department':dept_name,'employees':0,'messages_sent':0,'files_shared':0,
                'tasks_completed':0,'tasks_overdue':0,
            })
            summary['employees']+=1
            summary['messages_sent']+=sent
            summary['files_shared']+=shared
            summary['tasks_completed']+=task_counts.get('completed',0)
            summary['tasks_overdue']+=task_counts.get('overdue',0)

        conversations=ChatConversation.objects.filter(organization=organization)
        if selected_department:
            conversations=conversations.filter(participants__user_id__in=user_id_set).distinct()
        deleted_queryset=DeletedGroupHistory.objects.filter(
            organization=organization,workspace_admin_visible=True,deleted_at__range=(start_at,end_at),
        ).select_related('deleted_by')
        if selected_department:
            email_set={row.user.email.lower() for row in membership_rows}
            deleted_queryset=deleted_queryset.filter(
                Q(deleted_by_id__in=user_id_set)|Q(deleted_by_email__in=email_set)
            )
        deleted_rows=[]
        for row in deleted_queryset[:500]:
            deleted_rows.append({
                'id':str(row.pk),'kind':row.kind,'title':row.group_title,'deleted_at':row.deleted_at.isoformat(),
                'deleted_by':row.deleted_by_name,'deleted_by_email':row.deleted_by_email,
                'participants':len(row.participants or []),'messages':len(row.messages or []),
            })

        group_conversations=conversations.filter(kind=ChatConversation.Kind.GROUP)
        group_member_count=ChatParticipant.objects.filter(
            conversation__in=group_conversations,deleted_at__isnull=True,
        ).count()
        conversation_report=[]
        active_conversations=conversations.filter(participants__deleted_at__isnull=True).distinct()
        for conversation in active_conversations.prefetch_related('participants__user').order_by('-updated_at','-pk')[:500]:
            people=[participant.user.full_name for participant in conversation.participants.all() if participant.deleted_at is None]
            conversation_report.append({
                'id':str(conversation.pk),'kind':conversation.kind,
                'title':conversation.title or ' ↔ '.join(people) or 'Untitled conversation',
                'created_at':conversation.created_at.isoformat(),'updated_at':conversation.updated_at.isoformat(),
                'participants':len(people),
            })
        task_total_queryset=EmployeeTask.objects.filter(organization=organization,assignee_id__in=user_id_set)
        if not user_id_set:
            task_total_queryset=EmployeeTask.objects.none()
        task_totals=task_total_queryset.aggregate(
            total=Count('pk'),
            to_do=Count('pk',filter=Q(status=EmployeeTask.Status.TODO)),
            in_progress=Count('pk',filter=Q(status=EmployeeTask.Status.IN_PROGRESS)),
            done=Count('pk',filter=Q(status=EmployeeTask.Status.DONE)),
            overdue=Count('pk',filter=Q(due_date__lt=today)&~Q(status=EmployeeTask.Status.DONE)),
        )
        task_report=[{
            'id':str(task.pk),'title':task.title,'assignee':task.assignee.full_name,
            'assignee_email':task.assignee.email,'department':department_map.get(task.assignee_id,'Unassigned'),
            'status':task.status,'priority':task.priority,'due_date':as_iso(task.due_date),
            'created_at':task.created_at.isoformat(),'updated_at':task.updated_at.isoformat(),
        } for task in task_rows]

        file_total_queryset=WorkspaceFile.objects.filter(organization=organization)
        attachment_total_queryset=PrivateAttachment.objects.filter(organization=organization)
        if selected_department:
            file_total_queryset=file_total_queryset.filter(uploaded_by_id__in=user_id_set)
            attachment_total_queryset=attachment_total_queryset.filter(uploaded_by_id__in=user_id_set)
        file_report=[]
        for row in file_qs.select_related('uploaded_by').order_by('-created_at')[:300]:
            file_report.append({
                'id':str(row.pk),'name':row.original_name,'kind':'Workspace file',
                'uploaded_by':row.uploaded_by.full_name,'department':department_map.get(row.uploaded_by_id,'Unassigned'),
                'uploaded_at':row.created_at.isoformat(),'size':row.size,'content_type':row.content_type,
            })
        for row in attachment_qs.select_related('uploaded_by').order_by('-created_at')[:300]:
            file_report.append({
                'id':str(row.pk),'name':row.original_name,'kind':'Chat attachment',
                'uploaded_by':row.uploaded_by.full_name,'department':department_map.get(row.uploaded_by_id,'Unassigned'),
                'uploaded_at':row.created_at.isoformat(),'size':row.size,'content_type':row.content_type,
            })
        file_report.sort(key=lambda row:row['uploaded_at'],reverse=True)

        daily={}
        for offset in range((end_date-start_date).days+1):
            day=(start_date+timedelta(days=offset)).isoformat()
            daily[day]={'date':day,'chat_messages':0,'channel_messages':0,'tasks_created':0,'meetings_scheduled':0,'files_shared':0}
        daily_queries=[
            ('chat_messages',chat_messages,'created_at'),('channel_messages',channel_messages,'created_at'),
            ('tasks_created',task_qs,'created_at'),('meetings_scheduled',meeting_qs,'starts_at'),
            ('files_shared',file_qs,'created_at'),('files_shared',attachment_qs,'created_at'),
        ]
        for key,query,date_field in daily_queries:
            rows=query.filter(**{f'{date_field}__range':(start_at,end_at)}).order_by().annotate(
                day=TruncDate(date_field,tzinfo=tz),
            ).values('day').annotate(total=Count('pk'))
            for item in rows:
                if item['day'] and item['day'].isoformat() in daily:
                    daily[item['day'].isoformat()][key]+=item['total']

        active_members=OrganizationMember.objects.filter(organization=organization,user__is_active=True)
        if selected_department:
            active_members=active_members.filter(department=selected_department)
        structure_teams=Team.objects.filter(organization=organization)
        structure_channels=Channel.objects.filter(team__organization=organization)
        if selected_department:
            structure_teams=structure_teams.filter(department=selected_department)
            structure_channels=structure_channels.filter(team__department=selected_department)
        message_total=chat_messages.count()+channel_messages.count()
        task_done_period=sum(value.get('completed',0) for value in task_stats.values())
        return Response({
            'workspace_id':str(organization.pk),'workspace':organization.name,
            'as_of':now.isoformat(),'start':start_date.isoformat(),'end':end_date.isoformat(),
            'timezone':str(tz),'selected_department':str(selected_department.pk) if selected_department else '',
            'departments':[{'id':str(row.pk),'name':row.name} for row in departments],
            'people':{
                'employees':len(membership_rows),'active':sum(row.user.is_active for row in membership_rows),
                'inactive':sum(not row.user.is_active for row in membership_rows),
                'recently_active':sum(bool(row.last_seen_at and start_at<=row.last_seen_at<=end_at) for row in membership_rows),
                'online':sum(bool(row.last_seen_at and now-timedelta(seconds=90)<=row.last_seen_at<=now and row.user.is_active) for row in membership_rows),
            },
            'structure':{
                'departments':1 if selected_department else len(departments),
                'teams':structure_teams.count(),'channels':structure_channels.count(),
            },
            'conversations':{
                'total':conversations.count(),'direct':conversations.filter(kind=ChatConversation.Kind.DIRECT).count(),
                'groups':conversations.filter(kind=ChatConversation.Kind.GROUP).count(),
                'group_members':group_member_count,'messages':message_total,'items':conversation_report,
                'created_in_period':conversations.filter(created_at__range=(start_at,end_at)).count(),
                'created_groups_in_period':conversations.filter(kind=ChatConversation.Kind.GROUP,created_at__range=(start_at,end_at)).count(),
                'deleted':deleted_queryset.count(),'deleted_groups':deleted_queryset.filter(kind=ChatConversation.Kind.GROUP).count(),
                'deleted_direct':deleted_queryset.filter(kind=ChatConversation.Kind.DIRECT).count(),
            },
            'tasks':{
                'total':task_totals['total'],'to_do':task_totals['to_do'],'in_progress':task_totals['in_progress'],
                'done':task_totals['done'],'overdue':task_totals['overdue'],
                'assigned_in_period':task_qs.count(),'completed_in_period':task_done_period,
            },
            'meetings':{
                'scheduled':meeting_qs.count(),
                'upcoming':meeting_qs.filter(starts_at__gte=now).count(),
                'accepted_attendance':sum(row['accepted'] for row in meeting_report),
            },
            'files':{
                'shared_files':file_total_queryset.count(),'attachments':attachment_total_queryset.count(),
                'shared_in_period':file_qs.count()+attachment_qs.count(),
                'storage_bytes':(file_total_queryset.aggregate(total=Sum('size'))['total'] or 0)+
                    (attachment_total_queryset.aggregate(total=Sum('size'))['total'] or 0),
            },
            'employee_activity':employee_activity,'department_activity':list(department_activity.values()),
            'task_report':task_report,'task_report_truncated':task_qs.count()>len(task_report),
            'file_report':file_report,'file_report_truncated':file_qs.count()+attachment_qs.count()>len(file_report),
            'meeting_report':meeting_report,'meeting_report_truncated':meeting_qs.count()>len(meeting_report),
            'deleted_history':deleted_rows,'deleted_history_truncated':deleted_queryset.count()>len(deleted_rows),
            'daily':list(daily.values()),
        })


def _admin_active_conversation(request, conversation_id):
    membership = get_active_membership(request)
    if membership.role != OrganizationMember.Role.ADMIN:
        raise PermissionDenied('Only workspace admins can review active chat transcripts.')
    conversation = get_object_or_404(
        ChatConversation.objects.filter(
            organization_id=membership.organization_id,
            participants__deleted_at__isnull=True,
        ).distinct(),
        pk=conversation_id,
    )
    return membership, conversation


class WorkspaceAdminConversationView(APIView):
    """Workspace admins can review active chat and group transcripts."""
    def get(self, request, conversation_id):
        membership, conversation = _admin_active_conversation(request, conversation_id)
        participants = list(
            conversation.participants.filter(deleted_at__isnull=True)
            .select_related('user').order_by('user__full_name')
        )
        messages = list(
            ChatMessage.objects.filter(conversation=conversation)
            .select_related('sender').order_by('-created_at', '-pk')[:201]
        )
        has_more = len(messages) > 200
        messages = list(reversed(messages[:200]))
        return Response({
            'conversation': {
                'id': str(conversation.pk),
                'kind': conversation.kind,
                'title': conversation.title or 'Direct conversation',
                'created_at': conversation.created_at.isoformat(),
                'updated_at': conversation.updated_at.isoformat(),
                'participants': [
                    {'name': row.user.full_name, 'email': row.user.email}
                    for row in participants
                ],
            },
            'items': ChatMessageSerializer(
                messages, many=True, context={
                    'request': request, 'organization_id': membership.organization_id,
                },
            ).data,
            'has_more': has_more,
        })


class WorkspaceAdminConversationDownloadView(APIView):
    """Download a complete active chat or group transcript as a formatted PDF."""
    def get(self, request, conversation_id):
        membership, conversation = _admin_active_conversation(request, conversation_id)
        buffer = BytesIO()
        doc = SimpleDocTemplate(
            buffer, pagesize=A4, rightMargin=17 * mm, leftMargin=17 * mm,
            topMargin=17 * mm, bottomMargin=18 * mm,
            title=f'{conversation.title or "Conversation"} - Chat transcript',
            author=membership.organization.name,
        )
        base = getSampleStyleSheet()
        title_style = ParagraphStyle(
            'TranscriptTitle', parent=base['Title'], fontName='Helvetica-Bold',
            fontSize=18, leading=22, alignment=TA_LEFT, textColor=colors.HexColor('#172033'),
            spaceAfter=4,
        )
        subtitle_style = ParagraphStyle(
            'TranscriptSubtitle', parent=base['Normal'], fontSize=9, leading=13,
            textColor=colors.HexColor('#64748B'), spaceAfter=10,
        )
        label_style = ParagraphStyle(
            'TranscriptLabel', parent=base['Normal'], fontName='Helvetica-Bold',
            fontSize=9, leading=12, textColor=colors.HexColor('#172033'),
        )
        value_style = ParagraphStyle(
            'TranscriptValue', parent=base['Normal'], fontSize=9, leading=12,
            textColor=colors.HexColor('#526174'),
        )
        message_head_style = ParagraphStyle(
            'TranscriptMessageHead', parent=base['Normal'], fontName='Helvetica-Bold',
            fontSize=9, leading=12, textColor=colors.HexColor('#172033'), spaceAfter=3,
        )
        message_body_style = ParagraphStyle(
            'TranscriptMessageBody', parent=base['BodyText'], fontSize=9, leading=13,
            textColor=colors.HexColor('#273449'), wordWrap='CJK', splitLongWords=True,
        )
        attachment_style = ParagraphStyle(
            'TranscriptAttachment', parent=base['Normal'], fontSize=8, leading=11,
            textColor=colors.HexColor('#64748B'), spaceBefore=3,
        )
        muted_body_style = ParagraphStyle(
            'TranscriptDeleted', parent=message_body_style, textColor=colors.HexColor('#64748B'),
            fontName='Helvetica-Oblique',
        )

        def clean_text(value):
            text = str(value or '')
            text = ''.join(char for char in text if char in (chr(9), chr(10), chr(13)) or ord(char) >= 32)
            text = text.encode('latin-1', errors='replace').decode('latin-1')
            return escape(text).replace(chr(13) + chr(10), '<br/>').replace(chr(10), '<br/>').replace(chr(13), '<br/>')

        title = conversation.title or 'Direct conversation'
        participants = list(
            conversation.participants.filter(deleted_at__isnull=True)
            .select_related('user').order_by('user__full_name')
        )
        kind_label = 'Direct chat' if conversation.kind == ChatConversation.Kind.DIRECT else 'Group'
        metadata = [
            [Paragraph('Workspace', label_style), Paragraph(clean_text(membership.organization.name), value_style)],
            [Paragraph('Conversation', label_style), Paragraph(clean_text(title), value_style)],
            [Paragraph('Type', label_style), Paragraph(kind_label, value_style)],
            [Paragraph('Created', label_style), Paragraph(clean_text(conversation.created_at.isoformat()), value_style)],
            [Paragraph('Participants', label_style), Paragraph(
                clean_text(', '.join(f'{row.user.full_name} ({row.user.email})' for row in participants) or 'No active participants'),
                value_style,
            )],
        ]
        metadata_table = Table(metadata, colWidths=[30 * mm, 145 * mm], hAlign='LEFT')
        metadata_table.setStyle(TableStyle([
            ('BACKGROUND', (0, 0), (-1, -1), colors.HexColor('#F5F7FA')),
            ('BOX', (0, 0), (-1, -1), 0.5, colors.HexColor('#DFE4EB')),
            ('INNERGRID', (0, 0), (-1, -1), 0.25, colors.HexColor('#DFE4EB')),
            ('VALIGN', (0, 0), (-1, -1), 'TOP'),
            ('LEFTPADDING', (0, 0), (-1, -1), 7),
            ('RIGHTPADDING', (0, 0), (-1, -1), 7),
            ('TOPPADDING', (0, 0), (-1, -1), 6),
            ('BOTTOMPADDING', (0, 0), (-1, -1), 6),
        ]))
        story = [
            Paragraph('Chat transcript', title_style),
            Paragraph(f'{clean_text(membership.organization.name)} · {kind_label} · Exported {clean_text(timezone.now().strftime("%Y-%m-%d %H:%M UTC"))}', subtitle_style),
            metadata_table, Spacer(1, 10 * mm),
        ]
        query = ChatMessage.objects.filter(conversation=conversation).select_related(
            'sender', 'file_attachment',
        ).order_by('created_at', 'pk')
        message_count = query.count()
        story.append(Paragraph(f'Messages ({message_count})', ParagraphStyle(
            'MessagesHeading', parent=base['Heading2'], fontName='Helvetica-Bold',
            fontSize=12, leading=15, textColor=colors.HexColor('#172033'), spaceAfter=7,
        )))
        for message in query.iterator(chunk_size=500):
            deleted = bool(message.deleted_at)
            sender = clean_text(message.sender.full_name)
            if message.sender.email:
                sender += f' · {clean_text(message.sender.email)}'
            timestamp = clean_text(message.created_at.isoformat())
            block = [
                Paragraph(f'{sender} <font color="#64748B">· {timestamp}</font>', message_head_style),
                Paragraph('[Message deleted]' if deleted else (clean_text(message.body) or '[Attachment]'),
                          muted_body_style if deleted else message_body_style),
            ]
            if not deleted:
                try:
                    attachment_name = message.file_attachment.original_name
                except PrivateAttachment.DoesNotExist:
                    attachment_name = ''
                if attachment_name:
                    block.append(Paragraph(f'Attachment: {clean_text(attachment_name)}', attachment_style))
            story.extend(block)
            story.append(Spacer(1, 4 * mm))

        def draw_footer(canvas, document):
            canvas.saveState()
            canvas.setStrokeColor(colors.HexColor('#DFE4EB'))
            canvas.setLineWidth(0.5)
            canvas.line(17 * mm, 13 * mm, A4[0] - 17 * mm, 13 * mm)
            canvas.setFont('Helvetica', 8)
            canvas.setFillColor(colors.HexColor('#64748B'))
            canvas.drawString(17 * mm, 8 * mm, membership.organization.name[:80])
            canvas.drawRightString(A4[0] - 17 * mm, 8 * mm, f'Page {document.page}')
            canvas.restoreState()

        doc.build(story, onFirstPage=draw_footer, onLaterPages=draw_footer)
        safe_title = re.sub(r'[^A-Za-z0-9._-]+', '-', title).strip('-')[:80] or 'conversation'
        response = HttpResponse(buffer.getvalue(), content_type='application/pdf')
        response['Content-Disposition'] = f'attachment; filename="{safe_title}-chat.pdf"'
        response['Content-Length'] = str(buffer.tell())
        return response
