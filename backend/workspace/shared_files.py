from .designations import member_designation
"""Private, tenant-scoped workspace Shared Files library."""
import json
import logging

from django.db import transaction
from django.db.models import Q
from django.http import FileResponse
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import serializers, status
from rest_framework.exceptions import PermissionDenied, ValidationError, NotFound
from rest_framework.response import Response
from rest_framework.views import APIView

from .models import Department, OrganizationMember, WorkspaceFile
from .serializers import UserSerializer
from .permissions import get_active_membership, hod_grants
from .private_attachments import validate_upload
from .notification_events import publish_notification_refresh
from .activity_chat import send_activity, activity_card

logger = logging.getLogger(__name__)


class FileSharingSerializer(serializers.Serializer):
    scope = serializers.ChoiceField(choices=WorkspaceFile.ShareScope.choices)
    member_ids = serializers.ListField(child=serializers.UUIDField(), max_length=500, default=list)
    department_ids = serializers.ListField(child=serializers.UUIDField(), max_length=500, default=list)

    def validate(self, attrs):
        org_id = self.context['organization_id']
        members = set(attrs['member_ids'])
        departments = set(attrs['department_ids'])
        if attrs['scope'] == WorkspaceFile.ShareScope.WORKSPACE:
            if members or departments:
                raise serializers.ValidationError('Clear selected recipients for workspace-wide sharing.')
            return {**attrs, 'members': [], 'departments': []}
        if not members and not departments:
            raise serializers.ValidationError('Select at least one employee or department.')
        active = Q(suspended_until__isnull=True) | Q(suspended_until__lte=timezone.now())
        member_rows = list(OrganizationMember.objects.filter(
            active, organization_id=org_id, user__is_active=True, pk__in=members,
        ))
        department_rows = list(Department.objects.filter(organization_id=org_id, pk__in=departments))
        if len(member_rows) != len(members) or len(department_rows) != len(departments):
            raise serializers.ValidationError('Choose active employees and departments in this workspace.')
        return {**attrs, 'members': member_rows, 'departments': department_rows}


def parse_sharing(value, membership):
    if isinstance(value, str):
        try:
            value = json.loads(value)
        except (ValueError, TypeError):
            raise ValidationError({'sharing': 'Invalid sharing settings.'})
    serializer = FileSharingSerializer(data=value, context={'organization_id': membership.organization_id})
    serializer.is_valid(raise_exception=True)
    return serializer.validated_data


def validate_hod_sharing(sharing, department):
    if any(member.department_id != department.pk or member.role != OrganizationMember.Role.MEMBER
           for member in sharing['members']) or any(item.pk != department.pk for item in sharing['departments']):
        raise ValidationError({'sharing': 'Share files only with employees in your own department.'})


def apply_sharing(row, sharing, *, department=None):
    row.share_scope = sharing['scope']
    # The legacy department field is used by HOD uploads. Only explicit sharing
    # edits clear it, after management permission has been checked.
    row.department = department
    row.save(update_fields=['share_scope', 'department'])
    row.shared_members.set(sharing['members'])
    row.shared_departments.set(sharing['departments'])


def visible_files(membership):
    rows = WorkspaceFile.objects.filter(organization_id=membership.organization_id)
    member_files = WorkspaceFile.objects.filter(shared_members=membership).values('pk')
    department_files = WorkspaceFile.objects.filter(
        shared_departments__pk=membership.department_id
    ).values('pk') if membership.department_id else WorkspaceFile.objects.none().values('pk')
    selected = Q(share_scope=WorkspaceFile.ShareScope.SELECTED) & (
        Q(pk__in=member_files) | Q(pk__in=department_files) | Q(uploaded_by_id=membership.user_id)
    )
    if hod_grants(membership) is not None:
        # Workspace-wide files from the HOD's department are visible for
        # moderation. Selected files retain their recipient-based visibility.
        uploaders = OrganizationMember.objects.filter(
            organization_id=membership.organization_id, department_id=membership.department_id,
            role=OrganizationMember.Role.MEMBER,
        ).values('user_id')
        department_shared = Q(share_scope=WorkspaceFile.ShareScope.WORKSPACE,
                              department__isnull=True, uploaded_by_id__in=uploaders)
        return rows.filter(Q(department_id=membership.department_id, department__isnull=False) | selected | department_shared)
    if membership.role == OrganizationMember.Role.ADMIN:
        return rows
    legacy = Q(share_scope=WorkspaceFile.ShareScope.WORKSPACE) & (
        Q(department__isnull=True) | Q(department_id=membership.department_id)
    )
    return rows.filter(legacy | selected)


