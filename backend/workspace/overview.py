"""Small, workspace-scoped summaries for the role dashboards."""
from datetime import timedelta
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError
from django.db.models import Count, F, Q
from django.db.models.functions import TruncDate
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
        if not admin:
            try:
                zone = ZoneInfo(request.query_params.get('tz', 'UTC'))
            except (ValueError, ZoneInfoNotFoundError):
                zone = ZoneInfo('UTC')
            today = timezone.localdate(timezone=zone)
            week_start = today - timedelta(days=today.weekday())
            week_end = week_start + timedelta(days=7)
            if chats_enabled:
                done = Q(status=EmployeeTask.Status.DONE)
                overdue = ~done & Q(due_date__lt=today)
                stats = tasks.aggregate(
                    total=Count('pk'), completed=Count('pk', filter=done),
                    overdue=Count('pk', filter=overdue),
                    pending=Count('pk', filter=~done & (Q(due_date__gte=today) | Q(due_date__isnull=True))),
                    undated_completed=Count('pk', filter=done & Q(completed_at__isnull=True)),
                )
                daily = dict(tasks.filter(status=EmployeeTask.Status.DONE, completed_at__isnull=False)
                    .annotate(day=TruncDate('completed_at', tzinfo=zone))
                    .filter(day__gte=week_start, day__lt=week_end)
                    .order_by().values('day').annotate(total=Count('pk')).values_list('day', 'total'))
                result['task_stats'] = stats
                result['weekly_completed'] = [
                    {'date': (week_start + timedelta(days=i)).isoformat(),
                     'count': daily.get(week_start + timedelta(days=i), 0)}
                    for i in range(7)
                ]
                result['deadline_tasks'] = list(open_tasks.filter(due_date__isnull=False)
                    .order_by('due_date', 'pk').values('id', 'title', 'due_date')[:5])
                result['recent_assignments'] = list(tasks.order_by('-created_at', '-pk')
                    .values('id', 'title', 'created_at')[:5])
            if module_allowed(actor.organization_id, 'files') and member_feature_allowed(actor, 'files'):
                from .shared_files import visible_files
                from .serializers import UserSerializer
                files = visible_files(actor)
                result['shared_file_count'] = files.count()
                result['recent_files'] = [
                    {'id': str(row.pk), 'name': row.original_name, 'created_at': row.created_at,
                     'uploaded_by': row.uploaded_by.full_name,
                     'uploader': UserSerializer(row.uploaded_by, context={'organization_id': actor.organization_id}).data}
                    for row in files.select_related('uploaded_by').order_by('-created_at', '-pk')[:5]
                ]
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
        return Response(result, headers={'Cache-Control': 'private, no-store'})
