"""Opt-in Web Push wake-ups for incoming calls. Payloads contain no message or identity data."""
import hashlib
import json
import logging
from concurrent.futures import ThreadPoolExecutor
from urllib.parse import urlsplit

from django.conf import settings
from django.contrib.sessions.models import Session
from django.db import close_old_connections, transaction
from django.utils import timezone
from rest_framework.exceptions import ValidationError
from rest_framework.response import Response
from rest_framework.views import APIView

from .device_sessions import GENERATION_KEY, live_websocket_session
from .models import AccountSession, CallPushSubscription, OrganizationMember
from .permissions import get_active_membership
from .license_access import require_module

logger = logging.getLogger(__name__)
_pool = ThreadPoolExecutor(max_workers=4, thread_name_prefix='call-push')

def configured():
    return bool(settings.CALL_PUSH_PUBLIC_KEY and settings.CALL_PUSH_PRIVATE_KEY and settings.CALL_PUSH_SUBJECT)

def endpoint_hash(endpoint):
    return hashlib.sha256(endpoint.encode()).hexdigest()

def validate_subscription(data):
    if not isinstance(data, dict):
        raise ValidationError('Invalid push subscription.')
    endpoint = data.get('endpoint', '')
    try:
        url = urlsplit(endpoint)
        host = (url.hostname or '').lower()
        allowed = ('push.services.mozilla.com', 'fcm.googleapis.com', 'web.push.apple.com',
                   'notify.windows.com', 'push.apple.com')
        trusted = any(host == domain or host.endswith('.' + domain) for domain in allowed)
        if url.scheme != 'https' or not trusted or url.username or url.password or url.port not in (None, 443) or len(endpoint) > 2048:
            raise ValueError()
    except (ValueError, TypeError):
        raise ValidationError('Unsupported push service endpoint.')
    keys = data.get('keys')
    if not isinstance(keys, dict) or any(not isinstance(keys.get(k), str) or not 1 <= len(keys[k]) <= 256 for k in ('p256dh', 'auth')):
        raise ValidationError('Invalid push keys.')
    return {'endpoint': endpoint, 'keys': {k: keys[k] for k in ('p256dh', 'auth')}}

class CallPushSubscriptionView(APIView):
    def get(self, request):
        member = get_active_membership(request)
        require_module(member.organization_id, 'chats')
        key = request.session.session_key
        exists = CallPushSubscription.objects.filter(organization_id=member.organization_id,
            session__session_key=key, session__revoked_at__isnull=True).exists()
        return Response({'configured': configured(), 'public_key': settings.CALL_PUSH_PUBLIC_KEY if configured() else '', 'subscribed': exists})

    def post(self, request):
        member = get_active_membership(request)
        require_module(member.organization_id, 'chats')
        require_module(member.organization_id, 'meetings')
        from .permissions import member_feature_allowed
        from rest_framework.exceptions import PermissionDenied
        if not member_feature_allowed(member,'chats') or not member_feature_allowed(member,'meetings'):
            raise PermissionDenied('HOD calling access has been disabled.',code='module_disabled')
        if not configured():
            raise ValidationError('Background call notifications are not configured on the server.')
        subscription = validate_subscription(request.data)
        session = AccountSession.objects.filter(user=request.user, session_key=request.session.session_key,
            revoked_at__isnull=True).first()
        if not session:
            raise ValidationError('Sign in again before enabling background calls.')
        CallPushSubscription.objects.update_or_create(endpoint_hash=endpoint_hash(subscription['endpoint']),
            defaults={'organization_id': member.organization_id, 'session': session, 'subscription': subscription})
        return Response({'subscribed': True})

    def delete(self, request):
        member = get_active_membership(request)
        endpoint = request.data.get('endpoint', '')
        if not isinstance(endpoint, str):
            raise ValidationError('Invalid endpoint.')
        rows = CallPushSubscription.objects.filter(organization_id=member.organization_id,
            session__user=request.user, session__session_key=request.session.session_key)
        if endpoint:
            rows = rows.filter(endpoint_hash=endpoint_hash(endpoint))
        rows.delete()
        return Response({'subscribed': False})

def _send(organization_id, user_ids, payload):
    close_old_connections()
    try:
        from pywebpush import webpush, WebPushException
        rows = list(CallPushSubscription.objects.select_related('session', 'session__user').filter(
            organization_id=organization_id, session__user_id__in=user_ids, session__revoked_at__isnull=True))
        for row in rows:
            session = row.session
            stored = Session.objects.filter(session_key=session.session_key, expire_date__gt=timezone.now()).first()
            if not stored:
                continue
            data = stored.get_decoded()
            if (str(data.get('active_organization_id')) != str(organization_id) or
                not live_websocket_session(session.user_id, session.session_key, data.get(GENERATION_KEY)) or
                not OrganizationMember.objects.filter(user_id=session.user_id, organization_id=organization_id).exists()):
                continue
            from .permissions import member_feature_allowed
            from .models import Meeting
            from .license_access import module_allowed
            member=OrganizationMember.objects.filter(organization_id=organization_id,user_id=session.user_id,user__is_active=True).first()
            if not member or (member.suspended_until and member.suspended_until>timezone.now()) or not module_allowed(organization_id,'chats') or not module_allowed(organization_id,'meetings') or not member_feature_allowed(member,'chats') or not member_feature_allowed(member,'meetings'):
                continue
            call=Meeting.objects.filter(pk=payload.get('call_id'),organization_id=organization_id,is_chat_call=True,call_ended_at__isnull=True,attendees__user_id=session.user_id,chat_conversation__participants__user_id=session.user_id,chat_conversation__participants__deleted_at__isnull=True).select_related('chat_conversation').first()
            if not call or (call.chat_conversation.department_id and member.role != OrganizationMember.Role.ADMIN and member.department_id != call.chat_conversation.department_id):
                continue
            try:
                webpush(subscription_info=row.subscription, data=json.dumps(payload),
                    vapid_private_key=settings.CALL_PUSH_PRIVATE_KEY,
                    vapid_claims={'sub': settings.CALL_PUSH_SUBJECT}, ttl=45, timeout=5)
            except WebPushException as exc:
                if exc.response is not None and exc.response.status_code in (404, 410):
                    row.delete()
                else:
                    logger.warning('Call push delivery failed')
            except Exception:
                logger.warning('Call push delivery failed')
    except Exception:
        logger.exception('Call push worker failed')
    finally:
        close_old_connections()

def queue_call_push(organization_id, user_ids, call_id, action='ring'):
    if configured():
        ids = tuple(str(uid) for uid in user_ids)
        payload = {'type': 'call-' + action, 'call_id': str(call_id)}
        transaction.on_commit(lambda: _pool.submit(_send, organization_id, ids, payload))
