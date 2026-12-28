"""Tenant-scoped assignments; employees see only tasks assigned to them."""
import uuid
from django.db.models import Q, Case, When, Value, F, DateTimeField
from django.db import transaction
from django.utils import timezone
from django.shortcuts import get_object_or_404
from rest_framework import serializers
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.response import Response
from rest_framework.views import APIView
from .directory import is_manager, is_senior, can_assign_tasks, task_assignment_department
from .models import Department, EmployeeTask, Organization, OrganizationMember, Team, TeamMember
from .permissions import get_active_membership
from .serializers import UserSerializer
from .activity_chat import task_activity


class TaskInput(serializers.Serializer):
    title = serializers.CharField(max_length=200)
    description = serializers.CharField(max_length=4000, allow_blank=True, required=False)
    assignee_id = serializers.UUIDField(required=False)
    assignee_ids = serializers.ListField(child=serializers.UUIDField(), min_length=1, max_length=100, required=False)
    assignment_type = serializers.ChoiceField(choices=['employee', 'team', 'department'], required=False, default='employee')
    target_id = serializers.UUIDField(required=False)
    status = serializers.ChoiceField(choices=EmployeeTask.Status.choices, required=False)
    priority = serializers.ChoiceField(choices=['low', 'normal', 'high'], required=False)
    due_date = serializers.DateField(allow_null=True, required=False)


def department_employees(actor, department, *, active_only=False):
    members = OrganizationMember.objects.filter(
        organization_id=actor.organization_id, department_id=department.pk,
        role=OrganizationMember.Role.MEMBER, user__is_active=True,
    )
    if active_only:
        members = members.filter(Q(suspended_until__isnull=True) | Q(suspended_until__lte=timezone.now()))
    return members


def task_actor(request):
    actor = get_active_membership(request)
    # Serialize delegated mutations with department management changes.
    if task_assignment_department(actor) is not None:
        Organization.objects.select_for_update().get(pk=actor.organization_id)
        actor = get_active_membership(request)
    return actor


def visible_tasks(actor):
    rows = EmployeeTask.objects.filter(organization_id=actor.organization_id).select_related('assignee', 'assigned_by')
    if is_manager(actor):
        return rows
    department = task_assignment_department(actor)
    if department:
        return rows.filter(assignee_id__in=department_employees(actor, department).values('user_id'))
    if is_senior(actor):
        return rows.filter(Q(assignee_id=actor.user_id) | Q(assigned_by_id=actor.user_id))
    return rows.filter(assignee_id=actor.user_id)


def department_task_status(row, actor, department):
    return bool(department and department_employees(actor, department).filter(user_id=row.assignee_id).exists())


def can_manage_task(row, actor, department):
    if is_manager(actor) or (is_senior(actor) and row.assigned_by_id == actor.user_id):
        return True
    if not department_task_status(row, actor, department):
        return False
    if row.assignment_type == 'employee':
        return True
    # Shared assignments created elsewhere remain read/status-only. An HOD may
    # manage a self-created batch only if every recipient remains in scope.
    return row.assigned_by_id == actor.user_id and not EmployeeTask.objects.filter(
        organization_id=actor.organization_id, assignment_batch_id=row.assignment_batch_id,
    ).exclude(assignee_id__in=department_employees(actor, department).values('user_id')).exists()


def audit_hod_task(actor, department, action, target_id, **details):
    if department:
        from .department_hod import record_hod_action
        record_hod_action(actor, department, action, target_id, **details)


def task_row(row, actor):
    department = task_assignment_department(actor)
    can_manage = can_manage_task(row, actor, department)
    can_update_status = can_manage or row.assignee_id == actor.user_id or department_task_status(row, actor, department)
    return {'id': str(row.pk), 'title': row.title, 'description': row.description,
            'assignment_batch_id': str(row.assignment_batch_id), 'assignment_type': row.assignment_type,
            'assignment_target_name': row.assignment_target_name,
            'assignee': UserSerializer(row.assignee, context={'organization_id': actor.organization_id}).data, 'assigned_by': UserSerializer(row.assigned_by, context={'organization_id': actor.organization_id}).data,
            'status': row.status, 'priority': row.priority, 'due_date': row.due_date,
            'created_at': row.created_at, 'updated_at': row.updated_at, 'seen_at': row.seen_at, 'assignment_dismissed_at': row.assignment_dismissed_at,
            'seen_notification_dismissed_at': row.seen_notification_dismissed_at,
            'can_manage': can_manage, 'can_update_status': can_update_status}


