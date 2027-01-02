"""Tenant-scoped direct and group chat APIs.

Chats are visible only to active organization members who are explicit
participants. All writes use authenticated session/CSRF via DRF.
"""
import hashlib
import logging
from uuid import UUID

from asgiref.sync import async_to_sync
from channels.layers import get_channel_layer
from django.db import transaction
from django.db.models import Q, OuterRef, Subquery, Count
from django.db.models.functions import Coalesce, Greatest
from django.shortcuts import get_object_or_404
from django.utils import timezone
from django.utils.dateparse import parse_datetime
from rest_framework import status
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.response import Response
from rest_framework.views import APIView

from .models import ChatConversation, ChatMessage, ChatParticipant, ChatReaction, DeletedGroupHistory, OrganizationMember
from .permissions import get_active_membership
from .notification_events import publish_notification_refresh, publish_reaction_notification
from .mentions import create_mentions
from .message_replies import resolve_reply_target
from .serializers import ChatConversationSerializer, ChatMessageSerializer, chat_serializer_context


logger = logging.getLogger(__name__)


def department_chat_filter(membership):
    if membership.role == OrganizationMember.Role.ADMIN:
        return Q()
    return Q(department__isnull=True) | Q(department_id=membership.department_id)


def accessible_chat(request, chat_id):
    from .license_access import require_module
    membership = get_active_membership(request)
    require_module(membership.organization_id, 'chats')
    from .permissions import member_feature_allowed
    if not member_feature_allowed(membership,'chats'):
        raise PermissionDenied('HOD chats are disabled.',code='module_disabled')
    return get_object_or_404(
        ChatConversation.objects.filter(
            organization_id=membership.organization_id,
            participants__user=request.user,
            participants__deleted_at__isnull=True,
        ).filter(department_chat_filter(membership)),
        pk=chat_id,
    )


def chat_key(org_id, first_id, second_id):
    ids = sorted((str(first_id), str(second_id)))
    return hashlib.sha256(f'{org_id}:{ids[0]}:{ids[1]}'.encode()).hexdigest()


def publish_chat_message(chat_id, payload, action='message'):
    try:
        async_to_sync(get_channel_layer().group_send)(
            f'private_chat_{chat_id}',
            {'type': 'chat.message', 'message': payload, 'action': action},
        )
    except Exception:
        # The message is already durable; clients can reload if Redis fails.
        logger.exception('Could not broadcast private chat event %s', chat_id)


def publish_chat_read(chat_id, user_id, read_at):
    try:
        async_to_sync(get_channel_layer().group_send)(
            f'private_chat_{chat_id}',
            {'type': 'chat.read', 'user_id': str(user_id), 'read_at': read_at.isoformat()},
        )
    except Exception:
        logger.exception('Could not broadcast read receipt %s', chat_id)


def publish_chat_participants(chat_id):
    try:
        async_to_sync(get_channel_layer().group_send)(
            f'private_chat_{chat_id}', {'type': 'chat.participants'},
        )
    except Exception:
        logger.exception('Could not broadcast chat participants %s', chat_id)


def manage_group(request, chat_id):
    chat = accessible_chat(request, chat_id)
    chat = ChatConversation.objects.select_for_update().get(pk=chat.pk)
    if not ChatParticipant.objects.filter(conversation=chat, user=request.user).exists():
        raise PermissionDenied('Group membership required')
    if chat.kind != ChatConversation.Kind.GROUP:
        raise ValidationError({'detail': 'Only group chats support participant management'})
    membership = OrganizationMember.objects.filter(
        organization_id=chat.organization_id, user=request.user,
    ).first()
    from .permissions import hod_grants
    if membership and hod_grants(membership) is not None:
        raise PermissionDenied('Use HOD department group management.')
    if chat.department_id and (not membership or membership.role != OrganizationMember.Role.ADMIN):
        raise PermissionDenied('Use HOD department group management.')
    if chat.created_by_id != request.user.id and not (
        membership and membership.role == OrganizationMember.Role.ADMIN
    ):
        raise PermissionDenied('Only the group admin or workspace admin can manage participants')
    return chat


