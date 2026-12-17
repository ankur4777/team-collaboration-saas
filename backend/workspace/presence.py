"""Workspace-scoped presence estimates from recent foreground app heartbeats.

The timestamp belongs to a membership, not the global user or a device.
No IP addresses, page history, or other activity details are exposed.
"""
from datetime import timedelta
from django.db.models import Q
from django.utils import timezone
from rest_framework.exceptions import PermissionDenied
from rest_framework.response import Response
from rest_framework.views import APIView
from django.contrib.sessions.models import Session
from .models import AccountSession, OrganizationMember
from .device_sessions import register_activity
from .permissions import get_active_membership

ONLINE_WINDOW_SECONDS = 90


class WorkspacePresenceView(APIView):
    def post(self, request, pk):
        membership = get_active_membership(request)
        if membership.organization_id != pk:
            raise PermissionDenied('Not the active organization')
        now = timezone.now()
        # Never accept a client-provided user ID or timestamp. The update
        # remains scoped even if another tab changes the active workspace.
        OrganizationMember.objects.filter(
            pk=membership.pk, organization_id=pk, user=request.user,
        ).filter(Q(last_seen_at__isnull=True) | Q(last_seen_at__lt=now)).update(last_seen_at=now)
        register_activity(request)
        AccountSession.objects.filter(user=request.user,session_key=request.session.session_key,revoked_at__isnull=True).update(presence_organization_id=pk,presence_seen_at=now)
        cutoff = now - timedelta(seconds=ONLINE_WINDOW_SECONDS)
        online = set(AccountSession.objects.filter(presence_organization_id=pk,presence_seen_at__gte=cutoff,revoked_at__isnull=True,session_key__in=Session.objects.filter(expire_date__gt=now).values('session_key')).values_list('user_id',flat=True))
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
                {'user_id': str(user_id), 'online': user_id in online,
                 'last_seen_at': seen.isoformat() if seen else None}
                for user_id, seen in rows
            ],
        }, headers={'Cache-Control': 'private, no-store'})
