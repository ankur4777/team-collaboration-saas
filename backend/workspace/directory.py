"""Workspace employee hierarchy and explicitly assigned Senior capabilities."""
from uuid import UUID
from django.db import IntegrityError, transaction
from django.db.models import Q
from django.utils import timezone
from django.shortcuts import get_object_or_404
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.response import Response
from rest_framework.views import APIView
from .models import Department, OrganizationMember, Team, TeamMember
from .permissions import get_active_membership


def is_manager(member):
    return member.role == OrganizationMember.Role.ADMIN


def is_senior(member):
    from .permissions import hod_grants
    return is_manager(member) or (member.is_senior and hod_grants(member) is None)


def task_assignment_department(member):
    """Current department for a delegated HOD task manager (never a Senior grant)."""
    from .department_hod import head_department
    from .permissions import member_feature_allowed
    department = head_department(member)
    return department if department and member_feature_allowed(member, 'tasks') else None


def can_assign_tasks(member):
    return is_senior(member) or task_assignment_department(member) is not None


def can_delete_group(member, chat):
    if chat.kind != 'group' or chat.organization_id != member.organization_id:
        return False
    if is_manager(member):
        return True
    from .department_hod import head_department
    from .permissions import member_feature_allowed
    department = head_department(member)
    if department is not None:
        return chat.department_id == department.pk and member_feature_allowed(member, 'chats')
    # Department groups are administered only by their current HOD or the
    # company admin, even if a former HOD is still recorded as the creator.
    return chat.department_id is None and chat.created_by_id == member.user_id


def uuid_value(value, field):
    try:
        return UUID(str(value))
    except (TypeError, ValueError, AttributeError):
        raise ValidationError({field: 'Choose a valid workspace record.'})


def member_row(member):
    # A designation is plain display text. Never expose email/credential-like values
    # that may have been accidentally written into this field.
    designation = str(member.job_title or '').strip()
    if '@' in designation:
        designation = ''
    from .designations import hod_department_name
    from .serializers import workspace_avatar_url
    return {'id': str(member.pk), 'role': member.role, 'job_title': designation,
            'position_rank': member.position_rank, 'is_senior': member.is_senior,
            'department_id': str(member.department_id) if member.department_id else None,
            'suspended_until': member.suspended_until.isoformat() if member.suspended_until else None,
            'user': {'id': str(member.user_id), 'full_name': member.user.full_name, 'email': member.user.email,
                     'job_title': designation or ('Admin' if member.role == OrganizationMember.Role.ADMIN else ''),
                     'hod_department': hod_department_name(member),
                     'workspace_role': 'admin' if member.role == OrganizationMember.Role.ADMIN else 'senior' if member.is_senior else 'member',
                     'avatar_url': workspace_avatar_url(member.user, member.organization_id)}}


class ChatDirectoryView(APIView):
    def get(self, request):
        actor = get_active_membership(request)
        if request.query_params.get('purpose') == 'direct_chat':
            from .license_access import require_module
            from .permissions import member_feature_allowed
            require_module(actor.organization_id, 'chats')
            if not member_feature_allowed(actor, 'chats'):
                raise PermissionDenied('Chat access is disabled.', code='module_disabled')
            query = request.query_params.get('q', '').strip()
            if not 1 <= len(query) <= 100:
                raise ValidationError({'q': 'Search text must be 1–100 characters'})
            # Contact lookup only; HOD management scope is unchanged.
            candidates = OrganizationMember.objects.filter(
                organization_id=actor.organization_id, user__is_active=True,
            ).exclude(user_id=request.user.pk).filter(
                Q(suspended_until__isnull=True) | Q(suspended_until__lte=timezone.now()),
            ).filter(Q(user__full_name__icontains=query) | Q(user__email__icontains=query))
            people = []
            for member in candidates.select_related('user', 'department').order_by('user__full_name', 'id'):
                person = member_row(member)['user']
                person['department'] = member.department.name if member.department_id else ''
                people.append(person)
            return Response({'people': people}, headers={'Cache-Control': 'private, no-store'})
        from .permissions import hod_grants
        hod = hod_grants(actor) is not None
        candidates = OrganizationMember.objects.filter(organization_id=actor.organization_id, user__is_active=True)
        if hod:
            candidates = candidates.filter(department_id=actor.department_id)
        members = list(candidates.select_related('user').order_by('position_rank', 'user__full_name', 'id'))
        rows = {member.user_id: member_row(member) for member in members}
        teams = []
        team_rows = Team.objects.filter(organization_id=actor.organization_id, archived_at__isnull=True)
        if hod:
            team_rows = team_rows.filter(department_id=actor.department_id)
        for team in team_rows.prefetch_related('members').order_by('name'):
            ids = {link.user_id for link in team.members.all()}
            teams.append({'id': str(team.pk), 'name': team.name,
                          'department_id': str(team.department_id) if team.department_id else None,
                          'members': [rows[member.user_id] for member in members if member.user_id in ids]})
        from .department_hod import head_department
        departments = []
        department_rows = Department.objects.filter(organization_id=actor.organization_id)
        if hod:
            department_rows = department_rows.filter(pk=actor.department_id)
        for department in department_rows.select_related('head_member__user'):
            head = department.head_member
            linked = bool(head and head_department(head))
            departments.append({'id': str(department.pk), 'name': department.name,
                                'head_name': head.user.full_name if linked else (department.head_name if not head else ''),
                                'head_member_id': str(head.pk) if linked else None})
        from .department_hod import head_department, effective_modules
        from .license_access import access_allowed
        from .permissions import member_feature_allowed
        head = head_department(actor) if hod else None
        hod_can_create = bool(head and access_allowed(actor.organization_id)
                              and 'chats' in effective_modules(head)
                              and member_feature_allowed(actor, 'chats'))
        return Response({'departments': departments,
                         'teams': teams, 'members': list(rows.values()),
                         'can_manage': is_manager(actor), 'can_create_groups': is_senior(actor) or hod_can_create, 'can_assign_tasks': can_assign_tasks(actor)}, headers={'Cache-Control': 'private, no-store'})