class ChatParticipantsView(APIView):
    @transaction.atomic
    def post(self, request, chat_id):
        chat = manage_group(request, chat_id)
        email = str(request.data.get('email', '')).strip().lower()
        membership = (OrganizationMember.objects.select_related('user')
                      .filter(organization_id=chat.organization_id,
                              user__email__iexact=email, user__is_active=True).first())
        if not membership:
            raise ValidationError({'email': 'Choose an active employee of this workspace'})
        if chat.department_id and membership.role != OrganizationMember.Role.ADMIN and membership.department_id != chat.department_id:
            raise ValidationError({'email': 'Choose an employee in this group’s department.'})
        with transaction.atomic():
            ChatConversation.objects.select_for_update().get(pk=chat.pk)
            if ChatParticipant.objects.filter(conversation=chat, user=membership.user).exists():
                raise ValidationError({'email': 'Employee is already a group participant'})
            ChatParticipant.objects.create(conversation=chat, user=membership.user)
            transaction.on_commit(lambda: publish_chat_participants(chat.pk))
        chat = ChatConversation.objects.prefetch_related('participants__user').get(pk=chat.pk)
        return Response(ChatConversationSerializer(chat, context={'request': request}).data, status=status.HTTP_201_CREATED)


class ChatParticipantDetailView(APIView):
    @transaction.atomic
    def delete(self, request, chat_id, user_id):
        chat = manage_group(request, chat_id)
        if chat.created_by_id == user_id:
            raise PermissionDenied('Group creator cannot be removed')
        with transaction.atomic():
            ChatConversation.objects.select_for_update().get(pk=chat.pk)
            participant = get_object_or_404(ChatParticipant, conversation=chat, user_id=user_id)
            if OrganizationMember.objects.filter(
                organization_id=chat.organization_id,
                user_id=user_id,
                role=OrganizationMember.Role.ADMIN,
                user__is_active=True,
            ).exists():
                raise PermissionDenied('Workspace administrators remain members and group admins.')
            participant.delete()
            transaction.on_commit(lambda: publish_chat_participants(chat.pk))
        return Response(status=status.HTTP_204_NO_CONTENT)


class ChatGroupDetailView(APIView):
    @transaction.atomic
    def delete(self, request, chat_id):
        from .directory import can_delete_group
        from .department_hod import head_department, scope, department_groups, record_hod_action
        actor = get_active_membership(request)
        if head_department(actor) is not None:
            # Use the same organization lock, delegated feature check and
            # department scope as the HOD Department Management delete action.
            actor, department, _ = scope(request, 'chats', lock=True)
            visible = accessible_chat(request, chat_id)
            chat = get_object_or_404(department_groups(department).select_for_update(), pk=visible.pk)
            if not can_delete_group(actor, chat):
                raise PermissionDenied('You cannot delete this department group.')
            record_hod_action(actor, department, 'group.deleted', chat.pk)
            return delete_group_with_history(request, chat, actor)
        chat = accessible_chat(request, chat_id)
        chat = get_object_or_404(ChatConversation.objects.select_for_update(), pk=chat.pk)
        if chat.department_id and actor.role != OrganizationMember.Role.ADMIN:
            raise PermissionDenied('Use HOD department group management.')
        if not can_delete_group(actor, chat):
            raise PermissionDenied('Only the creating Senior, an owner, or an admin can delete a project group.')
        return delete_group_with_history(request, chat, actor)

    @transaction.atomic
    def patch(self, request, chat_id):
        chat = manage_group(request, chat_id)
        title = request.data.get('title')
        if not isinstance(title, str) or not 2 <= len(title.strip()) <= 100:
            raise ValidationError({'title': 'Group name must be 2–100 characters'})
        chat.title = title.strip()
        chat.save(update_fields=['title'])
        transaction.on_commit(lambda: publish_chat_participants(chat.pk))
        return Response(ChatConversationSerializer(chat, context={'request': request}).data)


