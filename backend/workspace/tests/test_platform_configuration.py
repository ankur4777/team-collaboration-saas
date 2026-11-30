from django.contrib.auth import get_user_model
from django.test import Client, TestCase, override_settings
from workspace.models import Organization, OrganizationMember, BillingInvoice, PlatformConfiguration
import uuid


class PlatformConfigurationTests(TestCase):
    def setUp(self):
        User = get_user_model()
        self.provider = User.objects.create_superuser('settings-provider@example.test','StrongProvider123!',full_name='Provider')
        self.member = User.objects.create_user('settings-member@example.test','StrongMember123!',full_name='Member')
        self.org = Organization.objects.create(name='Settings customer',slug='settings-customer',created_by=self.member)
        OrganizationMember.objects.create(organization=self.org,user=self.member,role='admin')
        self.client = Client()
        self.client.force_login(self.provider)
        self.url = '/api/platform/settings/'

    def patch(self, data):
        return self.client.patch(self.url,data,content_type='application/json')

    def invoice(self):
        return self.client.post(f'/api/platform/companies/{self.org.pk}/invoices/',
            {'request_id':str(uuid.uuid4()),'description':'Service','currency':'CAD','amount':'20.00'},content_type='application/json')

    @override_settings(BILLING_ISSUER_NAME='Original issuer')
    def test_settings_defaults_and_invoice_snapshot(self):
        initial = self.client.get(self.url)
        self.assertEqual(initial.status_code,200)
        self.assertEqual(initial.json()['default_currency'],'CAD')
        self.assertEqual(initial.json()['effective_issuer_name'],'Original issuer')
        self.assertIsNone(initial.json()['updated_at'])
        first = self.invoice().json()
        response = self.patch({'platform_name':'New workspace','issuer_name':'New issuer','default_currency':'INR','support_email':'help@example.test'})
        self.assertEqual(response.status_code,200,response.content)
        self.assertEqual(self.client.get(self.url).json()['platform_name'],'New workspace')
        self.assertEqual(self.invoice().json()['issuer_name'],'New issuer')
        self.assertEqual(BillingInvoice.objects.get(pk=first['id']).issuer_name,'Original issuer')
        self.assertEqual(self.patch({'issuer_name':''}).json()['effective_issuer_name'],'Original issuer')
        self.assertEqual(PlatformConfiguration.objects.count(),1)

    def test_validation_and_permissions(self):
        self.assertEqual(self.patch({'default_currency':'BAD'}).status_code,400)
        self.assertEqual(self.patch({'platform_name':' '}).status_code,400)
        self.assertEqual(self.patch({'support_email':'not-email'}).status_code,400)
        self.client.force_login(self.member)
        self.assertEqual(self.client.get(self.url).status_code,403)
        self.assertEqual(self.patch({'platform_name':'Unauthorized'}).status_code,403)
