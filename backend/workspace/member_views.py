"""Authenticated workspace membership administration.

Every mutation is scoped to the current session's active organization.
Company administrators manage membership roles and removals. Self-removal
and self-demotion are prohibited; team/group ownership protections remain.
"""
from django.db import transaction
from django.conf import settings
from django.contrib.auth.tokens import default_token_generator
from django.utils.encoding import force_bytes
from django.utils.http import urlsafe_base64_encode
from urllib.parse import quote
from django.utils import timezone
from rest_framework import status
from rest_framework import serializers
from rest_framework.exceptions import NotFound, PermissionDenied, ValidationError
from rest_framework.response import Response
from rest_framework.views import APIView

from .models import Department, Organization, OrganizationMember, TeamMember, ChatConversation, ChatParticipant
from .permissions import get_active_membership
from .chat_views import publish_chat_participants
from .notification_events import publish_notification_refresh
from .serializers import OrganizationMemberSerializer
from .account_recovery import safe_send_mail


class MemberAdminUpdateInput(serializers.Serializer):
    role = serializers.ChoiceField(choices=('admin', 'member'), required=False)
    job_title = serializers.CharField(max_length=100, required=False, allow_blank=True)
    department_id = serializers.UUIDField(required=False, allow_null=True)
    suspended_until = serializers.DateTimeField(required=False, allow_null=True)
    suspension_reason = serializers.CharField(max_length=500, required=False, allow_blank=True)

    def validate_job_title(self, value):
        return value.strip()

    def validate(self, attrs):
        until = attrs.get('suspended_until')
        if until is not None and until <= timezone.now():
            raise serializers.ValidationError({'suspended_until': 'Choose a future date and time.'})
        if 'suspended_until' in attrs and until is None:
            attrs['suspension_reason'] = ''
        return attrs