def delete_group_with_history(request, chat, actor):
    chat_id, org_id = chat.pk, chat.organization_id
    recipients = list(chat.participants.values_list('user_id', flat=True))
    files = [(row.file.storage, row.file.name) for row in chat.attachments.all()]
    participant_history = [
        {'name': row.user.full_name, 'email': row.user.email, 'joined_at': row.joined_at.isoformat()}
        for row in chat.participants.select_related('user').order_by('joined_at', 'pk')
    ]
    message_history = []
    for row in chat.messages.select_related('sender').prefetch_related('file_attachment').order_by('created_at', 'pk'):
        try:
            attachment = row.file_attachment
            attachment_data = {'name': attachment.original_name, 'size': attachment.size,
                               'content_type': attachment.content_type, 'created_at': attachment.created_at.isoformat()}
        except Exception:
            attachment_data = None
        message_history.append({
            'sender': row.sender.full_name, 'sender_email': row.sender.email,
            'body': row.body, 'created_at': row.created_at.isoformat(),
            'edited_at': row.edited_at.isoformat() if row.edited_at else None,
            'deleted_at': row.deleted_at.isoformat() if row.deleted_at else None,
            'attachment': attachment_data,
        })
    DeletedGroupHistory.objects.create(
        organization_id=org_id, deleted_by=request.user,
        deleted_by_name=request.user.full_name, deleted_by_email=request.user.email,
        deleted_by_role=actor.role, group_title=chat.title,
        group_created_at=chat.created_at, workspace_admin_visible=actor.role != OrganizationMember.Role.ADMIN,
        participants=participant_history, messages=message_history,
    )
    chat.delete()
    for storage, name in files:
        transaction.on_commit(lambda storage=storage, name=name: storage.delete(name), robust=True)
    transaction.on_commit(lambda: publish_chat_participants(chat_id))
    transaction.on_commit(lambda: publish_notification_refresh(org_id, recipients))
    return Response(status=status.HTTP_204_NO_CONTENT)


class ChatOwnershipView(APIView):
    @transaction.atomic
    def post(self, request, chat_id):
        chat = manage_group(request, chat_id)
        try:
            target_id = UUID(str(request.data.get('user_id', '')))
        except (ValueError, TypeError):
            raise ValidationError({'user_id': 'Choose a valid participant'})
        if target_id == request.user.pk or not ChatParticipant.objects.filter(
            conversation=chat, user_id=target_id, user__is_active=True,
            user__organization_memberships__organization_id=chat.organization_id,
        ).exists():
            raise ValidationError({'user_id': 'Choose another active group participant'})
        chat.created_by_id = target_id
        chat.save(update_fields=['created_by'])
        transaction.on_commit(lambda: publish_chat_participants(chat.pk))
        return Response(status=status.HTTP_204_NO_CONTENT)


class ChatLeaveView(APIView):
    @transaction.atomic
    def post(self, request, chat_id):
        chat = accessible_chat(request, chat_id)
        chat = ChatConversation.objects.select_for_update().get(pk=chat.pk)
        if chat.kind != ChatConversation.Kind.GROUP:
            raise ValidationError({'detail': 'Only group chats can be left'})
        participant = get_object_or_404(ChatParticipant, conversation=chat, user=request.user)
        if chat.created_by_id == request.user.pk:
            raise ValidationError({'detail': 'Transfer group ownership before leaving'})
        if OrganizationMember.objects.filter(
            organization_id=chat.organization_id,
            user=request.user,
            role=OrganizationMember.Role.ADMIN,
        ).exists():
            raise PermissionDenied('Workspace administrators remain members and group admins.')
        participant.delete()
        transaction.on_commit(lambda: publish_chat_participants(chat.pk))
        transaction.on_commit(lambda: publish_notification_refresh(chat.organization_id, [request.user.pk]))
        return Response(status=status.HTTP_204_NO_CONTENT)