def department_head_name(value):
    if not isinstance(value, str) or len(value.strip()) > 150:
        raise ValidationError({'head_name': 'Enter a head of department name up to 150 characters.'})
    return value.strip()


class DepartmentsView(APIView):
    def post(self, request):
        actor = get_active_membership(request)
        if not is_manager(actor):
            raise PermissionDenied('Only company admins can create departments.')
        name = request.data.get('name')
        if not isinstance(name, str) or not 1 <= len(name.strip()) <= 120:
            raise ValidationError({'name': 'Enter a department name up to 120 characters.'})
        head_name = department_head_name(request.data.get('head_name', ''))
        member_ids = request.data.get('member_ids', [])
        if not isinstance(member_ids, list):
            raise ValidationError({'member_ids': 'Choose a list of unassigned workspace members.'})
        member_ids = list(dict.fromkeys(str(uuid_value(value, 'member_ids')) for value in member_ids))
        try:
            with transaction.atomic():
                if Department.objects.filter(organization_id=actor.organization_id, name__iexact=name.strip()).exists():
                    raise ValidationError({'name': 'This department already exists.'})
                row = Department.objects.create(organization_id=actor.organization_id, name=name.strip(), head_name=head_name)
                candidates = list(OrganizationMember.objects.select_for_update().filter(
                    organization_id=actor.organization_id,
                    user_id__in=member_ids,
                    user__is_active=True,
                    department__isnull=True,
                ))
                assigned_by_team = set(TeamMember.objects.filter(
                    user_id__in=member_ids,
                    team__organization_id=actor.organization_id,
                    team__department__isnull=False,
                ).values_list('user_id', flat=True))
                if len(candidates) != len(member_ids) or assigned_by_team:
                    raise ValidationError({'member_ids': 'Only members who are not assigned to a department can be selected.'})
                for member in candidates:
                    member.department = row
                OrganizationMember.objects.bulk_update(candidates, ['department'])
        except IntegrityError:
            raise ValidationError({'name': 'This department already exists.'})
        return Response({'id': str(row.pk), 'name': row.name, 'head_name': row.head_name, 'member_ids': member_ids}, status=201)


class DepartmentDetailView(APIView):
    @transaction.atomic
    def patch(self, request, department_id):
        actor = get_active_membership(request)
        if not is_manager(actor):
            raise PermissionDenied('Only company admins can change a department head.')
        department = get_object_or_404(Department.objects.select_for_update(), pk=department_id, organization_id=actor.organization_id)
        if 'head_name' not in request.data:
            raise ValidationError({'head_name': 'Provide the head of department name.'})
        if department.head_member_id:
            raise ValidationError({'head_name': 'Use HOD access to change the assigned head account.'})
        department.head_name = department_head_name(request.data['head_name'])
        department.save(update_fields=['head_name'])
        return Response({'id': str(department.pk), 'name': department.name, 'head_name': department.head_name})

    @transaction.atomic
    def delete(self, request, department_id):
        actor = get_active_membership(request)
        if not is_manager(actor):
            raise PermissionDenied('Only company admins can delete departments.')
        department = get_object_or_404(
            Department.objects.select_for_update(),
            pk=department_id,
            organization_id=actor.organization_id,
        )
        if department.shared_files.exists() or department.chat_groups.exists() or department.scheduled_meetings.exists():
            raise ValidationError('Remove or resolve department-owned files, groups and meetings before deleting this department.')
        teams_unassigned = department.teams.count()
        # Teams survive department removal and appear under Teams (Unassigned).
        department.teams.update(department=None)
        department.delete()
        return Response({'status': 'deleted', 'teams_unassigned': teams_unassigned})


