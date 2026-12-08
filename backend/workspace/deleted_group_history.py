"""Role-filtered read-only access to deleted conversation snapshots."""
from rest_framework.exceptions import PermissionDenied
from rest_framework.response import Response
from rest_framework.views import APIView

from .models import DeletedGroupHistory, OrganizationMember
from .permissions import get_active_membership
from .platform_admin import PlatformView


def history_row(row):
    return {
        'id': str(row.pk), 'kind': row.kind, 'workspace_id': str(row.organization_id),
        'workspace': row.organization.name, 'group_title': row.group_title,
        'group_created_at': row.group_created_at.isoformat(),
        'deleted_at': row.deleted_at.isoformat(),
        'deleted_by': row.deleted_by_name, 'deleted_by_email': row.deleted_by_email,
        'deleted_by_role': row.deleted_by_role,
        'participants': row.participants, 'messages': row.messages,
    }


class WorkspaceDeletedGroupsView(APIView):
    """Workspace admins can see employee-deleted conversations, never admin deletions."""
    def get(self, request):
        membership = get_active_membership(request)
        if membership.role != OrganizationMember.Role.ADMIN:
            raise PermissionDenied('Only workspace admins can view deleted group history.')
        rows = DeletedGroupHistory.objects.filter(
            organization_id=membership.organization_id,
        ).exclude(
            deleted_by_role=OrganizationMember.Role.ADMIN,
        ).select_related('organization')[:500]
        return Response({'items': [history_row(row) for row in rows]})


class PlatformDeletedGroupsView(PlatformView):
    """Platform admins can audit deleted conversations across all workspaces."""
    def get(self, request):
        rows = DeletedGroupHistory.objects.select_related('organization')[:1000]
        return Response({'items': [history_row(row) for row in rows]})
