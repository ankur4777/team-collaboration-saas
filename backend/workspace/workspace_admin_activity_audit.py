"""Record successful workspace administrator actions for the platform audit report."""
import logging

from django.db import DatabaseError

from .models import OrganizationMember, PlatformAuditEntry

logger = logging.getLogger(__name__)

_MUTATING_METHODS = {"POST", "PUT", "PATCH", "DELETE"}
_IGNORED_ROUTES = (
    "auth/login/",
    "auth/register/",
    "auth/logout/",
    "auth/csrf/",
)


class WorkspaceAdminActivityAuditMiddleware:
    """Append metadata-only records for successful workspace-admin API changes."""

    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        response = self.get_response(request)
        self._record(request, response)
        return response

    @staticmethod
    def _record(request, response):
        if not request.path_info.startswith("/api/"):
            return
        if request.path_info.startswith("/api/platform/"):
            return
        if request.method not in _MUTATING_METHODS or response.status_code >= 400:
            return
        user = getattr(request, "user", None)
        if not user or not user.is_authenticated or not user.is_active:
            return
        if any(request.path_info.endswith(route) for route in _IGNORED_ROUTES):
            return

        organization_id = request.session.get("active_organization_id")
        if not organization_id:
            return

        try:
            membership = OrganizationMember.objects.filter(
                organization_id=organization_id,
                user_id=user.pk,
                role=OrganizationMember.Role.ADMIN,
            ).only("organization_id").first()
            if membership is None:
                return

            route = getattr(getattr(request, "resolver_match", None), "route", "") or "unknown"
            PlatformAuditEntry.objects.create(
                organization_id=membership.organization_id,
                actor_id=user.pk,
                action="workspace_admin_activity",
                changes={
                    "actor_role": "workspace_admin",
                    "method": request.method,
                    "route": route[:240],
                    "status_code": response.status_code,
                },
            )
        except Exception:
            # Audit persistence must never turn a completed workspace action into a 500.
            logger.exception("Could not record workspace administrator activity")