class DepartmentEmployeesView(APIView):
    @transaction.atomic
    def post(self, request, department_id):
        actor = get_active_membership(request)
        if not is_manager(actor):
            raise PermissionDenied('Only company admins can add employees to departments.')
        department = get_object_or_404(
            Department.objects.select_for_update(),
            pk=department_id,
            organization_id=actor.organization_id,
        )
        values = request.data.get('member_ids')
        if not isinstance(values, list) or not values:
            raise ValidationError({'member_ids': 'Select one or more unassigned employees.'})
        member_ids = list(dict.fromkeys(str(uuid_value(value, 'member_ids')) for value in values))
        candidates = list(OrganizationMember.objects.select_for_update().filter(
            organization_id=actor.organization_id,
            user_id__in=member_ids,
            user__is_active=True,
            department__isnull=True,
        ))
        assigned_by_team = set(TeamMember.objects.filter(
            user_id__in=member_ids,
            team__organization_id=actor.organization_id,
            team__department__isnull=False,
        ).values_list('user_id', flat=True))
        if len(candidates) != len(member_ids) or assigned_by_team:
            raise ValidationError({'member_ids': 'Only employees without a department can be selected.'})
        for member in candidates:
            member.department = department
        OrganizationMember.objects.bulk_update(candidates, ['department'])
        return Response({'department_id': str(department.pk), 'member_ids': member_ids}, status=201)


class DirectoryTeamView(APIView):
    def patch(self, request, team_id):
        actor = get_active_membership(request)
        if not is_manager(actor):
            raise PermissionDenied('Only company admins can organize departments.')
        if set(request.data) != {'department_id'}:
            raise ValidationError({'department_id': 'Provide the department to assign, or null for Unassigned.'})
        team = get_object_or_404(Team, pk=team_id, organization_id=actor.organization_id)
        value = request.data['department_id']
        department = get_object_or_404(Department, pk=uuid_value(value, 'department_id'), organization_id=actor.organization_id) if value else None
        team.department = department
        team.save(update_fields=['department'])
        return Response({'id': str(team.pk), 'department_id': str(department.pk) if department else None})


class DirectoryMemberView(APIView):
    def patch(self, request, member_id):
        actor = get_active_membership(request)
        if not is_manager(actor):
            raise PermissionDenied('Only company admins can set positions and Senior roles.')
        row = get_object_or_404(OrganizationMember.objects.select_related('user'), pk=member_id, organization_id=actor.organization_id)
        data = request.data
        if not data or set(data) - {'job_title', 'position_rank', 'is_senior'}:
            raise ValidationError({'detail': 'Update position title, display order, or Senior role only.'})
        if 'job_title' in data:
            if not isinstance(data['job_title'], str) or len(data['job_title'].strip()) > 100:
                raise ValidationError({'job_title': 'Use a position title up to 100 characters.'})
            row.job_title = data['job_title'].strip()
        if 'position_rank' in data:
            if type(data['position_rank']) is not int or not 1 <= data['position_rank'] <= 10000:
                raise ValidationError({'position_rank': 'Use an order from 1 to 10000. Lower numbers appear first.'})
            row.position_rank = data['position_rank']
        if 'is_senior' in data:
            if type(data['is_senior']) is not bool:
                raise ValidationError({'is_senior': 'Use true or false.'})
            row.is_senior = data['is_senior']
        row.save(update_fields=list(data))
        return Response(member_row(row))


class DirectoryTeamMembersView(APIView):
    def post(self, request, team_id):
        actor = get_active_membership(request)
        if not is_manager(actor):
            raise PermissionDenied('Only company admins can organize team membership.')
        team = get_object_or_404(Team, pk=team_id, organization_id=actor.organization_id, archived_at__isnull=True)
        user_id = uuid_value(request.data.get('user_id'), 'user_id')
        member = get_object_or_404(OrganizationMember, organization_id=actor.organization_id, user_id=user_id, user__is_active=True)
        link, created = TeamMember.objects.get_or_create(team=team, user_id=member.user_id)
        return Response({'id': str(link.pk)}, status=201 if created else 200)
