from datetime import timedelta
from django.contrib.auth import get_user_model
from django.test import TestCase, Client
from django.utils import timezone
from workspace.models import Organization, OrganizationMember, CompanyLicense, PlatformAuditEntry, SubscriptionPlan, BillingInvoice


class SubscriptionPlanTests(TestCase):
    def setUp(self):
        User=get_user_model()
        self.provider=User.objects.create_superuser('plan-provider@example.test','StrongProvider123!',full_name='Provider')
        self.member=User.objects.create_user('plan-member@example.test','StrongMember123!',full_name='Member')
        self.org=Organization.objects.create(name='Plan customer',slug='plan-customer',created_by=self.member)
        OrganizationMember.objects.create(organization=self.org,user=self.member,role='admin')
        self.today=timezone.localdate()
        self.license=CompanyLicense.objects.create(organization=self.org,status='active',starts_on=self.today,ends_on=self.today+timedelta(days=30))
        self.client=Client()
        self.client.force_login(self.provider)
        self.url='/api/platform/plans/'
        self.apply_url=f'/api/platform/companies/{self.org.pk}/apply-plan/'
        self.payload={'name':'Business','description':'Shared workspace','currency':'CAD','monthly_price':'20.00','yearly_price':'200.00','seat_limit':2,'storage_limit_mib':1024,'modules':['chats','files'],'enforce_modules':True,'is_active':True}

    def create(self, **kwargs):
        return self.client.post(self.url,{**self.payload,**kwargs},content_type='application/json')

    def apply(self, pk):
        return self.client.post(self.apply_url,{'plan_id':pk,'billing_cycle':'yearly'},content_type='application/json')

    def test_create_assign_edit_and_deactivate_without_retroactive_changes(self):
        response=self.create()
        self.assertEqual(response.status_code,201,response.content)
        plan=response.json()
        self.assertEqual(self.create(name='business').status_code,400)
        self.assertEqual(self.client.get(self.url).json()['items'][0]['name'],'Business')
        self.assertEqual(self.apply(plan['id']).status_code,200)
        self.license.refresh_from_db()
        self.assertEqual(self.license.plan,'Business')
        self.assertEqual(self.license.seat_limit,2)
        self.assertEqual(self.license.modules,['chats','files'])
        self.assertTrue(self.license.enforce_modules)
        self.assertEqual(self.license.ends_on,self.today+timedelta(days=30))
        self.assertEqual(self.license.status,'active')
        self.assertEqual(BillingInvoice.objects.count(),0)
        event=PlatformAuditEntry.objects.get(action='subscription_plan_applied')
        self.assertEqual(event.changes['quoted_price'],'200.00')
        self.assertEqual(event.changes['billing_cycle'],'yearly')
        path=self.url+plan['id']+'/'
        self.assertEqual(self.client.patch(path,{'name':'Business Plus','seat_limit':5,'is_active':False},content_type='application/json').status_code,200)
        self.license.refresh_from_db()
        self.assertEqual(self.license.plan,'Business')
        self.assertEqual(self.license.seat_limit,2)
        self.assertEqual(self.apply(plan['id']).status_code,400)

    def test_validation_capacity_and_permissions(self):
        for invalid in ({'monthly_price':'-1'},{'currency':'BAD'},{'modules':['chats','chats']},{'seat_limit':0}):
            self.assertEqual(self.create(**invalid).status_code,400)
        plan=self.create(seat_limit=1).json()
        other=get_user_model().objects.create_user('plan-other@example.test','StrongOther123!',full_name='Other')
        OrganizationMember.objects.create(organization=self.org,user=other)
        self.assertEqual(self.apply(plan['id']).status_code,400)
        self.license.refresh_from_db()
        self.assertEqual(self.license.plan,'')
        self.client.force_login(self.member)
        self.assertEqual(self.client.get(self.url).status_code,403)
        self.assertEqual(self.create().status_code,403)
        self.assertEqual(self.apply(plan['id']).status_code,403)
        self.assertEqual(self.client.patch(self.url+plan['id']+'/',{'is_active':False},content_type='application/json').status_code,403)
        self.assertTrue(SubscriptionPlan.objects.get(pk=plan['id']).is_active)
