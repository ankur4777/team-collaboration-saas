import json
import tempfile
import zipfile
from pathlib import Path
from unittest.mock import patch
from django.contrib.auth import get_user_model
from django.test import Client, TestCase
from workspace import company_backups as archives, backup_storage as storage
from workspace.models import Organization, OrganizationMember, ChatConversation, ChatMessage


class CompanyBackupTests(TestCase):
    def setUp(self):
        user = get_user_model()
        self.admin = user.objects.create_superuser('provider@example.test', 'AdminPass123!', full_name='Provider')
        self.first = user.objects.create_user('first@example.test', 'UserPass123!', full_name='First')
        self.second = user.objects.create_user('second@example.test', 'UserPass123!', full_name='Second')
        self.a = Organization.objects.create(name='Company A', slug='company-a', created_by=self.first)
        self.b = Organization.objects.create(name='Company B', slug='company-b', created_by=self.second)
        for company, employee, body in ((self.a,self.first,'A private message'),(self.b,self.second,'B private message')):
            OrganizationMember.objects.create(organization=company,user=employee)
            chat = ChatConversation.objects.create(organization=company,kind='group',created_by=employee)
            ChatMessage.objects.create(conversation=chat,sender=employee,body=body)
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        env = patch.object(storage, 'root_path', return_value=Path(temp.name))
        env.start()
        self.addCleanup(env.stop)

    def test_scoped_archive_and_separate_storage(self):
        record = archives.create(self.a.pk.hex)
        self.assertEqual(record['company_id'],str(self.a.pk))
        self.assertFalse(record['restorable'])
        self.assertEqual(storage.backup_records(), [])
        with zipfile.ZipFile(archives.directory(record['id']) / 'company.zip') as bundle:
            chat = json.loads(bundle.read('data/workspace.chatmessage.json'))
            self.assertEqual([row['fields']['body'] for row in chat], ['A private message'])
            profiles = json.loads(bundle.read('data/member_profiles.json'))
            self.assertEqual([row['email'] for row in profiles], ['first@example.test'])
            self.assertNotIn('password', profiles[0])
        self.assertEqual(archives.verify(record['id'])['sha256'],record['sha256'])
        archives.delete(record['id'])
        self.assertFalse(archives.records())
        self.assertTrue(Organization.objects.filter(pk=self.b.pk).exists())

    def test_only_platform_admin_can_list(self):
        client = Client()
        client.force_login(self.first)
        self.assertEqual(client.get('/api/platform/company-backups/').status_code,403)
        client.force_login(self.admin)
        self.assertEqual(client.get('/api/platform/company-backups/').status_code,200)

    def test_recovery_test_rollback_and_company_safety_archive(self):
        from workspace import company_recovery as recovery
        from workspace.models import EmployeeTask, ChatParticipant
        first_chat = ChatConversation.objects.get(organization=self.a)
        ChatParticipant.objects.create(conversation=first_chat,user=self.first)
        task = EmployeeTask.objects.create(organization=self.a,assignee=self.first,assigned_by=self.first,title='Original task')
        backup = archives.create(self.a.pk.hex)
        msg = ChatMessage.objects.get(conversation=first_chat)
        ChatMessage.objects.filter(pk=msg.pk).update(body='Current message')
        EmployeeTask.objects.filter(pk=task.pk).update(title='Current task')
        extra = ChatMessage.objects.create(conversation=first_chat,sender=self.first,body='Newer message')
        self.assertEqual(recovery.drill(backup['id'])['eligible'],2)
        msg.refresh_from_db()
        task.refresh_from_db()
        self.assertEqual(msg.body,'Current message')
        self.assertEqual(task.title,'Current task')
        result = recovery.restore(backup['id'])
        msg.refresh_from_db()
        task.refresh_from_db()
        self.assertEqual(msg.body,'A private message')
        self.assertEqual(task.title,'Original task')
        self.assertTrue(ChatMessage.objects.filter(pk=extra.pk).exists())
        self.assertEqual(ChatMessage.objects.get(conversation__organization=self.b).body,'B private message')
        safety = archives.manifest(result['safety_backup_id'])
        self.assertEqual(safety['backup_type'],'safety')
        with zipfile.ZipFile(archives.directory(safety['id'])/'company.zip') as bundle:
            self.assertIn('Current message',bundle.read('data/workspace.chatmessage.json').decode())

    def test_bulk_delete_company_archives(self):
        first = archives.create(self.a.pk.hex)
        second = archives.create(self.b.pk.hex)
        result = archives.delete_many([first['id'],second['id']])
        self.assertEqual(len(result['deleted_ids']),2)
        self.assertEqual(archives.records(),[])


    def test_retention_only_removes_expired_verified_archives_for_selected_company(self):
        from datetime import timedelta
        from django.utils import timezone
        from workspace import backup_control as control
        def age(company, days, **kwargs):
            row = archives.create(company.pk.hex, **kwargs)
            row['created_at'] = (timezone.now() - timedelta(days=days)).isoformat()
            storage.manifest_write(archives.directory(row['id']), row)
            return row['id']
        fresh = age(self.a, 1)
        minimum = age(self.a, 16)
        expired = age(self.a, 25)
        safety = age(self.a, 30, backup_type='safety')
        other = age(self.b, 40)
        config = {**control.DEFAULT_POLICY, 'retention_days': 14, 'keep_count': 2}
        result = archives.prune(self.a.pk, config, [fresh])
        self.assertEqual(result['removed_ids'], [expired])
        self.assertEqual({row['id'] for row in archives.records()}, {fresh, minimum, safety, other})

    def test_legacy_schedule_does_not_opt_into_retention_and_disabled_settings_persist(self):
        from workspace import backup_control as control
        with tempfile.TemporaryDirectory() as temp, patch.object(control, 'root_path', return_value=Path(temp)):
            key = str(self.a.pk)
            old = control.save_company_schedule(key, {'enabled': True})
            self.assertFalse(old[key]['retention_configured'])
            saved = control.save_company_schedule(key, {'enabled': False, 'retention_days': 30, 'keep_count': 4})
            self.assertIsNone(saved[key]['next_run'])
            self.assertTrue(saved[key]['retention_configured'])
            self.assertEqual(saved[key]['policy']['retention_days'], 30)
            self.assertEqual(saved[key]['policy']['keep_count'], 4)
            self.assertNotIn(str(self.b.pk), saved)
