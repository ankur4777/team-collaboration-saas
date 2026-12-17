from rest_framework.exceptions import PermissionDenied
from django.db.models import Q
from django.utils import timezone
from .models import OrganizationMember, TeamMember, Channel, PrivateChannelMember
from .license_access import enabled_modules, workspace_license, route_modules, require_module


def hod_grants(member):
    from .department_hod import head_department, effective_modules
    head = head_department(member)
    return set(effective_modules(head)) if head else None


def member_feature_allowed(member, *features):
    grants = hod_grants(member)
    overrides = member.department_module_overrides or {}
    return any(overrides.get(feature, True) and (grants is None or feature in grants) for feature in features)


def require_hod_route(member, path, method):
    path = path.removeprefix('/api/').strip('/')
    first = path.split('/')[0]
    features = {'chats':('chats',),'tasks':('tasks',),'files':('files',),'reports':('reports',),
                'search':('chats',),'teams':('teams',),'channels':('teams',),'channel-notifications':('teams',),
                'mail':('email',),'chat-directory':('employees','tasks','chats','meetings','calendar','invitations'),
                'departments':('employees',)}.get(first)
    if first == 'meetings':
        features = ('meetings',) if method != 'GET' or '/call' in path else ('meetings','calendar')
    if features and not member_feature_allowed(member,*features):
        raise PermissionDenied('This HOD feature has been disabled.',code='module_disabled')
    if first == 'chats' and '/calls' in path and not member_feature_allowed(member,'meetings'):
        raise PermissionDenied('HOD calling access has been disabled.',code='module_disabled')


def get_active_membership(request):
    active_id = request.session.get('active_organization_id')
    membership = (OrganizationMember.objects.select_related('organization')
                  .filter(organization_id=active_id, user=request.user,organization__deleted_at__isnull=True).first()) if active_id else None
    if membership is None:
        raise PermissionDenied('Choose an organization you belong to')
    if membership.suspended_until and membership.suspended_until > timezone.now():
        raise PermissionDenied(
            f'Your access to this workspace is temporarily inactive until '
            f'{membership.suspended_until.isoformat()}. Contact a workspace administrator.'
        )
    license_row = workspace_license(membership.organization_id)
    required = route_modules(request.path_info)
    if required and not enabled_modules(license_row).intersection(required):
        raise PermissionDenied('This module is not included in your company subscription.', code='module_disabled')
    require_hod_route(membership, request.path_info, request.method)
    return membership


def require_team_access(request, team, *, manage=False):
    member = get_active_membership(request)
    require_module(member.organization_id, 'teams')
    if not member_feature_allowed(member,'teams'):
        raise PermissionDenied('HOD team access is disabled.',code='module_disabled')
    if team.organization_id != member.organization_id:
        raise PermissionDenied('No access to this team')
    team_member = TeamMember.objects.filter(team=team, user=request.user).first()
    if not team_member:
        raise PermissionDenied('No access to this team')
    if manage and team_member.role != TeamMember.Role.OWNER and member.role not in (
        OrganizationMember.Role.ADMIN,
    ):
        raise PermissionDenied('Only team owners and organization administrators can manage this team')
    return team_member


def channel_access_filter(user_id):
    return Q(is_private=False) | Q(private_members__team_member__user_id=user_id)


def channel_joined_at(channel, user_id):
    member = TeamMember.objects.filter(team_id=channel.team_id, user_id=user_id).first()
    if not member:
        raise PermissionDenied('No access to this channel')
    if not channel.is_private:
        return member.joined_at
    private = PrivateChannelMember.objects.filter(channel=channel, team_member=member).first()
    if not private:
        raise PermissionDenied('No access to this private channel')
    return max(member.joined_at, private.joined_at)


def channel_team_members(channel):
    rows = TeamMember.objects.filter(team_id=channel.team_id)
    if channel.is_private:
        rows = rows.filter(private_channel_memberships__channel=channel)
    return rows


def require_channel_access(request, channel_id, *, write=False):
    channel = Channel.objects.select_related('team').filter(id=channel_id).first()
    if not channel:
        from rest_framework.exceptions import NotFound
        raise NotFound('Channel not found')
    require_team_access(request, channel.team)
    channel_joined_at(channel, request.user.pk)
    if write:
        require_channel_writable(channel)
    return channel


def require_channel_writable(channel):
    if channel.archived_at or channel.team.archived_at:
        raise PermissionDenied('This channel is archived and read-only. Restore it to make changes.')