class ChatArchiveView(APIView):
    @transaction.atomic
    def post(self, request, chat_id):
        chat = accessible_chat(request, chat_id)
        desired = request.data.get('archived')
        if type(desired) is not bool:
            raise ValidationError({'archived': 'Provide true or false'})
        participant = get_object_or_404(ChatParticipant.objects.select_for_update(),
                                       conversation=chat, user=request.user)
        if bool(participant.archived_at) != desired:
            participant.archived_at = timezone.now() if desired else None
            participant.save(update_fields=['archived_at'])
        return Response({'archived_at': participant.archived_at})


class ChatSelfDeleteView(APIView):
    """Hide a direct chat for the requesting participant and retain an audit copy."""
    @transaction.atomic
    def post(self, request, chat_id):
        actor = get_active_membership(request)
        chat = accessible_chat(request, chat_id)
        if chat.kind != ChatConversation.Kind.DIRECT:
            raise ValidationError({'detail': 'Only direct chats can be deleted for yourself'})
        chat = ChatConversation.objects.select_for_update().get(pk=chat.pk)
        participant = get_object_or_404(
            ChatParticipant.objects.select_for_update(),
            conversation=chat, user=request.user,
        )
        participants = [
            {'name': row.user.full_name, 'email': row.user.email, 'joined_at': row.joined_at.isoformat()}
            for row in chat.participants.select_related('user').order_by('joined_at', 'pk')
        ]
        messages = []
        for row in chat.messages.select_related('sender').prefetch_related('file_attachment').order_by('created_at', 'pk'):
            try:
                attachment = row.file_attachment
                attachment_data = {
                    'name': attachment.original_name, 'size': attachment.size,
                    'content_type': attachment.content_type,
                    'created_at': attachment.created_at.isoformat(),
                }
            except Exception:
                attachment_data = None
            messages.append({
                'sender': row.sender.full_name, 'sender_email': row.sender.email,
                'body': row.body, 'created_at': row.created_at.isoformat(),
                'edited_at': row.edited_at.isoformat() if row.edited_at else None,
                'deleted_at': row.deleted_at.isoformat() if row.deleted_at else None,
                'attachment': attachment_data,
            })
        title = ' ↔ '.join(row['name'] for row in participants)[:100] or 'Direct chat'
        DeletedGroupHistory.objects.create(
            organization_id=chat.organization_id, deleted_by=request.user,
            deleted_by_name=request.user.full_name, deleted_by_email=request.user.email,
            deleted_by_role=actor.role, kind=ChatConversation.Kind.DIRECT,
            group_title=title, group_created_at=chat.created_at,
            workspace_admin_visible=actor.role != OrganizationMember.Role.ADMIN,
            participants=participants, messages=messages,
        )
        participant.deleted_at = timezone.now()
        participant.save(update_fields=['deleted_at'])
        transaction.on_commit(lambda: publish_notification_refresh(chat.organization_id, [request.user.pk]))
        return Response(status=status.HTTP_204_NO_CONTENT)


