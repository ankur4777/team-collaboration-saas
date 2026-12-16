from unittest.mock import patch
from django.test import SimpleTestCase, TestCase, override_settings
from rest_framework.exceptions import ValidationError
from rest_framework.test import APIClient
from workspace.call_push import validate_subscription, queue_call_push
from workspace.models import AccountSession, CallPushSubscription, CompanyLicense, Organization, OrganizationMember, User

SUB = {'endpoint': 'https://fcm.googleapis.com/fcm/send/example',
       'keys': {'p256dh': 'public-key', 'auth': 'auth-key'}}

class CallPushValidationTests(SimpleTestCase):
    def test_rejects_untrusted_endpoints_and_invalid_keys(self):
        for endpoint in ('http://fcm.googleapis.com/x', 'https://127.0.0.1/x',
                         'https://fcm.googleapis.com.evil.example/x', 'https://user@fcm.googleapis.com/x'):
            with self.assertRaises(ValidationError):
                validate_subscription({**SUB, 'endpoint': endpoint})
        with self.assertRaises(ValidationError):
            validate_subscription({**SUB, 'keys': {}})
        self.assertEqual(validate_subscription(SUB), SUB)

class CallPushSubscriptionTests(TestCase):
    def setUp(self):
        self.user=User.objects.create_user('push@example.test','SafePassword123!',full_name='Push User')
        self.org=Organization.objects.create(name='Push test',slug='push-test',created_by=self.user)
        CompanyLicense.objects.update_or_create(organization=self.org,defaults={'status':'active','enforce_modules':True,'modules':['chats','meetings']})
        OrganizationMember.objects.create(organization=self.org,user=self.user,role='admin')
        self.client=APIClient()
        self.client.force_login(self.user)
        session=self.client.session
        session['active_organization_id']=str(self.org.pk)
        session.save()
        AccountSession.objects.get_or_create(user=self.user,session_key=session.session_key)
        self.url='/api/call-push-subscription/'

    @override_settings(CALL_PUSH_PUBLIC_KEY='public',CALL_PUSH_PRIVATE_KEY='private',CALL_PUSH_SUBJECT='mailto:admin@example.test')
    def test_register_and_remove(self):
        self.assertFalse(self.client.get(self.url).json()['subscribed'])
        self.assertEqual(self.client.post(self.url,SUB,format='json').status_code,200)
        self.assertTrue(self.client.get(self.url).json()['subscribed'])
        self.assertEqual(CallPushSubscription.objects.count(),1)
        self.assertEqual(self.client.delete(self.url,{'endpoint':SUB['endpoint']},format='json').status_code,200)
        self.assertFalse(CallPushSubscription.objects.exists())

    @override_settings(CALL_PUSH_PUBLIC_KEY='public',CALL_PUSH_PRIVATE_KEY='private',CALL_PUSH_SUBJECT='mailto:admin@example.test')
    def test_revoked_session_cannot_register(self):
        from django.utils import timezone
        AccountSession.objects.filter(user=self.user).update(revoked_at=timezone.now())
        self.assertEqual(self.client.post(self.url,SUB,format='json').status_code,400)

    @override_settings(CALL_PUSH_PUBLIC_KEY='public',CALL_PUSH_PRIVATE_KEY='private',CALL_PUSH_SUBJECT='mailto:admin@example.test')
    def test_push_is_scheduled_after_commit(self):
        with patch('workspace.call_push._pool.submit') as submit:
            with self.captureOnCommitCallbacks(execute=True):
                queue_call_push(self.org.pk,[self.user.pk],'12345678-1234-1234-1234-123456789abc')
                submit.assert_not_called()
            submit.assert_called_once()
            self.assertEqual(submit.call_args.args[3]['type'],'call-ring')
