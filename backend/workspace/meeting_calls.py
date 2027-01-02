"""Native WebRTC configuration and short-lived authenticated presence."""
import base64
import hashlib
import hmac
import time
from datetime import timedelta

from django.conf import settings
from django.contrib.sessions.models import Session
from django.db import transaction
from django.db.models import Q, F
from django.utils import timezone
from rest_framework.exceptions import ValidationError
from rest_framework.response import Response
from rest_framework.views import APIView

from .models import Meeting, MeetingAttendee, MeetingCallPeer, OrganizationMember
from .device_sessions import GENERATION_KEY, live_websocket_session
from .meetings import get_meeting, chat_call_access_filter
from .license_access import module_allowed

PEER_TTL = 90


def socket_allowed(scope, meeting_id):
    user, session = scope.get('user'), scope.get('session')
    if not user or not user.is_authenticated or not session:
        return False
    org_id = session.get('active_organization_id')
    if not org_id or not module_allowed(org_id, 'meetings') or not live_websocket_session(user.pk, session.session_key, session.get(GENERATION_KEY)):
        return False
    stored = Session.objects.filter(session_key=session.session_key).first()
    if not stored or str(stored.get_decoded().get('active_organization_id')) != str(org_id):
        return False
    member = OrganizationMember.objects.filter(organization_id=org_id, user=user, user__is_active=True).first()
    if not member or (member.suspended_until and member.suspended_until > timezone.now()):
        return False
    rows = Meeting.objects.filter(pk=meeting_id, organization_id=org_id, cancelled=False, call_ended_at__isnull=True,
        ends_at__gt=timezone.now(), attendees__user=user, attendees__invited_at__gte=member.joined_at).filter(
            Q(channel__isnull=True) | Q(channel__team__members__user=user, channel__team__members__joined_at__lte=F('attendees__invited_at'))
        )
    department_scope = Q(department__isnull=True) | Q(department_id=member.department_id)
    if member.role == OrganizationMember.Role.ADMIN:
        # Admins may join scheduled department meetings only when invited.
        # Preserve existing department checks for chat calls.
        department_scope |= Q(is_chat_call=False)
    rows = rows.filter(department_scope)
    from .department_hod import head_department, effective_modules
    head=head_department(member)
    grants=set(effective_modules(head)) if head else None
    if grants is not None and 'meetings' not in grants:
        return False
    if rows.filter(is_chat_call=True).exists():
        if grants is not None and 'chats' not in grants:
            return False
        from .permissions import member_feature_allowed
        if not member_feature_allowed(member, 'chats') or not member_feature_allowed(member, 'meetings'):
            return False
        return module_allowed(org_id,'chats') and rows.filter(chat_call_access_filter(member)).filter(chat_answered_at__isnull=False, attendees__user=user, attendees__response='accepted').exists()
    return rows.exists()


def peer_data(peer):
    return {'id':str(peer.pk), 'user_id':str(peer.user_id), 'name':peer.user.full_name, 'audio':peer.audio, 'video':peer.video, 'hand_raised':peer.hand_raised, 'screen_sharing':peer.screen_sharing}


def register_peer(scope, meeting_id, channel_name):
    with transaction.atomic():
        meeting = Meeting.objects.select_for_update().get(pk=meeting_id)
        if not socket_allowed(scope, meeting_id):
            return {'error':4403}
        cutoff = timezone.now()-timedelta(seconds=PEER_TTL)
        stale = list(MeetingCallPeer.objects.filter(meeting_id=meeting_id, updated_at__lt=cutoff).values_list('id',flat=True))
        MeetingCallPeer.objects.filter(meeting_id=meeting_id, updated_at__lt=cutoff).delete()
        if MeetingCallPeer.objects.filter(meeting_id=meeting_id, user=scope['user']).exists():
            return {'error':4409}
        is_organizer = meeting.organizer_id == scope['user'].pk
        admitted = meeting.is_chat_call or is_organizer
        peer = MeetingCallPeer.objects.create(meeting_id=meeting_id, user=scope['user'], channel_name=channel_name, session_key=scope['session'].session_key, admitted=admitted)
        if admitted:
            MeetingAttendee.objects.filter(meeting_id=meeting_id, user=scope['user']).update(joined_at=timezone.now())
        peers = MeetingCallPeer.objects.filter(meeting_id=meeting_id, admitted=True).exclude(pk=peer.pk).select_related('user')
        waiting = MeetingCallPeer.objects.filter(meeting_id=meeting_id, admitted=False).select_related('user') if is_organizer else []
        return {'self':peer_data(peer), 'admitted':admitted, 'organizer':is_organizer, 'peers':[peer_data(p) for p in peers], 'waiting':[peer_data(p) for p in waiting], 'stale':[str(v) for v in stale]}