def validated_changes(request, actor, partial=False):
    if set(request.data) - set(TaskInput().fields):
        raise ValidationError({'detail': 'Unsupported task field.'})
    payload = TaskInput(data=request.data, partial=partial)
    payload.is_valid(raise_exception=True)
    data = payload.validated_data
    department = task_assignment_department(actor)
    if 'assignee_id' in data:
        if department and not department_employees(actor, department, active_only=True).filter(user_id=data['assignee_id']).exists():
            raise ValidationError({'assignee_id': 'Choose an active employee in your department.'})
        if not OrganizationMember.objects.filter(organization_id=actor.organization_id, user_id=data['assignee_id'], user__is_active=True).filter(
            Q(suspended_until__isnull=True)|Q(suspended_until__lte=timezone.now())
        ).exists():
            raise ValidationError({'assignee_id': 'Choose an active employee in this workspace.'})
    if 'assignee_ids' in data:
        ids = set(data['assignee_ids'])
        if partial or 'assignee_id' in data or data.get('assignment_type', 'employee') != 'employee':
            raise ValidationError({'assignee_ids': 'Choose individual employees for a new assignment.'})
        eligible = OrganizationMember.objects.filter(organization_id=actor.organization_id, user_id__in=ids, user__is_active=True).filter(Q(suspended_until__isnull=True)|Q(suspended_until__lte=timezone.now()))
        if department:
            eligible = eligible.filter(department_id=department.pk, role=OrganizationMember.Role.MEMBER)
        if set(eligible.values_list('user_id', flat=True)) != ids:
            raise ValidationError({'assignee_ids': 'Choose active employees within your permitted scope.'})
        data['assignee_ids'] = sorted(ids, key=str)
    if partial and ('assignment_type' in data or 'target_id' in data):
        raise ValidationError({'detail': 'Change task assignments by editing the assigned employee.'})
    return data


def notify_task_change(organization_id, user_ids):
    from .notification_events import publish_notification_refresh
    recipients = set(user_ids)
    transaction.on_commit(lambda: publish_notification_refresh(organization_id, recipients))


