import uuid
from datetime import timedelta
from django.contrib.auth import get_user_model
from django.test import Client, TestCase
from django.utils import timezone
from workspace.models import Organization, OrganizationMember, CompanyLicense, BillingInvoice, SupportTicket


class PlatformNotificationsTests(TestCase):
    def setUp(self):
        User=get_user_model()
        self.provider=User.objects.create_superuser('notice-provider@example.test','StrongProvider123!',full_name='Provider')
        self.user=User.objects.create_user('notice-user@example.test','StrongMember123!',full_name='Member')
        self.org=Organization.objects.create(name='Notice customer',slug='notice-customer',created_by=self.user)
        self.other=Organization.objects.create(name='Other customer',slug='notice-other',created_by=self.user)
        OrganizationMember.objects.create(organization=self.org,user=self.user)
        self.client=Client()
        self.client.force_login(self.provider)
        self.member=Client()
        self.member.force_login(self.user)
        session=self.member.session
        session['active_organization_id']=str(self.org.pk)
        session.save()
        self.url='/api/platform/announcements/'
        self.workspace=f'/api/workspace-announcements/{self.org.pk}/'

    def publish(self, org=None, **kwargs):
        return self.client.post(self.url,{'organization_id':str(org.pk) if org else None,
            'title':'Service update','body':'An announcement','severity':'info',**kwargs},content_type='application/json')

    def test_announcements_scope_withdrawal_and_permissions(self):
        CompanyLicense.objects.create(organization=self.org,status='suspended')
        global_row=self.publish().json()
        own=self.publish(self.org,title='Own company').json()
        other=self.publish(self.other,title='Other company').json()
        response=self.member.get(self.workspace)
        self.assertEqual(response.status_code,200,response.content)
        ids={r['id'] for r in response.json()['items']}
        self.assertEqual(ids,{global_row['id'],own['id']})
        self.assertNotIn(other['id'],ids)
        self.assertEqual(self.member.get(f'/api/workspace-announcements/{self.other.pk}/').status_code,403)
        self.assertEqual(self.client.patch(self.url+own['id']+'/',{'is_active':False},content_type='application/json').status_code,200)
        self.assertEqual(self.member.get(self.workspace).json()['total'],1)
        history=self.member.get(self.workspace+'?history=1').json()
        self.assertEqual({r['id'] for r in history['items']},{global_row['id']})
        self.assertEqual(self.member.get(f'/api/workspace-announcements/{self.other.pk}/?history=1').status_code,403)
        self.assertEqual(self.member.get(self.url).status_code,403)
        self.assertEqual(self.member.post(self.url,{'title':'Bad','body':'Bad'},content_type='application/json').status_code,403)
        self.assertEqual(self.publish(severity='invalid').status_code,400)

    def test_current_commercial_alerts(self):
        today=timezone.localdate()
        CompanyLicense.objects.create(organization=self.org,status='active',ends_on=today+timedelta(days=7))
        CompanyLicense.objects.create(organization=self.other,status='trial',ends_on=today-timedelta(days=1))
        BillingInvoice.objects.create(organization=self.org,actor=self.provider,request_id=uuid.uuid4(),company_name=self.org.name,
            issuer_name='TeamWorkspace',description='Service',currency='CAD',amount='10.00',status='unpaid',
            issued_on=today-timedelta(days=2),due_on=today-timedelta(days=1))
        SupportTicket.objects.create(organization=self.org,requester=self.user,subject='Need help',priority='high')
        url='/api/platform/alerts/'
        response=self.client.get(url)
        self.assertEqual(response.status_code,200,response.content)
        self.assertEqual(response.json()['counts'],{'expiring':1,'expired':1,'overdue':1,'pending_support':1,'high_priority_support':1})
        self.assertEqual(self.member.get(url).status_code,403)
