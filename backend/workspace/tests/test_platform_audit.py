from datetime import timedelta
from django.contrib.auth import get_user_model
from django.test import Client, TestCase
from django.utils import timezone
from workspace.models import Organization, OrganizationMember, PlatformAuditEntry


class PlatformAuditTests(TestCase):
    def setUp(self):
        User=get_user_model()
        self.provider=User.objects.create_superuser('audit-provider@example.test','StrongProvider123!',full_name='Provider')
        self.member=User.objects.create_user('audit-member@example.test','StrongMember123!',full_name='Member')
        self.org=Organization.objects.create(name='Audit Customer',slug='audit-customer',created_by=self.member)
        self.other=Organization.objects.create(name='Other Customer',slug='other-customer',created_by=self.member)
        OrganizationMember.objects.create(organization=self.org,user=self.member,role='admin')
        self.client=Client()
        self.client.force_login(self.provider)
        self.url='/api/platform/audit/'

    def record(self,org,action):
        return PlatformAuditEntry.objects.create(organization=org,actor=self.provider,action=action,changes={'from':'old','to':'new'})

    def test_search_scope_period_and_export(self):
        company=self.record(self.org,'license_updated')
        global_row=self.record(None,'platform_settings_updated')
        old=self.record(self.other,'license_updated')
        PlatformAuditEntry.objects.filter(pk=old.pk).update(created_at=timezone.now()-timedelta(days=60))
        response=self.client.get(self.url)
        self.assertEqual(response.status_code,200,response.content)
        self.assertEqual(response.json()['total'],2)
        self.assertEqual(response.json()['items'][0]['company'],'Platform-wide')
        self.assertEqual(set(response.json()['actions']),{'license_updated','platform_settings_updated'})
        self.assertEqual(self.client.get(self.url,{'q':'Audit Customer'}).json()['items'][0]['id'],str(company.pk))
        self.assertEqual(self.client.get(self.url,{'scope':'platform'}).json()['items'][0]['id'],str(global_row.pk))
        self.assertEqual(self.client.get(self.url,{'company':self.org.pk}).json()['total'],1)
        self.assertEqual(self.client.get(self.url,{'days':0,'action':'license_updated'}).json()['total'],2)
        self.assertEqual(self.client.get(self.url,{'scope':'platform','company':self.org.pk}).status_code,400)
        export=self.client.get(self.url,{'days':0,'export':'true'}).json()
        self.assertEqual(export['total'],3)
        self.assertEqual(export['limit'],1000)
        self.assertEqual(len(export['items']),3)

    def test_global_settings_and_announcement_changes(self):
        result=self.client.patch('/api/platform/settings/',{'platform_name':'Renamed'},content_type='application/json')
        self.assertEqual(result.status_code,200,result.content)
        event=PlatformAuditEntry.objects.get(action='platform_settings_updated')
        self.assertIsNone(event.organization_id)
        self.assertEqual(event.changes['platform_name'],{'from':'TeamWorkspace','to':'Renamed'})
        result=self.client.post('/api/platform/announcements/',{'title':'Update','body':'A notice'},content_type='application/json')
        self.assertEqual(result.status_code,201,result.content)
        self.assertTrue(PlatformAuditEntry.objects.filter(action='announcement_published',organization__isnull=True).exists())

    def test_read_only_and_provider_only(self):
        self.assertEqual(self.client.post(self.url,{},content_type='application/json').status_code,405)
        self.client.force_login(self.member)
        self.assertEqual(self.client.get(self.url).status_code,403)
        self.assertEqual(self.client.get(self.url,{'export':'true'}).status_code,403)
