"""Deliver workspace events to explicit recipients' private conversations.

No visibility-based expansion, no group broadcast, no bypass of chat access.
Messages are ordinary durable chat messages authored by the initiating user.
"""
from django.db import transaction
from django.db.models import Q
from django.utils import timezone
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from .models import ChatConversation, ChatMessage, ChatParticipant, OrganizationMember
from .license_access import module_allowed
from .permissions import member_feature_allowed


def send_activity(organization_id, sender_id, recipient_ids, heading, lines=(), *, card=None):
    from .chat_views import chat_key, publish_chat_message
    from .serializers import ChatMessageSerializer
    from .notification_events import publish_notification_refresh
    requested = {str(uid) for uid in recipient_ids if uid and str(uid) != str(sender_id)}
    if not requested or not module_allowed(organization_id, 'chats'):
        return []
    active = Q(suspended_until__isnull=True) | Q(suspended_until__lte=timezone.now())
    members = OrganizationMember.objects.filter(
        active, organization_id=organization_id, user__is_active=True,
        user_id__in=requested | {str(sender_id)},
    ).select_related('user', 'organization')
    eligible = {str(m.user_id): m for m in members if member_feature_allowed(m, 'chats')}
    sender = eligible.get(str(sender_id))
    if sender is None:
        return []
    body = ('[Workspace activity] ' + heading + '\n' + '\n'.join(str(line) for line in lines if line)).strip()
    if len(body) > 4000:
        body = body[:3950] + '\n… Open the source module for full details.'
    delivered = []
    with transaction.atomic():
        for uid in sorted(requested & set(eligible)):
            target = eligible[uid]
            chat, _ = ChatConversation.objects.get_or_create(
                direct_key=chat_key(organization_id, sender.user_id, target.user_id),
                defaults={'organization_id': organization_id, 'kind': ChatConversation.Kind.DIRECT,
                          'created_by_id': sender.user_id},
            )
            if chat.organization_id != sender.organization_id or chat.kind != ChatConversation.Kind.DIRECT or chat.department_id:
                continue
            # A corrupt/legacy conversation must never disclose details to a third party.
            if chat.participants.exclude(user_id__in=[sender.user_id, target.user_id]).exists():
                continue
            for user_id in (sender.user_id, target.user_id):
                ChatParticipant.objects.get_or_create(conversation=chat, user_id=user_id)
            ChatParticipant.objects.filter(conversation=chat).update(deleted_at=None)
            message = ChatMessage.objects.create(conversation=chat, sender_id=sender.user_id, body=body,
                card=card or {'kind':'activity', 'heading':heading})
            ChatConversation.objects.filter(pk=chat.pk).update(updated_at=timezone.now())
            payload = ChatMessageSerializer(message, context={'organization_id': organization_id}).data
            transaction.on_commit(lambda cid=chat.pk, data=payload: publish_chat_message(cid, data), robust=True)
            delivered.append(target.user_id)
        if delivered:
            transaction.on_commit(lambda: publish_notification_refresh(organization_id, [sender.user_id, *delivered]), robust=True)
    return delivered


def summary(value, limit=240):
    value = ' '.join((value or '').split())
    return value if len(value) <= limit else value[:limit-1].rstrip() + '…'


def activity_card(heading, module, record_id):
    return {'kind':'activity', 'heading':heading, 'module':module, 'record_id':str(record_id)}


def task_activity(row, actor_id, heading='Task assigned', recipients=None):
    send_activity(row.organization_id, actor_id, [row.assignee_id] if recipients is None else recipients,
                  heading, [row.title, 'Priority: ' + row.priority, 'Status: ' + row.status.replace('_', ' '),
                            'Due: ' + str(row.due_date) if row.due_date else 'No deadline',
                            summary(row.description)], card=activity_card(heading, 'tasks', row.pk) if heading != 'Task removed' else None)


def meeting_activity(row, actor_id, heading='Meeting invitation', recipients=None):
    try:
        zone = ZoneInfo(row.time_zone)
    except (ValueError, ZoneInfoNotFoundError):
        zone = ZoneInfo('UTC')
    def date(value):
        return value.astimezone(zone).strftime('%d %b %Y, %I:%M %p')
    send_activity(row.organization_id, actor_id,
                  row.attendees.values_list('user_id', flat=True) if recipients is None else recipients,
                  heading, [row.title, 'Starts: ' + date(row.starts_at), 'Ends: ' + date(row.ends_at),
                            'Time zone: ' + str(zone), 'Agenda: ' + summary(row.agenda) if row.agenda else ''],
                  card=activity_card(heading, 'meetings', row.pk))
