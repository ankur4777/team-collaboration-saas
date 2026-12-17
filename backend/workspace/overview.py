"""Small, workspace-scoped summaries for the role dashboards."""
from django.db.models import Count, F, Q
from django.utils import timezone
from rest_framework.response import Response
from rest_framework.views import APIView

from .employee_tasks import task_row, visible_tasks
from .license_access import module_allowed
from .models import Department, EmployeeTask, OrganizationMember
from .permissions import get_active_membership


class WorkspaceOverviewView(APIView):
    def get(self, request):
        actor = get_active_membership(request)
        admin = actor.role == OrganizationMember.Role.ADMIN
        from .permissions import member_feature_allowed
        chats_enabled = module_allowed(actor.organization_id, 'chats') and member_feature_allowed(actor, 'tasks')
        tasks = visible_tasks(actor) if chats_enabled else EmployeeTask.objects.none()
        if not admin:
            tasks = tasks.filter(assignee_id=actor.user_id)

        open_tasks = tasks.exclude(status=EmployeeTask.Status.DONE)
        counts = tasks.aggregate(open=Count('pk', filter=~Q(status=EmployeeTask.Status.DONE)))
        preview = open_tasks.order_by(F('due_date').asc(nulls_last=True), '-created_at', 'pk')[:5]
        result = {
            'open_tasks': counts['open'],
            'tasks': [task_row(row, actor) for row in preview],
        }
        if admin:
            members = list(OrganizationMember.objects.filter(organization_id=actor.organization_id)
                           .values('user_id', 'user__is_active', 'suspended_until', 'department_id'))
            now = timezone.now()
            result['active_employees'] = sum(
                bool(m['user__is_active'] and (not m['suspended_until'] or m['suspended_until'] <= now))
                for m in members
            )
            department_by_user = {m['user_id']: m['department_id'] for m in members}
            departments = {
                d.pk: {'id': str(d.pk), 'name': d.name, 'employees': 0, 'open_tasks': 0, 'total_tasks': 0}
                for d in Department.objects.filter(organization_id=actor.organization_id).order_by('name')
            }
            for member in members:
                if member['department_id'] in departments:
                    departments[member['department_id']]['employees'] += 1
            for row in tasks.order_by().values('assignee_id', 'status').annotate(total=Count('pk')):
                department = departments.get(department_by_user.get(row['assignee_id']))
                if department:
                    department['total_tasks'] += row['total']
                    if row['status'] != EmployeeTask.Status.DONE:
                        department['open_tasks'] += row['total']
            result['departments'] = list(departments.values()) if chats_enabled else []
        return Response(result)
