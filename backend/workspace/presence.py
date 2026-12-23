"""Workspace-scoped presence from authenticated browser heartbeats."""
from datetime import timedelta
from uuid import UUID
from django.core.cache import cache
from django.db.models import Q
from django.utils import timezone
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.response import Response
from rest_framework.views import APIView
from django.contrib.sessions.models import Session
from .models import AccountSession, OrganizationMember, PresenceConnection
from .device_sessions import register_activity
from .permissions import get_active_membership

# Background tabs may have their timers throttled. Expire disconnected sessions
# after five minutes without a heartbeat, including when a tab is suspended.
ONLINE_WINDOW_SECONDS = 300


class WorkspacePresenceView(APIView):
    def post(self, request, pk):
        membership = get_active_membership(request)
        if membership.organization_id != pk:
            raise PermissionDenied('Not the active organization')
        foreground = request.data.get('foreground', True)
        if not isinstance(foreground, bool):
            raise ValidationError({'foreground': 'Expected a boolean.'})
        tab_id = request.data.get('tab_id')
        if tab_id is not None:
            try:
                tab_id = UUID(str(tab_id))
            except (ValueError, TypeError, AttributeError):
                raise ValidationError({'tab_id': 'Expected a UUID.'})

        disconnect = request.data.get('disconnect', False)
        if not isinstance(disconnect, bool) or (disconnect and not tab_id):
            raise ValidationError({'disconnect': 'A tab ID is required to disconnect.'})

        now = timezone.now()
        OrganizationMember.objects.filter(
            pk=membership.pk, organization_id=pk, user=request.user,
        ).filter(Q(last_seen_at__isnull=True) | Q(last_seen_at__lt=now)).update(last_seen_at=now)
        register_activity(request)
        session = AccountSession.objects.filter(
            user=request.user, session_key=request.session.session_key, revoked_at__isnull=True,
        ).first()
        if session:
            if tab_id:
                # Do not let a previous legacy heartbeat revive a closed tab.
                AccountSession.objects.filter(pk=session.pk).update(
                    presence_organization_id=None, presence_seen_at=None,
                )
                if disconnect:
                    PresenceConnection.objects.filter(session=session, tab_id=tab_id, organization_id=pk).delete()
                else:
                    PresenceConnection.objects.update_or_create(
                        session=session, tab_id=tab_id,
                        defaults={'organization_id': pk, 'foreground': foreground, 'seen_at': now},
                    )
            else:
                # Compatibility with older clients without tab IDs.
                AccountSession.objects.filter(pk=session.pk).update(
                    presence_organization_id=pk, presence_seen_at=now,
                )

        cutoff = now - timedelta(seconds=ONLINE_WINDOW_SECONDS)
        # Periodically remove abandoned tab records after browser crashes.
        if cache.add('workspace-presence-cleanup', True, timeout=300):
            PresenceConnection.objects.filter(seen_at__lt=cutoff).delete()
        valid_sessions = AccountSession.objects.filter(
            revoked_at__isnull=True,
            session_key__in=Session.objects.filter(expire_date__gt=now).values('session_key'),
        )
        connections = PresenceConnection.objects.filter(
            organization_id=pk, seen_at__gte=cutoff, session__in=valid_sessions,
        ).values_list('session__user_id', 'foreground')
        statuses = {}
        for user_id, is_foreground in connections:
            if is_foreground:
                statuses[user_id] = 'online'
            else:
                statuses.setdefault(user_id, 'active')
        # Preserve presence for older clients while they are being updated.
        legacy_users = valid_sessions.filter(
            presence_organization_id=pk, presence_seen_at__gte=cutoff,
            presence_connections__isnull=True,
        ).values_list('user_id', flat=True)
        for user_id in legacy_users:
            statuses[user_id] = 'online'

        rows = OrganizationMember.objects.filter(
            organization_id=pk, user__is_active=True,
        ).filter(Q(suspended_until__isnull=True)|Q(suspended_until__lte=now))
        from .permissions import hod_grants
        if hod_grants(membership) is not None:
            rows=rows.filter(department_id=membership.department_id)
        rows=rows.values_list('user_id','last_seen_at')
        return Response({
            'workspace_id': str(pk),
            'members': [
                {'user_id': str(user_id), 'online': user_id in statuses,
                 'status': statuses.get(user_id, 'offline'),
                 'last_seen_at': seen.isoformat() if seen else None}
                for user_id, seen in rows
            ],
        }, headers={'Cache-Control': 'private, no-store'})
