"""Enforce department-head isolation and delegated employee module switches."""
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


def request_allowed(member, path, method):
    if not member:
        return True
    if is_head(member):
        return path.startswith(('auth/', 'hod/', 'messages/forward/')) or path == 'overview/'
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
    if not member or is_head(member):
        return False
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