class EmployeeTasksView(APIView):
    def get(self, request):
        actor = get_active_membership(request)
        rows = visible_tasks(actor)
        status = request.query_params.get('status', '')
        if status:
            if status not in EmployeeTask.Status.values:
                raise ValidationError({'status': 'Use todo, in_progress, or done.'})
            rows = rows.filter(status=status)
        if request.query_params.get('scope') == 'mine':
            rows = rows.filter(assignee_id=actor.user_id)
        department = task_assignment_department(actor)
        return Response({'results': [task_row(row, actor) for row in rows[:200]], 'can_assign': can_assign_tasks(actor), 'assignment_department_id': str(department.pk) if department else None, 'limit': 200})

    @transaction.atomic
    def post(self, request):
        actor = task_actor(request)
        department_scope = task_assignment_department(actor)
        if not can_assign_tasks(actor):
            raise PermissionDenied('Only authorized HODs, Seniors and company admins can assign tasks.')
        data = validated_changes(request, actor)
        assignment_type = data.pop('assignment_type', 'employee')
        target_id = data.pop('target_id', None)
        assignee_id = data.pop('assignee_id', None)
        assignee_ids = data.pop('assignee_ids', None)
        target_name = ''
        if assignment_type == 'employee':
            user_ids = assignee_ids if assignee_ids is not None else [assignee_id] if assignee_id else []
        elif assignment_type == 'team':
            team = Team.objects.filter(organization_id=actor.organization_id, pk=target_id, archived_at__isnull=True).first()
            if not team:
                raise ValidationError({'target_id': 'Choose an active team in this workspace.'})
            if department_scope and team.department_id != department_scope.pk:
                raise ValidationError({'target_id': 'Choose a team in your department.'})
            target_name = team.name
            user_ids = list(TeamMember.objects.filter(
                team=team, user__is_active=True,
                user__organization_memberships__organization_id=actor.organization_id,
            ).order_by('user_id').values_list('user_id', flat=True).distinct())
        else:
            department = Department.objects.filter(organization_id=actor.organization_id, pk=target_id).first()
            if not department:
                raise ValidationError({'target_id': 'Choose a department in this workspace.'})
            if department_scope and department.pk != department_scope.pk:
                raise ValidationError({'target_id': 'Choose your assigned department.'})
            target_name = department.name
            user_ids = list(OrganizationMember.objects.filter(
                organization_id=actor.organization_id, department=department,
                user__is_active=True,
            ).filter(Q(suspended_until__isnull=True) | Q(suspended_until__lte=timezone.now()))
             .order_by('user_id').values_list('user_id', flat=True).distinct())
        if department_scope:
            eligible = set(department_employees(actor, department_scope, active_only=True).filter(user_id__in=user_ids).values_list('user_id', flat=True))
            user_ids = [user_id for user_id in user_ids if user_id in eligible]
        if not user_ids:
            raise ValidationError({'target_id': 'This selection has no active employees to assign the task to.'})
        batch_id = uuid.uuid4()
        if data.get('status') == EmployeeTask.Status.DONE:
            data['completed_at'] = timezone.now()
        created_rows = EmployeeTask.objects.bulk_create([
            EmployeeTask(organization_id=actor.organization_id, assigned_by=request.user, assignee_id=user_id,
                         assignment_batch_id=batch_id, assignment_type=assignment_type,
                         assignment_target_name=target_name, **data)
            for user_id in user_ids
        ])
        for created in created_rows:
            task_activity(created, actor.user_id)
        audit_hod_task(actor, department_scope, 'task.created', batch_id, assignment_type=assignment_type, created_count=len(user_ids))
        notify_task_change(actor.organization_id, [actor.user_id, *user_ids])
        return Response({'created_count': len(user_ids)}, status=201)


