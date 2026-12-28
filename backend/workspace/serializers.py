from pathlib import Path

from django.utils import timezone
from rest_framework import serializers
from .models import User, Organization, OrganizationMember, Team, Channel, Message, ChatConversation, ChatParticipant, ChatMessage

def chat_serializer_context(request, organization_id, user_ids):
    """Populate the request-local display caches in one tenant-scoped query."""
    from .designations import display_designation
    ids = set(user_ids)
    org = str(organization_id)
    titles = {(org, str(uid)): '' for uid in ids}
    departments = titles.copy()
    heads = titles.copy()
    admin_flags = {(org, str(uid)): False for uid in ids}
    roles = titles.copy()
    now = timezone.now()
    members = OrganizationMember.objects.filter(
        organization_id=organization_id, user_id__in=ids,
    ).select_related('user', 'department', 'headed_department')
    for member in members:
        key = (org, str(member.user_id))
        titles[key] = display_designation(member)
        departments[key] = member.department.name.strip() if member.department_id else ''
        admin_flags[key] = member.role == OrganizationMember.Role.ADMIN
        roles[key] = 'admin' if admin_flags[key] else 'senior' if member.is_senior else 'member'
        head = getattr(member, 'headed_department', None)
        if (member.role == OrganizationMember.Role.MEMBER and member.user.is_active
                and (not member.suspended_until or member.suspended_until <= now)
                and head and head.pk == member.department_id
                and head.organization_id == organization_id):
            heads[key] = head.name
    return {'request': request, 'organization_id': organization_id,
            '_employee_job_titles': titles, '_employee_departments': departments,
            '_employee_hod_departments': heads, '_chat_admin_flags': admin_flags, '_employee_roles': roles}


def workspace_avatar_url(user, organization_id):
    if not organization_id or not user.is_active or not user.avatar:
        return None
    return f'/api/workspace-profiles/{organization_id}/{user.pk}/avatar/?v={Path(user.avatar.name).stem}'


class UserSerializer(serializers.ModelSerializer):
    avatar_url = serializers.SerializerMethodField()
    workspace_role = serializers.SerializerMethodField()

    def organization_id(self):
        request = self.context.get('request')
        return self.context.get('organization_id') or (request.session.get('active_organization_id') if request is not None else None)

    def get_avatar_url(self, user):
        return workspace_avatar_url(user, self.organization_id())

    def get_workspace_role(self, user):
        org_id = self.organization_id()
        if not org_id:
            return ''
        cache = self.context.setdefault('_employee_roles', {})
        key = (str(org_id), str(user.pk))
        if key not in cache:
            row = OrganizationMember.objects.filter(organization_id=org_id, user_id=user.pk).values_list('role', 'is_senior').first()
            cache[key] = ('admin' if row[0] == OrganizationMember.Role.ADMIN else 'senior' if row[1] else 'member') if row else ''
        return cache[key]
    job_title = serializers.SerializerMethodField()
    department = serializers.SerializerMethodField()
    hod_department = serializers.SerializerMethodField()

    def get_job_title(self, user):
        request = self.context.get('request')
        organization_id = self.context.get('organization_id')
        if organization_id is None and request is not None:
            organization_id = request.session.get('active_organization_id')
        if not organization_id:
            return ''
        cache = self.context.setdefault('_employee_job_titles', {})
        key = (str(organization_id), str(user.pk))
        if key not in cache:
            row = (OrganizationMember.objects.filter(organization_id=organization_id, user_id=user.pk)
                   .values_list('job_title', 'role').first())
            title = str(row[0] or '').strip() if row else ''
            if '@' in title:
                title = ''
            cache[key] = title or ('Admin' if row and row[1] == OrganizationMember.Role.ADMIN else '')
        return cache[key]

    def get_department(self, user):
        request = self.context.get('request')
        organization_id = self.context.get('organization_id')
        if organization_id is None and request is not None:
            organization_id = request.session.get('active_organization_id')
        if not organization_id:
            return ''
        cache = self.context.setdefault('_employee_departments', {})
        key = (str(organization_id), str(user.pk))
        if key not in cache:
            name = (OrganizationMember.objects.filter(
                organization_id=organization_id, user_id=user.pk,
            ).values_list('department__name', flat=True).first() or '').strip()
            cache[key] = name
        return cache[key]

    def get_hod_department(self, user):
        request = self.context.get('request')
        org_id = self.context.get('organization_id')
        if org_id is None and request is not None:
            org_id = request.session.get('active_organization_id')
        if not org_id:
            return ''
        cache = self.context.setdefault('_employee_hod_departments', {})
        key = (str(org_id), str(user.pk))
        if key not in cache:
            from .designations import hod_department_name
            member = OrganizationMember.objects.filter(organization_id=org_id, user_id=user.pk).select_related('user').first()
            cache[key] = hod_department_name(member)
        return cache[key]

    class Meta:
        model = User
        fields = ('id', 'email', 'full_name', 'job_title', 'department', 'hod_department', 'avatar_url', 'workspace_role')