class OrganizationMemberDetailView(APIView):
    def _authorize(self, request, org_id, member_id, *, role_change=False):
        actor = get_active_membership(request)
        if actor.organization_id != org_id:
            raise PermissionDenied('Not the active organization')

        target = (OrganizationMember.objects.select_related('user')
                  .filter(pk=member_id, organization_id=org_id).first())
        if not target:
            raise NotFound('Workspace member not found')

        if target.user_id == request.user.pk:
            raise PermissionDenied('You cannot change or remove your own membership')
        if actor.role != OrganizationMember.Role.ADMIN:
            raise PermissionDenied('Only company administrators can manage members')
        return target

    def patch(self, request, pk, member_id):
        form = MemberAdminUpdateInput(data=request.data, partial=True)
        form.is_valid(raise_exception=True)
        data = form.validated_data
        if not data:
            raise ValidationError({'detail': 'No member changes supplied.'})
        with transaction.atomic():
            self._authorize(request, pk, member_id)
            Organization.objects.select_for_update().get(pk=pk)
            target = self._authorize(request, pk, member_id)
            # Lock the row and reauthorize against its current role.
            target = (OrganizationMember.objects.select_for_update().select_related('user')
                      .get(pk=target.pk))
            if 'role' in data and target.suspended_until and target.suspended_until > timezone.now() and data['role'] != target.role:
                raise ValidationError({'role': 'Reactivate this employee before changing workspace access.'})
            if 'suspended_until' in data and data['suspended_until'] is not None and target.role != OrganizationMember.Role.MEMBER:
                raise ValidationError({'suspended_until': 'Only employees can be temporarily deactivated.'})
            department = None
            if 'department_id' in data and data['department_id'] is not None:
                department = Department.objects.filter(pk=data['department_id'], organization_id=pk).first()
                if department is None:
                    raise ValidationError({'department_id': 'Choose a department in this workspace.'})
            changed_member_fields = []
            if 'role' in data:
                role = data['role']
                if target.role == OrganizationMember.Role.ADMIN and role == OrganizationMember.Role.MEMBER and not OrganizationMember.objects.filter(
                    organization_id=pk, role=OrganizationMember.Role.ADMIN, user__is_active=True,
                ).exclude(pk=target.pk).exists():
                    raise ValidationError({'role': 'The workspace must retain at least one active administrator.'})
                target.role = role
                changed_member_fields.append('role')
            if 'job_title' in data:
                target.job_title = data['job_title']
                changed_member_fields.append('job_title')
            if 'department_id' in data:
                target.department = department
                changed_member_fields.append('department')
            if 'suspended_until' in data:
                target.suspended_until = data['suspended_until']
                target.suspension_reason = data.get('suspension_reason', '')
                changed_member_fields.extend(['suspended_until', 'suspension_reason'])
            elif 'suspension_reason' in data:
                target.suspension_reason = data['suspension_reason']
                changed_member_fields.append('suspension_reason')
            if changed_member_fields:
                target.save(update_fields=list(dict.fromkeys(changed_member_fields)))
                # A transfer or promotion must never leave reusable delegated HOD access.
                heads = Department.objects.filter(organization_id=pk, head_member=target)
                if target.role == OrganizationMember.Role.ADMIN:
                    heads.update(head_member=None, head_name='', hod_modules=[])
                else:
                    heads.exclude(pk=target.department_id).update(head_member=None, head_name='', hod_modules=[])
                if 'role' in data and target.role == OrganizationMember.Role.ADMIN:
                    group_ids = list(ChatConversation.objects.filter(
                        organization_id=pk, kind=ChatConversation.Kind.GROUP,
                    ).values_list('id', flat=True))
                    existing_group_ids = set(ChatParticipant.objects.filter(
                        conversation_id__in=group_ids, user_id=target.user_id,
                    ).values_list('conversation_id', flat=True))
                    new_group_ids = [group_id for group_id in group_ids if group_id not in existing_group_ids]
                    ChatParticipant.objects.bulk_create(
                        [ChatParticipant(conversation_id=group_id, user_id=target.user_id)
                         for group_id in new_group_ids],
                        ignore_conflicts=True,
                        batch_size=500,
                    )
                    for group_id in new_group_ids:
                        transaction.on_commit(lambda group_id=group_id: publish_chat_participants(group_id))
        return Response(OrganizationMemberSerializer(target, context={'can_manage': True}).data)

    def post(self, request, pk, member_id):
        """Let a company admin send an employee a fresh password reset link."""
        target = self._authorize(request, pk, member_id)
        if target.role != OrganizationMember.Role.MEMBER:
            raise ValidationError({'detail': 'Password reset is available for employees only.'})
        if not target.user.is_active:
            raise ValidationError({'detail': 'This employee account is inactive.'})
        uid = urlsafe_base64_encode(force_bytes(target.user_id))
        token = default_token_generator.make_token(target.user)
        url = f'{settings.FRONTEND_ORIGIN}/reset-password?uid={quote(uid)}&token={quote(token)}'
        safe_send_mail(
            'Reset your TeamWorkspace password',
            f'Your workspace administrator requested a password reset for your TeamWorkspace account.\n\n'
            f'Open this link to choose a new password:\n{url}\n\n'
            'The link expires automatically. If you did not expect this, contact your workspace administrator.',
            target.user.email,
        )
        return Response({'detail': f'Password reset instructions sent to {target.user.email}.'})

    def before_remove(self, request, target):
        pass

    def delete(self, request, pk, member_id):
        with transaction.atomic():
            self._authorize(request, pk, member_id)
            Organization.objects.select_for_update().get(pk=pk)
            target = self._authorize(request, pk, member_id)
            target = (OrganizationMember.objects.select_for_update()
                      .get(pk=target.pk))
            if target.role == OrganizationMember.Role.ADMIN:
                raise PermissionDenied('Only the Super Admin can remove a workspace administrator.')
            if TeamMember.objects.filter(
                team__organization_id=pk,
                user_id=target.user_id,
                role=TeamMember.Role.OWNER,
            ).exists():
                return Response(
                    {'detail': 'Transfer this employee’s team ownership before removing them'},
                    status=status.HTTP_409_CONFLICT,
                )

            # Serialize removal against group ownership transfers and invitations.
            # Lock all current group rows in a stable order before checking ownership.
            group_ids = list(ChatParticipant.objects.filter(
                conversation__organization_id=pk,
                conversation__kind=ChatConversation.Kind.GROUP,
                user_id=target.user_id,
            ).values_list('conversation_id', flat=True))
            groups = list(ChatConversation.objects.select_for_update().filter(
                organization_id=pk, pk__in=group_ids,
            ).order_by('pk'))
            if any(group.created_by_id == target.user_id for group in groups):
                return Response(
                    {'detail': 'Transfer this employee’s group chat ownership before removing them'},
                    status=status.HTTP_409_CONFLICT,
                )
            affected_chats = list(ChatParticipant.objects.filter(
                conversation__organization_id=pk, user_id=target.user_id,
            ).values_list('conversation_id', flat=True))

            # Do not delete the global user account: it may belong to other
            # companies. Remove access only in this organization.
            TeamMember.objects.filter(
                team__organization_id=pk, user_id=target.user_id,
            ).delete()
            # Revoke private-chat membership as part of the same transaction.
            # Keep old direct messages accessible to remaining participants,
            # but free the deterministic pair key so a future invitation
            # creates a fresh chat without exposing historical messages.
            ChatConversation.objects.filter(
                organization_id=pk,
                kind=ChatConversation.Kind.DIRECT,
                participants__user_id=target.user_id,
            ).update(direct_key=None)
            ChatParticipant.objects.filter(
                conversation__organization_id=pk,
                user_id=target.user_id,
            ).delete()
            removed_user_id = target.user_id
            self.before_remove(request, target)
            target.delete()
            for chat_id in affected_chats:
                transaction.on_commit(lambda chat_id=chat_id: publish_chat_participants(chat_id))
            transaction.on_commit(lambda: publish_notification_refresh(pk, [removed_user_id]))
        return Response(status=status.HTTP_204_NO_CONTENT)


class HodMemberRemovalView(OrganizationMemberDetailView):
    """Reuse the existing offboarding transaction and ownership protections."""
    http_method_names = ['delete', 'options']

    def _authorize(self, request, org_id, member_id, *, role_change=False):
        from .department_hod import scope, employees
        actor, department, _ = scope(request, 'employees')
        if actor.organization_id != org_id:
            raise PermissionDenied('Not the active organization')
        target = employees(department).filter(pk=member_id).first()
        if not target:
            raise NotFound('Department employee not found')
        if target.pk == actor.pk:
            raise PermissionDenied('You cannot remove your own membership')
        return target

    def before_remove(self, request, target):
        from .department_hod import scope, record_hod_action
        actor, department, _ = scope(request, 'employees')
        record_hod_action(actor, department, 'employee.removed', target.pk)

    def delete(self, request, member_id):
        from .department_hod import scope
        actor, _, _ = scope(request, 'employees')
        return super().delete(request, actor.organization_id, member_id)