class ChatsView(APIView):
    def get(self, request):
        membership = get_active_membership(request)
        incoming = ChatMessage.objects.filter(
            conversation_id=OuterRef('pk'), deleted_at__isnull=True,
        ).exclude(sender_id=request.user.pk).order_by('-created_at', '-pk')
        conversations = (
            ChatConversation.objects.filter(
                organization_id=membership.organization_id,
                participants__user=request.user,
                participants__deleted_at__isnull=True,
            )
            .filter(department_chat_filter(membership))
            .annotate(alert_message_id=Subquery(incoming.values('pk')[:1]),
                      alert_message_at=Subquery(incoming.values('created_at')[:1]))
            .select_related('created_by')
            .prefetch_related('participants__user')
            .order_by('-updated_at', '-created_at')[:200]
        )
        conversations = list(conversations)
        user_ids = {chat.created_by_id for chat in conversations}
        user_ids.update(p.user_id for chat in conversations for p in chat.participants.all())
        context = chat_serializer_context(request, membership.organization_id, user_ids)
        # Count unread messages for all visible conversations in one database request.
        unread = ChatMessage.objects.filter(
            conversation_id=OuterRef('conversation_id'),
            created_at__gt=OuterRef('read_baseline'), deleted_at__isnull=True,
        ).exclude(sender_id=request.user.pk).order_by().values('conversation_id').annotate(
            total=Count('pk'),
        ).values('total')
        context['_chat_unread_counts'] = dict(ChatParticipant.objects.filter(
            conversation_id__in=[chat.pk for chat in conversations], user=request.user,
        ).annotate(
            read_baseline=Greatest('joined_at', Coalesce('last_read_at', 'joined_at')),
            unread_total=Coalesce(Subquery(unread), 0),
        ).values_list('conversation_id', 'unread_total'))
        context['_management_memberships'] = {(membership.organization_id, request.user.pk): membership}
        return Response(ChatConversationSerializer(conversations, many=True, context=context).data)

    def post(self, request):
        membership = get_active_membership(request)
        kind = request.data.get('kind')
        if kind == ChatConversation.Kind.DIRECT:
            email = str(request.data.get('email', '')).lower().strip()
            target = (OrganizationMember.objects.select_related('user')
                      .filter(organization_id=membership.organization_id,
                              user__email__iexact=email, user__is_active=True)
                      .filter(Q(suspended_until__isnull=True) | Q(suspended_until__lte=timezone.now())).first())
            if not target:
                raise ValidationError({'email': 'Choose an active employee in this workspace'})
            is_self_chat = target.user_id == request.user.id
            key = chat_key(membership.organization_id, request.user.id, target.user_id)
            with transaction.atomic():
                chat, created = ChatConversation.objects.get_or_create(
                    direct_key=key,
                    defaults={
                        'organization_id': membership.organization_id,
                        'kind': ChatConversation.Kind.DIRECT,
                        'created_by': request.user,
                    },
                )
                if created:
                    participants = [request.user] if is_self_chat else [request.user, target.user]
                    ChatParticipant.objects.bulk_create([
                        ChatParticipant(conversation=chat, user=participant)
                        for participant in participants
                    ])
            ChatParticipant.objects.filter(
                conversation=chat, user=request.user,
            ).update(archived_at=None, deleted_at=None)
            chat = ChatConversation.objects.prefetch_related('participants__user').get(pk=chat.pk)
            if created:
                publish_notification_refresh(chat.organization_id, [request.user.pk] if is_self_chat else [request.user.pk, target.user_id])
            return Response(
                ChatConversationSerializer(chat, context={'request': request}).data,
                status=status.HTTP_201_CREATED if created else status.HTTP_200_OK,
            )

        if kind == ChatConversation.Kind.GROUP:
            from .directory import is_senior
            if not is_senior(membership):
                raise PermissionDenied('Only employees with the Senior role, owners, and admins can create project groups.')
            group_admin_membership = membership
            requested_admin_id = request.data.get('group_admin_id')
            if requested_admin_id is not None:
                if membership.role != OrganizationMember.Role.ADMIN:
                    raise PermissionDenied('Only workspace admins can assign a group admin when creating a group.')
                try:
                    requested_admin_id = UUID(str(requested_admin_id))
                except (TypeError, ValueError):
                    raise ValidationError({'group_admin_id': 'Choose a valid workspace employee.'})
                group_admin_membership = OrganizationMember.objects.filter(
                    organization_id=membership.organization_id,
                    user_id=requested_admin_id,
                    user__is_active=True,
                ).filter(Q(suspended_until__isnull=True) | Q(suspended_until__lte=timezone.now())).first()
                if not group_admin_membership:
                    raise ValidationError({'group_admin_id': 'Choose an active employee in this workspace.'})
            title = str(request.data.get('title', '')).strip()
            emails = request.data.get('emails')
            if len(title) < 2 or len(title) > 100:
                raise ValidationError({'title': 'Group name must be 2–100 characters'})
            if not isinstance(emails, list):
                raise ValidationError({'emails': 'Provide a list of employee email addresses'})
            if not isinstance(emails, list) or not emails or not all(isinstance(e, str) for e in emails):
                raise ValidationError({'emails': 'Choose one or more teammates for a group'})
            addresses = [e.strip().lower() for e in emails]
            if (len(set(addresses)) != len(addresses)
                    or request.user.email.lower() in addresses
                    or any(not e or len(e) > 254 for e in addresses)):
                raise ValidationError({'emails': 'Use unique teammate emails, excluding your own'})
            members = list(
                OrganizationMember.objects.select_related('user')
                .filter(organization_id=membership.organization_id,
                        user__email__in=addresses, user__is_active=True)
            )
            if len(members) != len(addresses):
                raise ValidationError({'emails': 'Every teammate must belong to this workspace'})

            with transaction.atomic():
                chat = ChatConversation.objects.create(
                    organization=membership.organization,
                    kind=ChatConversation.Kind.GROUP,
                    title=title,
                    created_by=group_admin_membership.user,
                )
                # Workspace administrators are automatic participants in every
                # group; the employee who created it remains the group admin.
                admin_ids = OrganizationMember.objects.filter(
                    organization_id=membership.organization_id,
                    role=OrganizationMember.Role.ADMIN,
                    user__is_active=True,
                ).filter(Q(suspended_until__isnull=True) | Q(suspended_until__lte=timezone.now()))\
                    .values_list('user_id', flat=True)
                participant_ids = list(dict.fromkeys(
                    [request.user.pk, group_admin_membership.user_id] + [m.user_id for m in members] + list(admin_ids)
                ))
                ChatParticipant.objects.bulk_create(
                    [ChatParticipant(conversation=chat, user_id=user_id) for user_id in participant_ids]
                )
            chat = ChatConversation.objects.prefetch_related('participants__user').get(pk=chat.pk)
            publish_notification_refresh(
                chat.organization_id, participant_ids,
            )
            return Response(ChatConversationSerializer(chat, context={'request': request}).data, status=status.HTTP_201_CREATED)

        raise ValidationError({'kind': 'Choose direct or group chat'})