class OrganizationSerializer(serializers.ModelSerializer):
    class Meta:
        model = Organization
        fields = ('id', 'name', 'slug', 'created_at')

class OrganizationMemberSerializer(serializers.ModelSerializer):
    user = serializers.SerializerMethodField()
    suspension_reason = serializers.SerializerMethodField()

    def get_user(self, member):
        return UserSerializer(member.user, context={'organization_id': member.organization_id}).data

    def get_suspension_reason(self, member):
        return member.suspension_reason if self.context.get('can_manage') else ''

    class Meta:
        model = OrganizationMember
        fields = ('id', 'role', 'joined_at', 'job_title', 'department_id',
                  'suspended_until', 'suspension_reason', 'user')

class TeamSerializer(serializers.ModelSerializer):
    class Meta:
        model = Team
        fields = ('id', 'name', 'description', 'created_at', 'archived_at')

class ChannelSerializer(serializers.ModelSerializer):
    class Meta:
        model = Channel
        fields = ('id', 'name', 'description', 'created_at', 'archived_at', 'is_private')

class MessageSerializer(serializers.ModelSerializer):
    reply_to_id = serializers.UUIDField(read_only=True, allow_null=True)
    sender = UserSerializer(read_only=True)
    class Meta:
        model = Message
        fields = ('id', 'body', 'created_at', 'edited_at', 'deleted_at', 'sender', 'reply_to_id', 'is_forwarded', 'pinned_at')


class ChatParticipantSerializer(serializers.ModelSerializer):
    user = serializers.SerializerMethodField()
    is_workspace_admin = serializers.SerializerMethodField()

    def get_user(self, participant):
        user = participant.user
        data = dict(UserSerializer(user, context={**self.context, 'organization_id': participant.conversation.organization_id}).data)
        data['avatar_url'] = (
            f'/api/chats/{participant.conversation_id}/profiles/{user.pk}/avatar/'
            f'?v={Path(user.avatar.name).stem}'
            if user.avatar and user.is_active else None
        )
        return data

    def get_is_workspace_admin(self, participant):
        organization_id = participant.conversation.organization_id
        key = (str(organization_id), str(participant.user_id))
        cache = self.context.setdefault('_chat_admin_flags', {})
        if key not in cache:
            cache[key] = OrganizationMember.objects.filter(
                organization_id=organization_id, user_id=participant.user_id,
                role=OrganizationMember.Role.ADMIN,
            ).exists()
        return cache[key]

    class Meta:
        model = ChatParticipant
        fields = ('user', 'joined_at', 'last_read_at', 'is_workspace_admin')


