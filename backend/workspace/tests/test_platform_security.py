from django.contrib.auth import get_user_model
from django.core.cache import cache
from django.test import Client, TestCase
from django.utils import timezone
from datetime import timedelta
from workspace.models import PlatformLoginEvent


class PlatformSecurityTests(TestCase):
    def setUp(self):
        cache.clear()
        User=get_user_model()
        self.provider=User.objects.create_superuser('security-provider@example.test','StrongProvider123!',full_name='Provider')
        self.other=User.objects.create_superuser('security-other@example.test','StrongOther123!',full_name='Other')
        self.member=User.objects.create_user('security-member@example.test','StrongMember123!',full_name='Member')
        self.url='/api/platform/security/'

    def tearDown(self):
        cache.clear()

    def login(self,client,email,password):
        return client.post('/api/auth/login/',{'email':email,'password':password},
            content_type='application/json',REMOTE_ADDR='192.0.2.12',HTTP_USER_AGENT='Security test browser')

    def test_provider_login_history_and_filters(self):
        client=Client()
        self.assertEqual(self.login(client,self.provider.email,'incorrect').status_code,401)
        self.assertEqual(self.login(client,self.provider.email,'StrongProvider123!').status_code,200)
        self.assertEqual(self.login(Client(),self.member.email,'incorrect').status_code,401)
        self.assertEqual(self.login(Client(),'unknown@example.test','incorrect').status_code,401)
        self.assertEqual(self.login(Client(),self.other.email,'incorrect').status_code,401)
        response=client.get(self.url)
        self.assertEqual(response.status_code,200,response.content)
        data=response.json()
        self.assertEqual(data['counts'],{'success':1,'failed':1})
        self.assertEqual(data['failed_24h'],1)
        self.assertEqual(data['total'],2)
        self.assertEqual(data['items'][0]['ip_address'],'192.0.2.12')
        self.assertNotIn('password',data['items'][0])
        self.assertNotIn('session_key',data['items'][0])
        self.assertEqual(client.get(self.url,{'outcome':'failed'}).json()['total'],1)
        self.assertEqual(client.get(self.url,{'days':14}).status_code,400)
        PlatformLoginEvent.objects.filter(user=self.provider,outcome='failed').update(created_at=timezone.now()-timedelta(days=8))
        self.assertEqual(client.get(self.url,{'days':7}).json()['counts']['failed'],0)
        self.assertEqual(PlatformLoginEvent.objects.count(),3)

    def test_tenant_and_anonymous_denied(self):
        client=Client()
        self.assertIn(client.get(self.url).status_code,(401,403))
        client.force_login(self.member)
        self.assertEqual(client.get(self.url).status_code,403)
