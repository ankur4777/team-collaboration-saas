"""Chat collaboration cards; all writes are participant-scoped and atomic."""
from django.db import transaction
from django.db.models import Q
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import serializers
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.response import Response
from rest_framework.views import APIView

from .models import ChatConversation, ChatMessage, ChatParticipant, OrganizationMember
from .chat_views import accessible_chat, visible_chat_messages, publish_chat_message
from .serializers import ChatMessageSerializer
from .notification_events import publish_notification_refresh
from .activity_chat import send_activity


class CardInput(serializers.Serializer):
    kind = serializers.ChoiceField(choices=['poll', 'checklist', 'note', 'approval'])
    title = serializers.CharField(max_length=180)
    items = serializers.ListField(child=serializers.CharField(max_length=200), min_length=1, max_length=12, required=False)
    text = serializers.CharField(max_length=2500, allow_blank=True, required=False)
    recipient_id = serializers.UUIDField(required=False)

    def validate(self, data):
        kind = data['kind']
        allowed = {'kind','title'} | ({'items'} if kind in ('poll','checklist') else {'text','recipient_id'} if kind == 'approval' else {'text'})
        if set(data) - allowed or set(self.initial_data) - allowed:
            raise serializers.ValidationError('Unsupported card fields.')
        if kind == 'poll' and (len(data.get('items', [])) < 2 or len(set(data['items'])) != len(data['items'])):
            raise serializers.ValidationError('Provide two or more distinct poll options.')
        if kind == 'checklist' and not data.get('items'):
            raise serializers.ValidationError('Add at least one checklist item.')
        if kind == 'approval' and not data.get('recipient_id'):
            raise serializers.ValidationError('Select an approver.')
        return data


def card_body(card):
    kind = card['kind']
    title = card['title']
    if kind in ('poll','checklist'):
        return (kind.title()+': '+title+'\n'+'\n'.join(card['items']))[:4000]
    return (('Approval request' if kind == 'approval' else 'Shared note')+': '+title+'\n'+card.get('text',''))[:4000]


def publish(chat, message, request, *, updated=False):
    payload = ChatMessageSerializer(message, context={'request':request, 'organization_id':chat.organization_id}).data
    transaction.on_commit(lambda: publish_chat_message(chat.pk, payload, action='message.updated' if updated else 'message'), robust=True)
    if not updated:
        recipients = list(chat.participants.values_list('user_id', flat=True))
        transaction.on_commit(lambda: publish_notification_refresh(chat.organization_id, recipients), robust=True)
    return payload


class ChatCardsView(APIView):
    @transaction.atomic
    def post(self, request, chat_id):
        chat = accessible_chat(request, chat_id)
        form = CardInput(data=request.data)
        form.is_valid(raise_exception=True)
        data = dict(form.validated_data)
        kind = data['kind']
        card = {'kind':kind, 'title':data['title'], 'revision':1}
        if kind in ('poll','checklist'):
            card['items'] = data['items']
            card['votes' if kind == 'poll' else 'checked'] = {} if kind == 'poll' else []
        else:
            card['text'] = data.get('text','')
        if kind == 'approval':
            from .department_hod import head_department
            recipient = data['recipient_id']
            if recipient == request.user.pk or not chat.participants.filter(user_id=recipient).exists():
                raise ValidationError('Choose another participant in this conversation.')
            member = OrganizationMember.objects.filter(
                Q(suspended_until__isnull=True)|Q(suspended_until__lte=timezone.now()),
                organization_id=chat.organization_id,user_id=recipient,user__is_active=True,
            ).select_related('user').first()
            if not member or (member.role != OrganizationMember.Role.ADMIN and not head_department(member)):
                raise PermissionDenied('Choose an active workspace admin or HOD.')
            if member.role != OrganizationMember.Role.ADMIN and not OrganizationMember.objects.filter(
                organization_id=chat.organization_id,user=request.user,department_id=member.department_id
            ).exists():
                raise PermissionDenied('Choose your own department HOD or a workspace admin.')
            card.update(approver_id=str(recipient),status='pending')
            delivered = send_activity(chat.organization_id,request.user.pk,[recipient],'Approval request',
                                      [card['title'],card['text']],card=card)
            if not delivered:
                raise ValidationError('The selected approver cannot receive chat messages.')
            return Response({'delivered':len(delivered)},status=201)
        if chat.kind == ChatConversation.Kind.DIRECT:
            chat.participants.update(deleted_at=None)
        message = ChatMessage.objects.create(conversation=chat,sender=request.user,body=card_body(card),card=card)
        ChatConversation.objects.filter(pk=chat.pk).update(updated_at=timezone.now())
        return Response({'message':publish(chat,message,request)},status=201)


class ChatCardDetailView(APIView):
    @transaction.atomic
    def patch(self, request, chat_id, message_id):
        chat = accessible_chat(request, chat_id)
        message = get_object_or_404(visible_chat_messages(request,chat).select_for_update().filter(deleted_at__isnull=True),pk=message_id)
        card = message.card
        if not card or card.get('kind') == 'activity':
            raise ValidationError('This message is not an interactive card.')
        kind = card['kind']
        uid = str(request.user.pk)
        if kind in ('poll','checklist'):
            index = request.data.get('index')
            if set(request.data) != {'index'} or type(index) is not int or not 0 <= index < len(card['items']):
                raise ValidationError('Choose a valid option.')
            if kind == 'poll':
                votes = card['votes']
                if votes.get(uid) == index:
                    votes.pop(uid)
                else:
                    votes[uid] = index
            else:
                checked = set(card['checked'])
                checked.symmetric_difference_update({index})
                card['checked'] = sorted(checked)
        elif kind == 'note':
            if set(request.data) != {'text','revision'}:
                raise ValidationError('Provide text and revision.')
            if request.data['revision'] != card['revision']:
                return Response({'detail':'This note has changed. Reopen editing to use the latest version.'},status=409)
            card['text'] = serializers.CharField(max_length=2500,allow_blank=True).run_validation(request.data['text'])
            message.body = card_body(card)
        elif kind == 'approval':
            if uid != card['approver_id']:
                raise PermissionDenied('Only the selected approver can decide.')
            from .department_hod import head_department
            member = OrganizationMember.objects.select_related('user').get(organization_id=chat.organization_id,user=request.user)
            if member.role != OrganizationMember.Role.ADMIN and not head_department(member):
                raise PermissionDenied('Approval permission is no longer available.')
            if card['status'] != 'pending':
                raise ValidationError('This request has already been decided.')
            if set(request.data) != {'status'} or request.data['status'] not in ('approved','declined'):
                raise ValidationError('Choose approve or decline.')
            card['status'] = request.data['status']
        else:
            raise ValidationError('Unsupported card.')
        card['revision'] += 1
        message.card = card
        message.save(update_fields=['card','body'])
        return Response(publish(chat,message,request,updated=True))
