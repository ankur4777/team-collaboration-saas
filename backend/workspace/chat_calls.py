"""Chat video calls reuse the native room engine, not scheduled meetings."""
from datetime import timedelta
from django.db import transaction
from django.db.models import Q
from django.utils import timezone
from rest_framework import serializers
from rest_framework.exceptions import NotFound, ValidationError
from rest_framework.response import Response
from rest_framework.views import APIView
from .chat_views import accessible_chat
from .license_access import require_module
from .meetings import active_users, serialize, visible
from .notification_events import publish_notification_refresh
from .call_push import queue_call_push
from .models import ChatConversation, ChatParticipant, Meeting, MeetingAttendee, OrganizationMember
from .permissions import get_active_membership, member_feature_allowed

RING_SECONDS = 45


def expire_calls(org):
    now = timezone.now()
    Meeting.objects.filter(organization_id=org, is_chat_call=True,
        call_ended_at__isnull=True).filter(
        Q(ends_at__lte=now) | Q(chat_answered_at__isnull=True, starts_at__lte=now-timedelta(seconds=RING_SECONDS))
    ).update(call_ended_at=now)
    Meeting.objects.filter(organization_id=org,is_chat_call=True,call_ended_at__isnull=True,chat_answered_at__lte=now-timedelta(minutes=2)).exclude(call_peers__updated_at__gte=now-timedelta(seconds=90)).update(call_ended_at=now)


def allowed_rows(request):
    return visible(request).filter(is_chat_call=True, chat_conversation__isnull=False)


def summary(row, user):
    now = timezone.now()
    ended = bool(row.call_ended_at or row.ends_at <= now)
    attendees = list(row.attendees.all())
    attendee = next((a for a in attendees if a.user_id == user.pk), None)
    response = attendee.response if attendee else 'pending'
    ring_started_at = attendee.invited_at if attendee and response == 'pending' else row.starts_at
    if row.chat_answered_at:
        state = 'completed' if ended else 'connected'
    elif ended:
        state = 'declined' if all(a.response == 'declined' for a in attendees if a.user_id != row.organizer_id) else 'missed'
    else:
        state = 'ringing'
    # The call clock starts on the first acceptance, not on the ring.
    # Use the saved end timestamp for history and cap at the room expiry.
    # For group calls this is the room duration, not individual attendance.
    duration = None
    if row.chat_answered_at and (response == 'accepted' or row.organizer_id == user.pk):
        end = min(row.call_ended_at or now, row.ends_at, now)
        duration = max(0, int((end - row.chat_answered_at).total_seconds()))
    return {'id':str(row.pk), 'chat_id':str(row.chat_conversation_id),
        'caller':row.organizer.full_name, 'caller_id':str(row.organizer_id),
        'title':row.title, 'started_at':ring_started_at.isoformat(),
        'ended_at':row.call_ended_at.isoformat() if row.call_ended_at else None,
        'duration_seconds':duration, 'state':state, 'response':response}