def file_notification_recipients(row):
    """Resolve the same access rules used by the file list, excluding the uploader."""
    active = Q(suspended_until__isnull=True) | Q(suspended_until__lte=timezone.now())
    members = OrganizationMember.objects.filter(
        active, organization_id=row.organization_id, user__is_active=True,
    ).exclude(user_id=row.uploaded_by_id).select_related('user', 'department')
    return {member.user_id for member in members if visible_files(member).filter(pk=row.pk).exists()}


def file_chat_recipients(row):
    """Explicit share scope, not the extra moderation visibility of admins/HODs."""
    members = OrganizationMember.objects.filter(
        Q(suspended_until__isnull=True)|Q(suspended_until__lte=timezone.now()),
        organization_id=row.organization_id, user__is_active=True,
    )
    if row.share_scope == WorkspaceFile.ShareScope.SELECTED:
        members = members.filter(Q(pk__in=row.shared_members.values('pk')) |
                                 Q(department_id__in=row.shared_departments.values('pk')))
    elif row.department_id:
        members = members.filter(department_id=row.department_id)
    return {member.user_id for member in members if visible_files(member).filter(pk=row.pk).exists()}


def notify_file_chat(row, actor_id, previous=None):
    recipients = file_chat_recipients(row) - (previous or set())
    send_activity(row.organization_id, actor_id, recipients, 'File shared',
                  [row.original_name, f'{max(1, (row.size+1023)//1024)} KB'],
                  card=activity_card('File shared', 'files', row.pk))


def notify_file_recipients(row, previous=None):
    recipients = file_notification_recipients(row)
    if previous is not None:
        recipients -= previous
        if recipients:
            row.read_by.remove(*recipients)
    if recipients:
        organization_id = row.organization_id
        transaction.on_commit(lambda: publish_notification_refresh(organization_id, recipients), robust=True)


def can_manage_file(row, membership):
    if hod_grants(membership) is not None:
        return False
    if row.department_id and membership.role != OrganizationMember.Role.ADMIN:
        return False
    return row.uploaded_by_id == membership.user_id or membership.role == OrganizationMember.Role.ADMIN


def can_delete_file(row, membership):
    from .department_hod import head_department, effective_modules
    from .license_access import access_allowed
    from .permissions import member_feature_allowed
    department = head_department(membership)
    if department:
        if not access_allowed(membership.organization_id) or 'files' not in effective_modules(department) or not member_feature_allowed(membership, 'files'):
            return False
        if row.organization_id != membership.organization_id:
            return False
        if row.department_id:
            return row.department_id == department.pk
        # Employee uploads have no department field. Resolve the uploader's
        # current membership instead of trusting the file's recipients.
        return OrganizationMember.objects.filter(
            organization_id=membership.organization_id, department=department,
            user_id=row.uploaded_by_id, role=OrganizationMember.Role.MEMBER,
        ).exists()
    if row.department_id and membership.role != OrganizationMember.Role.ADMIN:
        return False
    return row.uploaded_by_id == membership.user_id or membership.role == OrganizationMember.Role.ADMIN