class ChatConversationSerializer(serializers.ModelSerializer):
    department_id = serializers.UUIDField(read_only=True, allow_null=True)
    latest_incoming = serializers.SerializerMethodField()
    participants = ChatParticipantSerializer(many=True, read_only=True)
    created_by = UserSerializer(read_only=True)
    unread_count = serializers.SerializerMethodField()
    archived_at = serializers.SerializerMethodField()
    is_muted = serializers.SerializerMethodField()
    is_pinned = serializers.SerializerMethodField()
    can_delete = serializers.SerializerMethodField()
    can_manage_group = serializers.SerializerMethodField()

    def get_membership(self, obj):
        request = self.context.get('request')
        if not request or not request.user.is_authenticated:
            return None
        cache = self.context.setdefault('_management_memberships', {})
        key = (obj.organization_id, request.user.pk)
        if key not in cache:
            cache[key] = OrganizationMember.objects.filter(
                organization_id=obj.organization_id, user=request.user,
            ).first()
        return cache[key]

    def get_can_delete(self, obj):
        from .directory import can_delete_group
        member = self.get_membership(obj)
        return bool(member and can_delete_group(member, obj))

    def get_can_manage_group(self, obj):
        if obj.kind != 'group':
            return False
        member = self.get_membership(obj)
        if member and obj.department_id and member.role != OrganizationMember.Role.ADMIN:
            # Department groups are managed through the scoped HOD group API.
            return False
        return bool(member and (
            member.role == OrganizationMember.Role.ADMIN or obj.created_by_id == member.user_id
        ))

    def get_preference(self, obj, field):
        request = self.context.get('request')
        if not request or not request.user.is_authenticated:
            return False
        return next((getattr(p, field) for p in obj.participants.all() if p.user_id == request.user.pk), False)

    def get_is_muted(self, obj):
        return self.get_preference(obj, 'is_muted')

    def get_is_pinned(self, obj):
        return self.get_preference(obj, 'is_pinned')

    def get_archived_at(self, obj):
        request = self.context.get('request')
        if request and request.user.is_authenticated:
            participant = next((p for p in obj.participants.all() if p.user_id == request.user.pk), None)
            if participant and participant.archived_at:
                return participant.archived_at.isoformat()
        return None

    class Meta:
        model = ChatConversation
        fields = ('id', 'kind', 'title', 'department_id', 'created_at', 'updated_at', 'created_by', 'participants', 'unread_count', 'latest_incoming', 'archived_at', 'is_muted', 'is_pinned', 'can_delete', 'can_manage_group')

    def get_latest_incoming(self, obj):
        request = self.context.get('request')
        identity = getattr(obj, 'alert_message_id', None)
        stamp = getattr(obj, 'alert_message_at', None)
        if not request or not request.user.is_authenticated or not identity or not stamp:
            return None
        member = next((p for p in obj.participants.all() if p.user_id == request.user.pk), None)
        if not member or stamp < member.joined_at or member.deleted_at:
            return None
        return {'id': str(identity), 'created_at': stamp.isoformat()}

    def get_unread_count(self, obj):
        request = self.context.get('request')
        if request is None or not request.user.is_authenticated:
            return 0
        current = next((member for member in obj.participants.all()
                        if member.user_id == request.user.pk), None)
        if current is None:
            return 0
        counts = self.context.get('_chat_unread_counts')
        if counts is not None:
            return counts.get(obj.pk, 0)
        baseline = max(filter(None, (current.joined_at, current.last_read_at)))
        return obj.messages.filter(
            created_at__gt=baseline, deleted_at__isnull=True,
        ).exclude(sender_id=request.user.pk).count()


class ChatMessageSerializer(serializers.ModelSerializer):
    card = serializers.SerializerMethodField()

    def get_card(self, obj):
        return None if obj.deleted_at else obj.card

    reply_to_id = serializers.UUIDField(read_only=True, allow_null=True)
    sender = serializers.SerializerMethodField()
    reactions = serializers.SerializerMethodField()
    attachment = serializers.SerializerMethodField()

    def get_sender(self, obj):
        # Resolve the designation in the conversation's workspace rather than
        # relying on session state, so workspace admins and employees see the
        # correct workspace-specific title on chat messages.
        org_id = self.context.get('organization_id') or obj.conversation.organization_id
        return UserSerializer(
            obj.sender,
            context={**self.context, 'organization_id': org_id},
        ).data

    def get_attachment(self, obj):
        if obj.deleted_at:
            return None
        from .models import PrivateAttachment
        try:
            row = obj.file_attachment
        except PrivateAttachment.DoesNotExist:
            return None
        return {'id': str(row.pk), 'name': row.original_name, 'size': row.size,
                'content_type': row.content_type, 'created_at': row.created_at.isoformat(),
                'uploaded_by': UserSerializer(row.uploaded_by, context=self.context).data}

    def get_reactions(self, obj):
        if obj.deleted_at is not None:
            return []
        groups = {}
        for reaction in obj.reactions.all():
            row = groups.setdefault(
                reaction.emoji, {'emoji': reaction.emoji, 'count': 0, 'user_ids': []}
            )
            row['count'] += 1
            row['user_ids'].append(str(reaction.user_id))
        return sorted(groups.values(), key=lambda row: row['emoji'])

    class Meta:
        model = ChatMessage
        fields = ('id', 'body', 'created_at', 'edited_at', 'deleted_at', 'sender', 'reactions', 'reply_to_id', 'is_forwarded', 'pinned_at', 'attachment', 'card')