def admit_peer(scope, meeting_id, peer_id):
    try:
        with transaction.atomic():
            meeting = Meeting.objects.select_for_update().get(pk=meeting_id)
            if meeting.organizer_id != scope['user'].pk or meeting.is_chat_call:
                return None
            peer = MeetingCallPeer.objects.select_for_update().filter(pk=peer_id, meeting_id=meeting_id, admitted=False, updated_at__gte=timezone.now()-timedelta(seconds=PEER_TTL)).select_related('user').first()
            if not peer:
                return None
            peer.admitted = True
            peer.save(update_fields=['admitted'])
            MeetingAttendee.objects.filter(meeting_id=meeting_id, user_id=peer.user_id).update(joined_at=timezone.now())
            peers = MeetingCallPeer.objects.filter(meeting_id=meeting_id, admitted=True).exclude(pk=peer.pk).select_related('user')
            return {'peer':peer_data(peer), 'channel_name':peer.channel_name, 'peers':[peer_data(p) for p in peers]}
    except (Meeting.DoesNotExist, ValueError):
        return None


def ice_configuration(user_id):
    servers = []
    urls = getattr(settings,'CALL_STUN_URLS',[])
    if urls:
        if any(not u.startswith(('stun:','stuns:')) for u in urls):
            raise ValidationError('The administrator must correct CALL_STUN_URLS.')
        servers.append({'urls':urls})
    turn_urls = getattr(settings,'CALL_TURN_URLS',[])
    secret = getattr(settings,'CALL_TURN_SHARED_SECRET','')
    if turn_urls:
        if not secret or any(not u.startswith(('turn:','turns:')) for u in turn_urls):
            raise ValidationError('The administrator must configure TURN URLs and its shared secret.')
        username = f'{int(time.time())+3600}:{user_id}'
        credential = base64.b64encode(hmac.new(secret.encode(),username.encode(),hashlib.sha1).digest()).decode()
        servers.append({'urls':turn_urls,'username':username,'credential':credential})
    policy = getattr(settings,'CALL_ICE_TRANSPORT_POLICY','all')
    if policy not in ('all','relay') or (policy=='relay' and not turn_urls):
        raise ValidationError('The administrator must configure a TURN server before using relay-only calls.')
    return {'iceServers':servers,'iceTransportPolicy':policy}


class MeetingCallConfigView(APIView):
    def get(self,request,meeting_id):
        row = get_meeting(request,meeting_id,allow_chat_call=True)
        if row.cancelled or row.call_ended_at or row.ends_at <= timezone.now():
            raise ValidationError('This meeting is cancelled, ended or expired.')
        response = Response({'rtc':ice_configuration(request.user.pk),'websocket_path':f'/ws/meetings/{row.pk}/call/',
                             'max_peers':None,'relay_configured':bool(getattr(settings,'CALL_TURN_URLS',[])), 'translation_enabled':bool(getattr(settings,'CALL_TRANSLATE_URL',''))})
        response['Cache-Control']='no-store'
        return response


class MeetingCallEndView(APIView):
    def post(self,request,meeting_id):
        with transaction.atomic():
            row = get_meeting(request,meeting_id,lock=True,organizer=True,allow_chat_call=True)
            row.call_ended_at = timezone.now()
            row.revision += 1
            row.save(update_fields=['call_ended_at','revision','updated_at'])
        return Response({'status':'ended'})