def file_row(row, membership):
    can_share = can_manage_file(row, membership)
    result = {
        'id': str(row.pk), 'name': row.original_name, 'size': row.size,
        'content_type': row.content_type, 'can_delete': can_delete_file(row, membership),
        'can_share': can_share, 'created_at': row.created_at.isoformat(),
        'share_scope': WorkspaceFile.ShareScope.SELECTED if row.department_id else row.share_scope,
        'uploaded_by': UserSerializer(row.uploaded_by, context={'organization_id': row.organization_id}).data,
    }
    if can_share:
        result['member_ids'] = [str(pk) for pk in row.shared_members.values_list('pk', flat=True)]
        result['department_ids'] = ([str(row.department_id)] if row.department_id else
                                    [str(pk) for pk in row.shared_departments.values_list('pk', flat=True)])
    return result


class WorkspaceFileRecipientsView(APIView):
    def get(self, request):
        membership = get_active_membership(request)
        from .department_hod import head_department, scope
        department = None
        if head_department(membership):
            _, department, _ = scope(request, 'files')
        active = Q(suspended_until__isnull=True) | Q(suspended_until__lte=timezone.now())
        members = OrganizationMember.objects.filter(
            active, organization_id=membership.organization_id, user__is_active=True,
        ).select_related('user', 'department').order_by('user__full_name', 'pk')
        departments = Department.objects.filter(organization_id=membership.organization_id).order_by('name')
        if department:
            members = members.filter(department=department, role=OrganizationMember.Role.MEMBER)
            departments = departments.filter(pk=department.pk)
        return Response({
            'members': [{'id': str(m.pk), 'name': m.user.full_name, 'email': m.user.email,
                         'department': m.department.name if m.department_id else '',
                         'person': UserSerializer(m.user, context={'organization_id': membership.organization_id}).data} for m in members],
            'departments': [{'id': str(d.pk), 'name': d.name} for d in departments],
        })


class WorkspaceFilesView(APIView):
    def get(self, request):
        membership = get_active_membership(request)
        rows = visible_files(membership).select_related('uploaded_by')
        if request.query_params.get('notification_history') == '1':
            received = rows.exclude(uploaded_by=request.user).order_by('-created_at', '-pk')[:100]
            read_ids = set(WorkspaceFile.objects.filter(pk__in=[r.pk for r in received], read_by=request.user).values_list('pk', flat=True))
            return Response({'results': [
                {'id': str(row.pk), 'name': row.original_name,
                 'uploaded_by': UserSerializer(row.uploaded_by, context={'organization_id': membership.organization_id}).data,
                 'created_at': row.created_at.isoformat(), 'read': row.pk in read_ids}
                for row in received
            ]}, headers={'Cache-Control': 'private, no-store'})
        if request.query_params.get('notifications') == '1':
            unread = rows.exclude(uploaded_by=request.user).exclude(read_by=request.user)[:100]
            return Response({'results': [
                {'id': str(row.pk), 'name': row.original_name,
                 'uploaded_by': UserSerializer(row.uploaded_by, context={'organization_id': membership.organization_id}).data,
                 'created_at': row.created_at.isoformat()} for row in unread
            ]}, headers={'Cache-Control': 'private, no-store'})
        unread_count = rows.exclude(uploaded_by=request.user).exclude(read_by=request.user).count()
        query = str(request.query_params.get('q', '')).strip()
        if query:
            rows = rows.filter(original_name__icontains=query)
        category = str(request.query_params.get('category', 'all'))
        if category == 'images':
            rows = rows.filter(content_type__startswith='image/')
        elif category == 'documents':
            rows = rows.exclude(content_type__startswith='image/')
        elif category != 'all':
            return Response({'category': 'Use all, images, or documents.'}, status=400)
        try:
            page = max(1, int(request.query_params.get('page', '1')))
        except (TypeError, ValueError):
            page = 1
        page_size = 10
        total = rows.count()
        start = (page - 1) * page_size
        return Response({'results': [file_row(row, membership) for row in rows[start:start + page_size]],
                         'total': total, 'page': page, 'page_size': page_size, 'unread_count': unread_count})

    def post(self, request):
        from .department_hod import head_department, scope, record_hod_action
        membership = get_active_membership(request)
        upload = request.FILES.get('file')
        name, content_type = validate_upload(upload, allow_any=True)
        row = WorkspaceFile(
            organization_id=membership.organization_id, uploaded_by=request.user,
            file=upload, original_name=name, content_type=content_type, size=upload.size,
        )
        try:
            with transaction.atomic():
                department = None
                if head_department(membership):
                    membership, department, _ = scope(request, 'files', lock=True)
                sharing = parse_sharing(request.data.get('sharing', {'scope': 'workspace'}), membership)
                if department:
                    validate_hod_sharing(sharing, department)
                    row.department = department
                row.save()
                apply_sharing(row, sharing, department=department)
                if department:
                    record_hod_action(membership, department, 'file.uploaded', row.pk)
                notify_file_recipients(row)
                notify_file_chat(row, request.user.pk)
                payload = file_row(row, membership)
        except Exception as exc:
            # Storage writes are not rolled back by a database transaction.
            if row.file and row.file._committed:
                try:
                    row.file.storage.delete(row.file.name)
                except Exception:
                    logger.exception('Could not remove failed workspace file upload')
            if isinstance(exc, OSError):
                logger.exception('Workspace file storage failed')
                return Response({'detail': 'File storage is temporarily unavailable. Contact your workspace administrator.'},
                                status=status.HTTP_503_SERVICE_UNAVAILABLE)
            raise
        return Response(payload, status=status.HTTP_201_CREATED)


