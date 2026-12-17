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
