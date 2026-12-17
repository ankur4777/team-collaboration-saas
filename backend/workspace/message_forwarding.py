"""Explicit text forwarding within a single active workspace."""
from uuid import UUID
from django.db import transaction
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework.exceptions import ValidationError
from rest_framework.response import Response
from rest_framework.views import APIView
from .models import Channel, ChatConversation, ChatMessage, ChatParticipant, Message, TeamMember
from .permissions import get_active_membership, require_channel_writable, channel_access_filter, channel_joined_at, channel_team_members, member_feature_allowed
from .chat_views import publish_chat_message, department_chat_filter
from .license_access import module_allowed, require_module
from .views import broadcast_message
from .notification_events import publish_notification_refresh
from .serializers import ChatMessageSerializer, MessageSerializer
from .models import PrivateAttachment
from django.core.files.base import ContentFile


def chat_rows(member, user):
    org = member.organization_id
    rows = ChatConversation.objects.filter(organization_id=org, participants__user=user, participants__deleted_at__isnull=True).filter(department_chat_filter(member))
    return rows if module_allowed(org, 'chats') and member_feature_allowed(member, 'chats') else rows.none()


def channel_rows(member, user):
    org = member.organization_id
    rows = Channel.objects.filter(team__organization_id=org, team__members__user=user).filter(channel_access_filter(user.pk))
    return rows if module_allowed(org, 'teams') and member_feature_allowed(member, 'teams') else rows.none()


def parse_location(data, prefix):
    kind = data.get(prefix + '_kind')
    if kind not in ('chat', 'channel'):
        raise ValidationError({prefix: 'Choose a chat or channel'})
    try:
        return kind, UUID(str(data.get(prefix + '_id')))
    except (ValueError, TypeError):
        raise ValidationError({prefix: 'Invalid conversation identifier'})


class ForwardDestinationsView(APIView):
    def get(self, request):
        member = get_active_membership(request)
        org = member.organization_id
        user = request.user
        chats = chat_rows(member, user).prefetch_related('participants__user').order_by('-updated_at')[:200]
        channels = channel_rows(member, user).filter(archived_at__isnull=True, team__archived_at__isnull=True).select_related('team').order_by('team__name', 'name')[:200]
        results = []
        for chat in chats:
            name = chat.title if chat.kind == ChatConversation.Kind.GROUP else next(
                (p.user.full_name for p in chat.participants.all() if p.user_id != user.pk), 'Direct conversation')
            results.append({'kind': 'chat', 'id': str(chat.pk), 'label': name})
        results.extend({'kind': 'channel', 'id': str(ch.pk), 'label': f'{ch.team.name} / #{ch.name}'} for ch in channels)
        return Response(results)


class ForwardMessageView(APIView):
    @transaction.atomic
    def post(self, request):
        member = get_active_membership(request)
        org = member.organization_id
        user = request.user
        source_kind, source_id = parse_location(request.data, 'source')
        dest_kind, dest_id = parse_location(request.data, 'destination')
        require_module(org, 'chats' if source_kind == 'chat' else 'teams')
        require_module(org, 'chats' if dest_kind == 'chat' else 'teams')
        try:
            message_id = UUID(str(request.data.get('message_id')))
        except (ValueError, TypeError):
            raise ValidationError({'message_id': 'Invalid message identifier'})
        from rest_framework.exceptions import PermissionDenied
        if not member_feature_allowed(member, 'chats' if source_kind == 'chat' else 'teams') or not member_feature_allowed(member, 'chats' if dest_kind == 'chat' else 'teams'):
            raise PermissionDenied('This HOD feature has been disabled.',code='module_disabled')
        if source_kind == 'chat':
            source = get_object_or_404(chat_rows(member, user), pk=source_id)
            joined = get_object_or_404(ChatParticipant, conversation=source, user=user).joined_at
            original = get_object_or_404(ChatMessage.objects.select_for_update(), pk=message_id,
                                         conversation=source, deleted_at__isnull=True, created_at__gte=joined)
        else:
            source = get_object_or_404(channel_rows(member, user), pk=source_id)
            joined = channel_joined_at(source, user.pk)
            original = get_object_or_404(Message.objects.select_for_update(), pk=message_id,
                                         channel=source, deleted_at__isnull=True, created_at__gte=joined)
        source_department_id = source.department_id if source_kind == 'chat' else None
        if source_department_id and dest_kind != 'chat':
            raise PermissionDenied('Department group content can only be forwarded within the same department.')
        attachment = PrivateAttachment.objects.filter(chat_message=original).first() if source_kind == 'chat' else None
        if attachment and dest_kind != 'chat':
            raise ValidationError({'destination': 'Forward files to a chat or group.'})
        if not original.body.strip() and not attachment:
            raise ValidationError({'message_id': 'Only nonempty text messages can be forwarded'})
        # A new, explicit copy; never expose source IDs, author, or reply metadata.
        if dest_kind == 'chat':
            dest = get_object_or_404(chat_rows(member, user), pk=dest_id)
            if source_department_id and dest.department_id != source_department_id:
                raise PermissionDenied('Department group content can only be forwarded within the same department.')
            message = ChatMessage.objects.create(conversation=dest, sender=user, body=original.body, is_forwarded=True)
            if attachment:
                try:
                    with attachment.file.open('rb') as source:
                        contents = source.read()
                except OSError:
                    raise ValidationError({'message_id': 'The original file is no longer available.'})
                PrivateAttachment.objects.create(organization_id=org, chat=dest, chat_message=message,
                    uploaded_by=user, original_name=attachment.original_name, content_type=attachment.content_type,
                    size=attachment.size, file=ContentFile(contents, name=attachment.original_name))
            ChatConversation.objects.filter(pk=dest.pk).update(updated_at=timezone.now())
            payload = ChatMessageSerializer(message, context={'request': request}).data
            recipients = list(ChatParticipant.objects.filter(
                conversation=dest, user__is_active=True,
                user__organization_memberships__organization_id=org,
            ).values_list('user_id', flat=True).distinct())
            transaction.on_commit(lambda: publish_chat_message(dest.pk, payload))
        else:
            dest = get_object_or_404(channel_rows(member, user).select_related('team'), pk=dest_id)
            require_channel_writable(dest)
            message = Message.objects.create(channel=dest, sender=user, body=original.body, is_forwarded=True)
            payload = MessageSerializer(message, context={'request': request}).data
            recipients = list(channel_team_members(dest).filter(
                user__is_active=True,
                user__organization_memberships__organization_id=org,
            ).values_list('user_id', flat=True).distinct())
            transaction.on_commit(lambda: broadcast_message(dest.pk, payload))
        # Mentions in forwarded text are not re-triggered.
        transaction.on_commit(lambda: publish_notification_refresh(org, recipients))
        return Response({'kind': dest_kind, 'destination_id': str(dest.pk), 'message': payload}, status=201)