class WorkspaceFileDetailView(APIView):
    def get(self, request, file_id):
        membership = get_active_membership(request)
        row = get_object_or_404(visible_files(membership), pk=file_id)
        return Response(file_row(row, membership), headers={'Cache-Control':'private, no-store'})

    def patch(self, request, file_id):
        membership = get_active_membership(request)
        sharing = parse_sharing(request.data, membership)
        with transaction.atomic():
            row = get_object_or_404(visible_files(membership).select_for_update(), pk=file_id)
            if not can_manage_file(row, membership):
                raise PermissionDenied('Only the uploader or a workspace administrator can change sharing.')
            previous = file_notification_recipients(row)
            previous_chat = file_chat_recipients(row)
            apply_sharing(row, sharing)
            notify_file_recipients(row, previous)
            notify_file_chat(row, request.user.pk, previous_chat)
        return Response(file_row(row, membership))

    def delete(self, request, file_id):
        membership = get_active_membership(request)
        with transaction.atomic():
            row = get_object_or_404(visible_files(membership).select_for_update(), pk=file_id)
            if not can_delete_file(row, membership):
                raise PermissionDenied('You do not have permission to delete this file.')
            from .department_hod import head_department, record_hod_action
            department = head_department(membership)
            if department:
                record_hod_action(membership, department, 'file.deleted', row.pk)
            storage, name = row.file.storage, row.file.name
            row.delete()
            if name:
                transaction.on_commit(lambda: storage.delete(name), robust=True)
        return Response(status=status.HTTP_204_NO_CONTENT)


class WorkspaceFileDownloadView(APIView):
    def get(self, request, file_id):
        membership = get_active_membership(request)
        row = get_object_or_404(visible_files(membership).select_related('uploaded_by'), pk=file_id)
        try:
            stream = row.file.open('rb')
        except (FileNotFoundError, OSError):
            raise NotFound('File is no longer stored')
        response = FileResponse(stream, as_attachment=True, filename=row.original_name,
                                content_type='application/octet-stream')
        response['Cache-Control'] = 'private, no-store'
        response['X-Content-Type-Options'] = 'nosniff'
        return response


class WorkspaceFileReadView(APIView):
    def post(self, request, file_id):
        membership = get_active_membership(request)
        row = get_object_or_404(visible_files(membership), pk=file_id)
        row.read_by.add(request.user)
        return Response({'file_id': str(row.pk), 'read': True})
