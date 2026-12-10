"""Tenant-scoped assignments; employees see only tasks assigned to them."""
import uuid
from django.db.models import Q
from django.db import transaction
from django.utils import timezone
from django.shortcuts import get_object_or_404
from rest_framework import serializers
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.response import Response
from rest_framework.views import APIView
from .directory import is_manager, is_senior
from .models import Department, EmployeeTask, OrganizationMember, Team, TeamMember
from .permissions import get_active_membership
from .serializers import UserSerializer


class TaskInput(serializers.Serializer):
    title = serializers.CharField(max_length=200)
    description = serializers.CharField(max_length=4000, allow_blank=True, required=False)
    assignee_id = serializers.UUIDField(required=False)
    assignment_type = serializers.ChoiceField(choices=['employee', 'team', 'department'], required=False, default='employee')
    target_id = serializers.UUIDField(required=False)
    status = serializers.ChoiceField(choices=EmployeeTask.Status.choices, required=False)
    priority = serializers.ChoiceField(choices=['low', 'normal', 'high'], required=False)
    due_date = serializers.DateField(allow_null=True, required=False)


def visible_tasks(actor):
    rows = EmployeeTask.objects.filter(organization_id=actor.organization_id).select_related('assignee', 'assigned_by')
    if is_manager(actor):
        return rows
    if actor.is_senior:
        return rows.filter(Q(assignee_id=actor.user_id) | Q(assigned_by_id=actor.user_id))
    return rows.filter(assignee_id=actor.user_id)


def task_row(row, actor):
    can_manage = is_manager(actor) or (is_senior(actor) and row.assigned_by_id == actor.user_id)
    return {'id': str(row.pk), 'title': row.title, 'description': row.description,
            'assignment_batch_id': str(row.assignment_batch_id), 'assignment_type': row.assignment_type,
            'assignment_target_name': row.assignment_target_name,
            'assignee': UserSerializer(row.assignee, context={'organization_id': actor.organization_id}).data, 'assigned_by': UserSerializer(row.assigned_by, context={'organization_id': actor.organization_id}).data,
            'status': row.status, 'priority': row.priority, 'due_date': row.due_date,
            'created_at': row.created_at, 'updated_at': row.updated_at, 'seen_at': row.seen_at, 'assignment_dismissed_at': row.assignment_dismissed_at,
            'seen_notification_dismissed_at': row.seen_notification_dismissed_at,
            'can_manage': can_manage, 'can_update_status': can_manage or row.assignee_id == actor.user_id}


def validated_changes(request, actor, partial=False):
    if set(request.data) - set(TaskInput().fields):
        raise ValidationError({'detail': 'Unsupported task field.'})
    payload = TaskInput(data=request.data, partial=partial)
    payload.is_valid(raise_exception=True)
    data = payload.validated_data
    if 'assignee_id' in data:
        if not OrganizationMember.objects.filter(organization_id=actor.organization_id, user_id=data['assignee_id'], user__is_active=True).filter(
            Q(suspended_until__isnull=True)|Q(suspended_until__lte=timezone.now())
        ).exists():
            raise ValidationError({'assignee_id': 'Choose an active employee in this workspace.'})
    if partial and ('assignment_type' in data or 'target_id' in data):
        raise ValidationError({'detail': 'Change task assignments by editing the assigned employee.'})
    return data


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
        return Response({'results': [task_row(row, actor) for row in rows[:200]], 'can_assign': is_senior(actor), 'limit': 200})

    def post(self, request):
        actor = get_active_membership(request)
        if not is_senior(actor):
            raise PermissionDenied('Only Seniors and company admins can assign tasks.')
        data = validated_changes(request, actor)
        assignment_type = data.pop('assignment_type', 'employee')
        target_id = data.pop('target_id', None)
        assignee_id = data.pop('assignee_id', None)
        target_name = ''
        if assignment_type == 'employee':
            user_ids = [assignee_id] if assignee_id else []
        elif assignment_type == 'team':
            team = Team.objects.filter(organization_id=actor.organization_id, pk=target_id, archived_at__isnull=True).first()
            if not team:
                raise ValidationError({'target_id': 'Choose an active team in this workspace.'})
            target_name = team.name
            user_ids = list(TeamMember.objects.filter(
                team=team, user__is_active=True,
                user__organization_memberships__organization_id=actor.organization_id,
            ).order_by('user_id').values_list('user_id', flat=True).distinct())
        else:
            department = Department.objects.filter(organization_id=actor.organization_id, pk=target_id).first()
            if not department:
                raise ValidationError({'target_id': 'Choose a department in this workspace.'})
            target_name = department.name
            user_ids = list(TeamMember.objects.filter(
                team__organization_id=actor.organization_id, team__department=department,
                team__archived_at__isnull=True, user__is_active=True,
                user__organization_memberships__organization_id=actor.organization_id,
            ).order_by('joined_at').values_list('user_id', flat=True).distinct())
        if not user_ids:
            raise ValidationError({'target_id': 'This selection has no active employees to assign the task to.'})
        batch_id = uuid.uuid4()
        EmployeeTask.objects.bulk_create([
            EmployeeTask(organization_id=actor.organization_id, assigned_by=request.user, assignee_id=user_id,
                         assignment_batch_id=batch_id, assignment_type=assignment_type,
                         assignment_target_name=target_name, **data)
            for user_id in user_ids
        ])
        return Response({'created_count': len(user_ids)}, status=201)


class EmployeeTaskDetailView(APIView):
    @transaction.atomic
    def patch(self, request, task_id):
        actor = get_active_membership(request)
        row = get_object_or_404(visible_tasks(actor).select_for_update(), pk=task_id)
        can_manage = task_row(row, actor)['can_manage']
        if not can_manage and (row.assignee_id != request.user.pk or set(request.data) != {'status'}):
            raise PermissionDenied('Employees can update only the status of their assigned tasks.')
        data = validated_changes(request, actor, partial=True)
        if not data:
            raise ValidationError({'detail': 'Provide a task change.'})
        if can_manage and any(key != 'status' for key in data) and row.assignment_type in {'team', 'department'}:
            EmployeeTask.objects.filter(
                organization_id=actor.organization_id, assignment_batch_id=row.assignment_batch_id
            ).update(**data, updated_at=timezone.now())
            row.refresh_from_db()
        else:
            for key, value in data.items():
                setattr(row, key, value)
            row.save()
        return Response(task_row(row, actor))

    @transaction.atomic
    def delete(self, request, task_id):
        actor = get_active_membership(request)
        row = get_object_or_404(visible_tasks(actor).select_for_update(), pk=task_id)
        if not task_row(row, actor)['can_manage']:
            raise PermissionDenied('Only the assigning Senior, a company admin can delete this task.')
        if row.assignment_type in {'team', 'department'}:
            EmployeeTask.objects.filter(
                organization_id=actor.organization_id, assignment_batch_id=row.assignment_batch_id
            ).delete()
        else:
            row.delete()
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
        return Response({'task_id': str(row.pk), 'kind': kind, 'dismissed_at': getattr(row, field)})