class ChatCallsView(APIView):
    def get(self, request, chat_id):
        chat = accessible_chat(request, chat_id)
        expire_calls(chat.organization_id)
        rows = allowed_rows(request).filter(chat_conversation=chat).order_by('-starts_at')
        return Response({'results':[summary(row,request.user) for row in rows]}, headers={'Cache-Control':'private, no-store'})

    @transaction.atomic
    def post(self, request, chat_id):
        chat = accessible_chat(request, chat_id)
        require_module(chat.organization_id, 'meetings')
        chat = ChatConversation.objects.select_for_update().get(pk=chat.pk)
        accessible_chat(request, chat_id)
        expire_calls(chat.organization_id)
        if Meeting.objects.filter(chat_conversation=chat,is_chat_call=True,call_ended_at__isnull=True).exists():
            raise ValidationError('A video call is already active in this chat.')
        from .models import OrganizationMember
        from .department_hod import head_department, effective_modules
        candidates=OrganizationMember.objects.filter(organization_id=chat.organization_id,user_id__in=active_users(chat.organization_id))
        if chat.department_id:
            candidates=candidates.filter(Q(department_id=chat.department_id)|Q(role='admin'))
        permitted=[]
        for candidate in candidates.select_related('user'):
            head=head_department(candidate)
            if not head or {'chats','meetings'}.issubset(effective_modules(head)):
                permitted.append(candidate.user_id)
        ids = set(ChatParticipant.objects.filter(conversation=chat,deleted_at__isnull=True,
            user_id__in=permitted).values_list('user_id',flat=True))
        if request.user.pk not in ids or len(ids)<2:
            raise ValidationError('There are no available chat participants to call.')
        now = timezone.now()
        name = chat.title if chat.kind=='group' else 'Direct chat'
        row = Meeting.objects.create(organization_id=chat.organization_id,organizer=request.user,
            title=('Video call · '+name)[:180],starts_at=now,ends_at=now+timedelta(hours=4),
            is_chat_call=True,chat_conversation=chat)
        MeetingAttendee.objects.bulk_create([MeetingAttendee(meeting=row,user_id=uid,
            response='accepted' if uid==request.user.pk else 'pending',notice_read=True) for uid in ids])
        row = allowed_rows(request).get(pk=row.pk)
        transaction.on_commit(lambda: publish_notification_refresh(chat.organization_id, ids))
        queue_call_push(chat.organization_id, ids - {request.user.pk}, row.pk)
        return Response(summary(row,request.user),status=201)


class IncomingChatCallsView(APIView):
    def get(self,request):
        member=get_active_membership(request)
        require_module(member.organization_id,'chats')
        require_module(member.organization_id,'meetings')
        expire_calls(member.organization_id)
        rows=allowed_rows(request).filter(call_ended_at__isnull=True, attendees__user=request.user,attendees__response='pending',attendees__invited_at__gt=timezone.now()-timedelta(seconds=RING_SECONDS)).exclude(organizer=request.user).order_by('attendees__invited_at')[:10]
        return Response({'results':[summary(row,request.user) for row in rows]},headers={'Cache-Control':'private, no-store'})


def eligible_call_members(org_id):
    candidates = OrganizationMember.objects.filter(
        organization_id=org_id, user_id__in=active_users(org_id),
    ).select_related('user', 'department').order_by('user__full_name', 'id')
    return [member for member in candidates if member_feature_allowed(member, 'chats')
            and member_feature_allowed(member, 'meetings')]


class ChatCallParticipantsView(APIView):
    def get(self, request, call_id):
        member = get_active_membership(request)
        require_module(member.organization_id, 'chats')
        require_module(member.organization_id, 'meetings')
        expire_calls(member.organization_id)
        row = allowed_rows(request).filter(pk=call_id).first()
        if not row:
            raise NotFound('Call not found')
        if row.call_ended_at or row.ends_at <= timezone.now() or not row.chat_answered_at:
            raise ValidationError('People can only be added to an active call.')
        if not row.attendees.filter(user=request.user, response='accepted').exists():
            raise ValidationError('Join the call before inviting someone.')
        from .directory import member_row
        existing = set(row.attendees.values_list('user_id', flat=True))
        people = []
        for candidate in eligible_call_members(member.organization_id):
            if candidate.user_id in existing:
                continue
            person = member_row(candidate)['user']
            person['department'] = candidate.department.name if candidate.department_id else ''
            people.append(person)
        return Response({'people': people}, headers={'Cache-Control':'private, no-store'})

    @transaction.atomic
    def post(self, request, call_id):
        member = get_active_membership(request)
        require_module(member.organization_id, 'chats')
        require_module(member.organization_id, 'meetings')
        expire_calls(member.organization_id)
        row = allowed_rows(request).select_for_update().filter(pk=call_id).first()
        if not row:
            raise NotFound('Call not found')
        if row.call_ended_at or row.ends_at <= timezone.now() or not row.chat_answered_at:
            raise ValidationError('People can only be added to an active call.')
        from .department_hod import head_department, effective_modules
        requester_head = head_department(member)
        if requester_head and not {'chats', 'meetings'}.issubset(effective_modules(requester_head)):
            raise ValidationError('Your department access does not allow chat calls.')
        if not row.attendees.filter(user=request.user, response='accepted').exists():
            raise ValidationError('Join the call before inviting someone.')

        requested_ids = serializers.ListField(
            child=serializers.UUIDField(), allow_empty=False, max_length=20
        ).run_validation(request.data.get('user_ids'))
        requested_ids = set(requested_ids)
        eligible = {candidate.user_id for candidate in eligible_call_members(member.organization_id)
                    if candidate.user_id in requested_ids}
        if eligible != requested_ids:
            raise ValidationError('Choose active teammates who can access chat calls in this workspace.')
        already_invited = set(
            row.attendees.filter(user_id__in=eligible).values_list('user_id', flat=True)
        )
        new_ids = eligible - already_invited
        if new_ids:
            MeetingAttendee.objects.bulk_create([
                MeetingAttendee(meeting=row, user_id=uid, response='pending', notice_read=False, chat_call_guest=True)
                for uid in new_ids
            ])
            org_id = row.organization_id
            transaction.on_commit(
                lambda: publish_notification_refresh(org_id, new_ids), robust=True
            )
            transaction.on_commit(
                lambda: queue_call_push(org_id, new_ids, row.pk), robust=True
            )
        return Response({'invited_ids': [str(uid) for uid in sorted(new_ids, key=str)]})


