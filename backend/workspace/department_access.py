"""Enforce department-head isolation and delegated employee module switches."""
import re
from django.http import JsonResponse
from .models import OrganizationMember

# Only existing workspace features are controlled. A switch cannot grant
# administrative privileges or override a company subscription.
ROUTES = {
    'tasks': ('tasks',), 'chats': ('chats',), 'teams': ('chats',),
    'channels': ('chats',), 'channel-notifications': ('chats',),
    'files': ('files',), 'reports': ('reports',), 'meetings': ('meetings', 'calendar'),
    'chat-directory': ('employees', 'chats', 'tasks', 'meetings', 'calendar'),
}


def active_member(user_id, organization_id):
    if not user_id or not organization_id:
        return None
    return OrganizationMember.objects.select_related('user').filter(
        user_id=user_id, organization_id=organization_id, organization__deleted_at__isnull=True,
    ).first()


def is_head(member):
    from .department_hod import head_department
    return bool(member and head_department(member))


def module_route_allowed(member, path, method='GET'):
    overrides = member.department_module_overrides or {}
    if not any(value is False for value in overrides.values()):
        return True
    parts = path.strip('/').split('/')
    first = parts[0] if parts else ''
    if first in ('auth', 'overview'):
        return True
    features = ROUTES.get(first)
    if first == 'meetings' and (method != 'GET' or '/call' in path):
        features = ('meetings',)
    if not features:
        return False
    return any(overrides.get(feature, True) for feature in features)


_UUID = r'[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}'


def head_call_access(member):
    from .permissions import member_feature_allowed
    return member_feature_allowed(member, 'chats') and member_feature_allowed(member, 'meetings')


def head_call_route(path, method):
    # Each call view independently checks participation and department visibility.
    routes = (
        (r'chats/calls/incoming/', ('GET',)),
        (rf'chats/calls/{_UUID}/', ('GET', 'POST')),
        (rf'chats/calls/{_UUID}/participants/', ('GET', 'POST')),
        (rf'chats/{_UUID}/calls/', ('GET', 'POST')),
        (rf'meetings/{_UUID}/call/', ('GET',)),
        (rf'meetings/{_UUID}/call/end/', ('POST',)),
        (r'call-push-subscription/', ('GET', 'POST', 'DELETE')),
    )
    return any(method in methods and re.fullmatch(pattern, path) for pattern, methods in routes)


def head_employee_route_allowed(member, path, method):
    """Allow ordinary employee endpoints, not company administration.

    The endpoint still enforces the company subscription, participant/object
    permissions and HOD department scope. Delegated writes stay under /hod/.
    """
    from .permissions import member_feature_allowed
    first = path.strip('/').split('/')[0]
    if path.startswith(('auth/', 'hod/')) or path == 'overview/':
        return True
    # Shared account and workspace-shell infrastructure. Views enforce tenant
    # membership and distinguish account preferences from admin settings.
    if path == 'notification-preferences/' and method in ('GET', 'PATCH'):
        return True
    if path == 'organization-theme/' and method == 'GET':
        return True
    if path == 'organizations/' and method == 'GET':
        return True
    if re.fullmatch(rf'organizations/{_UUID}/(activate|presence)/', path) and method == 'POST':
        return True
    if re.fullmatch(rf'organizations/{_UUID}/members/', path) and method == 'GET':
        return True
    if re.fullmatch(rf'workspace-announcements/{_UUID}/', path) and method == 'GET':
        return True
    if first == 'chat-directory':
        return path == 'chat-directory/' and method == 'GET' and member_feature_allowed(
            member, 'employees', 'chats', 'tasks', 'meetings', 'calendar', 'invitations')
    if first == 'chats':
        if not member_feature_allowed(member, 'chats'):
            return False
        if '/calls/' in path:
            return head_call_access(member) and head_call_route(path, method)
        return True
    if first == 'tasks':
        return member_feature_allowed(member, 'tasks')
    if first == 'meetings':
        if '/call' in path or method != 'GET':
            return member_feature_allowed(member, 'meetings')
        return member_feature_allowed(member, 'meetings', 'calendar')
    if first == 'files':
        return member_feature_allowed(member, 'files')
    if first == 'search':
        return member_feature_allowed(member, 'chats')
    if first == 'attachments':
        return method == 'GET' and member_feature_allowed(member, 'chats')
    if first == 'mentions':
        return member_feature_allowed(member, 'chats')
    if first == 'messages' and path.startswith('messages/forward/'):
        # Forwarding views independently validate both source and destination.
        return True
    if path == 'call-push-subscription/':
        return head_call_access(member) and head_call_route(path, method)
    return False


def request_allowed(member, path, method):
    if not member:
        return True
    # Customer support is a personal account service, not a delegated
    # department module. The support views enforce tenant and requester scope.
    # Never exempt provider/platform support endpoints.
    if method in ('GET', 'POST') and (path == 'support/' or re.fullmatch(rf'support/{_UUID}/', path)):
        return True
    # Branding is shared workspace-shell infrastructure, not a department
    # module. Read-only access must survive HOD grants and employee overrides.
    # The branding views still validate membership, company identity and
    # suspension. No write or platform endpoint is exempted.
    if method in ('GET', 'HEAD') and (
        path in ('organization/branding/', 'organization/branding/logo/')
        or re.fullmatch(rf'organization/{_UUID}/branding/logo/', path)
    ):
        return True
    if is_head(member):
        return head_employee_route_allowed(member, path, method)
    if member.role == OrganizationMember.Role.ADMIN:
        return True
    return module_route_allowed(member, path, method)


class DepartmentAccessMiddleware:
    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        path = request.path_info
        if path.startswith('/api/') and not path.startswith('/api/auth/') and request.user.is_authenticated:
            member = active_member(request.user.pk, request.session.get('active_organization_id'))
            if not request_allowed(member, path.removeprefix('/api/'), request.method):
                return JsonResponse({'detail': 'This feature is unavailable for your department account.'}, status=403)
        return self.get_response(request)


def socket_allowed(scope):
    user = scope.get('user')
    if not user or not user.is_authenticated:
        return False
    member = active_member(user.pk, scope.get('session', {}).get('active_organization_id'))
    if not member:
        return False
    if is_head(member):
        from .permissions import member_feature_allowed
        path = scope.get('path', '')
        if re.fullmatch(rf'/ws/chats/{_UUID}/', path):
            # PrivateChatConsumer rechecks membership, participant status,
            # department visibility and grants at connection and message time.
            return member_feature_allowed(member, 'chats')
        if path == '/ws/notifications/':
            # NotificationConsumer sends invalidation only, not private content.
            return True
        match = re.fullmatch(rf'/ws/meetings/({_UUID})/call/', path)
        if not match or not member_feature_allowed(member, 'meetings'):
            return False
        from .meeting_calls import socket_allowed as call_socket_allowed
        return call_socket_allowed(scope, match.group(1))
    if member.role == OrganizationMember.Role.ADMIN:
        return True
    path = scope.get('path', '').strip('/').removeprefix('ws/')
    first = path.split('/')[0]
    route = {'chats': 'chats/', 'channels': 'channels/', 'meetings': 'meetings/',
             'notifications': 'notifications/'}.get(first, '')
    return module_route_allowed(member, route) if route else False


class DepartmentSocketAccess:
    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        from channels.db import database_sync_to_async
        if not await database_sync_to_async(socket_allowed)(scope):
            await send({'type': 'websocket.close', 'code': 4403})
            return
        await self.app(scope, receive, send)