class ChatMessagesView(APIView):
    def get(self, request, chat_id):
        chat = accessible_chat(request, chat_id)
        records = ChatMessage.objects.filter(conversation=chat).select_related('sender', 'file_attachment__uploaded_by').prefetch_related('reactions')
        if chat.kind == ChatConversation.Kind.GROUP:
            participant = ChatParticipant.objects.get(conversation=chat, user=request.user)
            records = records.filter(created_at__gte=participant.joined_at)
        query = request.query_params.get('q', '').strip()
        if len(query) > 100:
            raise ValidationError({'q': 'Search text must contain at most 100 characters'})
        if query:
            records = records.filter(Q(body__icontains=query) | Q(file_attachment__original_name__icontains=query))
        before = request.query_params.get('before')
        before_id = request.query_params.get('before_id')
        paged = request.query_params.get('page')
        if paged is not None and paged != '1':
            raise ValidationError({'page': 'Use page=1 to request a paginated response'})
        if before_id is not None and not before:
            raise ValidationError({'before_id': 'Provide before with before_id'})
        if before is not None:
            try:
                value = parse_datetime(before)
            except ValueError:
                value = None
            if value is None or timezone.is_naive(value):
                raise ValidationError({'before': 'Use an ISO 8601 timestamp with timezone'})
            if before_id is not None:
                try:
                    cursor_id = UUID(before_id)
                except (TypeError, ValueError, AttributeError):
                    raise ValidationError({'before_id': 'Provide a valid message UUID'})
                records = records.filter(
                    Q(created_at__lt=value) | Q(created_at=value, id__lt=cursor_id)
                )
            else:
                records = records.filter(created_at__lt=value)
        rows = list(records.order_by('-created_at', '-id')[:51 if paged else 50])
        if paged:
            has_more = len(rows) > 50
            rows = rows[:50]
            oldest = rows[-1] if rows else None
            cursor = ({
                'before': oldest.created_at.isoformat(),
                'before_id': str(oldest.pk),
            } if has_more and oldest else None)
            rows.reverse()
            return Response({
                'items': ChatMessageSerializer(rows, many=True, context=self.history_context(request, chat, rows)).data,
                'has_more': has_more,
                'next_cursor': cursor,
            })
        rows.reverse()
        return Response(ChatMessageSerializer(rows, many=True, context=self.history_context(request, chat, rows)).data)

    @staticmethod
    def history_context(request, chat, rows):
        user_ids = {row.sender_id for row in rows}
        for row in rows:
            attachment = getattr(row, 'file_attachment', None)
            if attachment:
                user_ids.add(attachment.uploaded_by_id)
        return chat_serializer_context(request, chat.organization_id, user_ids)

    def post(self, request, chat_id):
        chat = accessible_chat(request, chat_id)
        body = str(request.data.get('body', '')).strip()
        if not body or len(body) > 4000:
            raise ValidationError({'body': 'Message must contain 1–4000 characters'})
        with transaction.atomic():
            if chat.kind == ChatConversation.Kind.DIRECT:
                ChatParticipant.objects.filter(
                    conversation=chat, deleted_at__isnull=False,
                ).update(deleted_at=None)
            reply_id = resolve_reply_target(request, visible_chat_messages(request, chat))
            message = ChatMessage.objects.create(conversation=chat, sender=request.user, body=body, reply_to_id=reply_id)
            ChatConversation.objects.filter(pk=chat.pk).update(updated_at=timezone.now())
            payload = ChatMessageSerializer(message, context={'request': request}).data
            transaction.on_commit(lambda: publish_chat_message(chat.pk, payload), robust=True)
            active_participants = list(ChatParticipant.objects.filter(
                conversation=chat,
                user__organization_memberships__organization_id=chat.organization_id,
                user__is_active=True,
            ).select_related('user').distinct())
            create_mentions(
                organization_id=chat.organization_id, sender_id=request.user.pk,
                body=body, eligible_users=[participant.user for participant in active_participants],
                chat_message=message,
            )
            recipients = [participant.user_id for participant in active_participants]
            transaction.on_commit(
                lambda: publish_notification_refresh(chat.organization_id, recipients), robust=True
            )
        return Response(payload, status=status.HTTP_201_CREATED)


