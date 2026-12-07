from django.db import migrations
from django.db.models import Q
from django.utils import timezone


def add_workspace_admins_to_existing_groups(apps, schema_editor):
    OrganizationMember = apps.get_model('workspace', 'OrganizationMember')
    ChatConversation = apps.get_model('workspace', 'ChatConversation')
    ChatParticipant = apps.get_model('workspace', 'ChatParticipant')
    database = schema_editor.connection.alias
    active_admins = OrganizationMember.objects.using(database).filter(
        role='admin', user__is_active=True,
    ).filter(Q(suspended_until__isnull=True) | Q(suspended_until__lte=timezone.now()))
    for admin in active_admins.values('organization_id', 'user_id').iterator():
        group_ids = ChatConversation.objects.using(database).filter(
            organization_id=admin['organization_id'], kind='group',
        ).exclude(participants__user_id=admin['user_id']).values_list('id', flat=True)
        ChatParticipant.objects.using(database).bulk_create(
            [ChatParticipant(conversation_id=group_id, user_id=admin['user_id'])
             for group_id in group_ids.iterator()],
            ignore_conflicts=True,
            batch_size=500,
        )


class Migration(migrations.Migration):
    dependencies = [('workspace', '0047_deleted_group_history')]

    operations = [
        migrations.RunPython(add_workspace_admins_to_existing_groups, migrations.RunPython.noop),
    ]