class EmployeeTaskDetailView(APIView):
    def get(self, request, task_id):
        actor = get_active_membership(request)
        row = get_object_or_404(visible_tasks(actor), pk=task_id)
        return Response(task_row(row, actor), headers={'Cache-Control':'private, no-store'})

    @transaction.atomic
    def patch(self, request, task_id):
        actor = task_actor(request)
        department = task_assignment_department(actor)
        row = get_object_or_404(visible_tasks(actor).select_for_update(), pk=task_id)
        can_manage = can_manage_task(row, actor, department)
        can_update_status = row.assignee_id == request.user.pk or department_task_status(row, actor, department)
        if not can_manage and (not can_update_status or set(request.data) != {'status'}):
            raise PermissionDenied('Employees can update only the status of their assigned tasks.')
        recipients = {actor.user_id, row.assigned_by_id, row.assignee_id}
        data = validated_changes(request, actor, partial=True)
        if not data:
            raise ValidationError({'detail': 'Provide a task change.'})
        batch = None
        original_status = row.status
        original_assignee = row.assignee_id
        if can_manage and any(key != 'status' for key in data) and row.assignment_type in {'team', 'department'}:
            if department and 'assignee_id' in data:
                raise ValidationError({'assignee_id': 'Shared assignments cannot be reassigned as a batch.'})
            batch = EmployeeTask.objects.filter(organization_id=actor.organization_id, assignment_batch_id=row.assignment_batch_id)
            if department:
                batch = batch.filter(assignee_id__in=department_employees(actor, department).values('user_id'))
            recipients.update(batch.values_list('assignee_id', flat=True))
            now = timezone.now()
            if 'status' in data:
                data['completed_at'] = (Case(
                    When(status=EmployeeTask.Status.DONE, then=F('completed_at')),
                    default=Value(now), output_field=DateTimeField(),
                ) if data['status'] == EmployeeTask.Status.DONE else None)
            batch.update(**data, updated_at=now)
            row.refresh_from_db()
        else:
            if 'status' in data and data['status'] != row.status:
                row.completed_at = timezone.now() if data['status'] == EmployeeTask.Status.DONE else None
            for key, value in data.items():
                setattr(row, key, value)
            row.save()
        if batch is not None:
            # Each current assignee gets only their own task details.
            for changed in batch:
                task_activity(changed, actor.user_id, 'Task updated')
        elif set(request.data) == {'status'}:
            if row.status != original_status:
                task_activity(row, actor.user_id, 'Task status updated', [row.assignee_id, row.assigned_by_id])
        else:
            task_activity(row, actor.user_id, 'Task assigned' if original_assignee != row.assignee_id else 'Task updated')
        audit_hod_task(actor, department, 'task.updated', row.pk)
        notify_task_change(actor.organization_id, recipients | {row.assignee_id})
        return Response(task_row(row, actor))

    @transaction.atomic
    def delete(self, request, task_id):
        actor = task_actor(request)
        department = task_assignment_department(actor)
        row = get_object_or_404(visible_tasks(actor).select_for_update(), pk=task_id)
        if not can_manage_task(row, actor, department):
            raise PermissionDenied('You cannot delete this assignment.')
        recipients = {actor.user_id, row.assigned_by_id, row.assignee_id}
        audit_hod_task(actor, department, 'task.deleted', row.pk)
        if row.assignment_type in {'team', 'department'}:
            batch = EmployeeTask.objects.filter(organization_id=actor.organization_id, assignment_batch_id=row.assignment_batch_id)
            if department:
                batch = batch.filter(assignee_id__in=department_employees(actor, department).values('user_id'))
            recipients.update(batch.values_list('assignee_id', flat=True))
            for removed in batch:
                task_activity(removed, actor.user_id, 'Task removed')
            batch.delete()
        else:
            task_activity(row, actor.user_id, 'Task removed')
            row.delete()
        notify_task_change(actor.organization_id, recipients)
        return Response(status=204)



class EmployeeTaskSeenView(APIView):
    @transaction.atomic
    def post(self, request, task_id):
        actor = get_active_membership(request)
        row = get_object_or_404(
            EmployeeTask.objects.filter(
                organization_id=actor.organization_id,
                assignee_id=request.user.pk,
            ).select_for_update(),
            pk=task_id,
        )
        if row.seen_at is None:
            row.seen_at = timezone.now()
            row.save(update_fields=['seen_at'])
            notify_task_change(actor.organization_id, [row.assigned_by_id, row.assignee_id])
        return Response({'task_id': str(row.pk), 'seen_at': row.seen_at})


class EmployeeTaskNotificationDismissView(APIView):
    @transaction.atomic
    def post(self, request, task_id):
        actor = get_active_membership(request)
        row = get_object_or_404(
            EmployeeTask.objects.filter(organization_id=actor.organization_id).select_for_update(),
            pk=task_id,
        )
        kind = request.data.get('kind')
        if kind == 'assigned':
            if row.assignee_id != request.user.pk:
                raise PermissionDenied('Only the task assignee can dismiss this alert.')
            field = 'assignment_dismissed_at'
        elif kind == 'viewed':
            if row.assigned_by_id != request.user.pk:
                raise PermissionDenied('Only the task assigner can dismiss this alert.')
            field = 'seen_notification_dismissed_at'
        else:
            raise ValidationError({'kind': 'Use assigned or viewed.'})
        if getattr(row, field) is None:
            setattr(row, field, timezone.now())
            row.save(update_fields=[field])
            notify_task_change(actor.organization_id, [actor.user_id])
        return Response({'task_id': str(row.pk), 'kind': kind, 'dismissed_at': getattr(row, field)})