def visible_chat_messages(request, chat):
    records = ChatMessage.objects.filter(conversation=chat)
    if chat.kind == ChatConversation.Kind.GROUP:
        participant = get_object_or_404(ChatParticipant, conversation=chat, user=request.user)
        records = records.filter(created_at__gte=participant.joined_at)
    return records


class ChatMessageDetailView(APIView):
    """Only the author may edit or soft-delete a message in a chat they can access."""

    def patch(self, request, chat_id, message_id):
        chat = accessible_chat(request, chat_id)
        body = str(request.data.get('body', '')).strip()
        if not body or len(body) > 4000:
            raise ValidationError({'body': 'Message must contain 1–4000 characters'})
        with transaction.atomic():
            message = get_object_or_404(
                visible_chat_messages(request, chat).select_for_update().select_related('sender'),
                pk=message_id,
            )
            if message.sender_id != request.user.id:
                raise PermissionDenied('Only the author can edit this message')
            if message.deleted_at:
                raise ValidationError({'detail': 'Deleted messages cannot be edited'})
            if message.card:
                raise ValidationError({'detail': 'Use the card controls to update this message.'})
            message.body = body
            message.edited_at = timezone.now()
            message.save(update_fields=['body', 'edited_at'])
            payload = ChatMessageSerializer(message, context={'request': request}).data
            transaction.on_commit(
                lambda: publish_chat_message(chat.pk, payload, action='message.updated')
            )
        return Response(payload)

    def delete(self, request, chat_id, message_id):
        chat = accessible_chat(request, chat_id)
        with transaction.atomic():
            message = get_object_or_404(
                visible_chat_messages(request, chat).select_for_update().select_related('sender'),
                pk=message_id,
            )
            if message.sender_id != request.user.id:
                raise PermissionDenied('Only the author can delete this message')
            if message.deleted_at is None:
                # Soft-delete without retaining deleted message contents.
                message.body = ''
                message.deleted_at = timezone.now()
                message.pinned_at = None
                message.card = None
                message.save(update_fields=['body', 'deleted_at', 'pinned_at', 'card'])
                message.reactions.all().delete()
                payload = ChatMessageSerializer(message, context={'request': request}).data
                transaction.on_commit(
                    lambda: publish_chat_message(chat.pk, payload, action='message.deleted')
                )
        return Response(status=status.HTTP_204_NO_CONTENT)