class ChatCallDetailView(APIView):
    def get(self,request,call_id):
        member=get_active_membership(request)
        require_module(member.organization_id,'chats')
        require_module(member.organization_id,'meetings')
        expire_calls(member.organization_id)
        row=allowed_rows(request).filter(pk=call_id).first()
        if not row: raise NotFound('Call not found')
        result=summary(row,request.user)
        if result['state']=='connected' and result['response']=='accepted':
            result['meeting']=serialize(row,request.user)
        return Response(result,headers={'Cache-Control':'private, no-store'})

    @transaction.atomic
    def post(self,request,call_id):
        member=get_active_membership(request)
        require_module(member.organization_id,'chats')
        require_module(member.organization_id,'meetings')
        expire_calls(member.organization_id)
        row=allowed_rows(request).filter(pk=call_id).first()
        if not row: raise NotFound('Call not found')
        row=Meeting.objects.select_for_update().get(pk=row.pk)
        if not allowed_rows(request).filter(pk=row.pk).exists(): raise NotFound('Call not found')
        action=request.data.get('action')
        attendee=row.attendees.get(user=request.user)
        if action not in ('accept','decline','end'): raise ValidationError('Invalid call action.')
        if row.call_ended_at:
            if action=='end': return Response({'status':'ended'})
            raise ValidationError('This call has already ended.')
        if action in ('accept','decline'):
            if attendee.response!='pending' or row.organizer_id==request.user.pk or attendee.invited_at<=timezone.now()-timedelta(seconds=RING_SECONDS):
                raise ValidationError('This call is no longer ringing for you.')
            attendee.response='accepted' if action=='accept' else 'declined'
            attendee.save(update_fields=['response'])
            if action=='accept' and not row.chat_answered_at:
                row.chat_answered_at=timezone.now()
                row.save(update_fields=['chat_answered_at'])
            if action=='decline' and not row.attendees.exclude(user_id=row.organizer_id).exclude(response='declined').exists():
                row.call_ended_at=timezone.now()
                row.save(update_fields=['call_ended_at'])
        elif action=='end':
            if row.organizer_id==request.user.pk or (row.chat_conversation.kind=='direct' and attendee.response=='accepted' and row.attendees.count() <= 2):
                row.call_ended_at=timezone.now()
                row.save(update_fields=['call_ended_at'])
            elif attendee.response=='accepted':
                # In a group, a participant can leave without ending the room for others.
                pass
            else:
                raise ValidationError('You have not joined this call.')
        row=allowed_rows(request).get(pk=row.pk)
        recipients=list(row.attendees.values_list('user_id',flat=True))
        transaction.on_commit(lambda: publish_notification_refresh(member.organization_id, recipients))
        result=summary(row,request.user)
        if action=='accept' and result['state']=='connected':
            result['meeting']=serialize(row,request.user)
        return Response(result)