class ChatReactionView(APIView):
    """Toggle a supported emoji on a message visible to the active chat member."""
    ALLOWED_EMOJIS = ('👍', '✅', '👏', '🙏', '🤝', '🎉', '💡', '👌', '💯', '❤️', '😂', '👀')

    def post(self, request, chat_id, message_id):
        chat = accessible_chat(request, chat_id)
        emoji = request.data.get('emoji')
        if not isinstance(emoji, str) or emoji not in self.ALLOWED_EMOJIS:
            raise ValidationError({'emoji': 'Choose one of the supported reaction emojis'})
        with transaction.atomic():
            message = get_object_or_404(
                ChatMessage.objects.select_for_update(), pk=message_id, conversation=chat,
            )
            if message.deleted_at is not None:
                raise ValidationError({'detail': 'Cannot react to a deleted message'})
            if chat.kind == ChatConversation.Kind.GROUP:
                participant = ChatParticipant.objects.get(conversation=chat, user=request.user)
                if message.created_at < participant.joined_at:
                    raise PermissionDenied('This message predates your group membership')
            # Serialize changes under the message lock: one reaction per user.
            own = ChatReaction.objects.filter(message=message, user=request.user)
            same = own.filter(emoji=emoji).exists()
            own.delete()
            if not same:
                ChatReaction.objects.create(message=message, user=request.user, emoji=emoji)
            updated = ChatMessage.objects.select_related('sender').prefetch_related('reactions').get(pk=message.pk)
            payload = ChatMessageSerializer(updated, context={'request': request}).data
            transaction.on_commit(
                lambda: publish_chat_message(chat.pk, payload, action='message.updated')
            )
            author_is_active_participant = ChatParticipant.objects.filter(
                conversation=chat, user_id=message.sender_id, deleted_at__isnull=True,
            ).exists()
            if not same and message.sender_id != request.user.pk and author_is_active_participant:
                transaction.on_commit(lambda: publish_reaction_notification(
                    chat.organization_id, message.sender_id, chat.pk, chat.kind,
                    chat.title or ('Group chat' if chat.kind == ChatConversation.Kind.GROUP else 'Direct chat'),
                    request.user.full_name, emoji,
                ))
        return Response(payload)


class ChatReadView(APIView):
    """A read receipt advances only to a message the member actually names.

    The browser calls this after displaying the message. Never mark a whole
    conversation read just because its list endpoint was polled.
    """

    def post(self, request, chat_id):
        chat = accessible_chat(request, chat_id)
        message_id = request.data.get('message_id')
        if not message_id:
            raise ValidationError({'message_id': 'Provide the last displayed message ID'})
        message = get_object_or_404(
            ChatMessage, pk=message_id, conversation=chat,
        )
        with transaction.atomic():
            participant = ChatParticipant.objects.select_for_update().get(
                conversation=chat, user=request.user,
            )
            if message.created_at < participant.joined_at:
                raise ValidationError({'message_id': 'Message predates your membership'})
            if participant.last_read_at is None or message.created_at > participant.last_read_at:
                participant.last_read_at = message.created_at
                participant.save(update_fields=['last_read_at'])
                updated = True
            else:
                updated = False
            read_at = participant.last_read_at
            if updated:
                transaction.on_commit(
                    lambda: publish_chat_read(chat.pk, request.user.pk, read_at)
                )
        return Response({'last_read_at': read_at.isoformat()})

