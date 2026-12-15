from datetime import timedelta
from unittest.mock import patch
from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIClient
from workspace.models import ChatConversation, ChatParticipant, CompanyLicense, Organization, OrganizationMember, User


class ChatCallTests(TestCase):
    def setUp(self):
        self.owner=User.objects.create_user('caller@call.test','SafePassword123!',full_name='Caller')
        self.org=Organization.objects.create(name='Call test',slug='call-test',created_by=self.owner)
        CompanyLicense.objects.update_or_create(organization=self.org, defaults={'status':'active','enforce_modules':True,'modules':['chats','meetings','calendar']})
        self.member=User.objects.create_user('receiver@call.test','SafePassword123!',full_name='Receiver')
        self.stranger=User.objects.create_user('stranger@call.test','SafePassword123!',full_name='Stranger')
        for user in (self.owner,self.member,self.stranger):
            OrganizationMember.objects.create(organization=self.org,user=user,role='admin' if user==self.owner else 'member')
        self.chat=ChatConversation.objects.create(organization=self.org,kind='direct',created_by=self.owner)
        for user in (self.owner,self.member):
            ChatParticipant.objects.create(conversation=self.chat,user=user)
        self.url=f'/api/chats/{self.chat.pk}/calls/'
        self.caller=self.login(self.owner)
        self.receiver=self.login(self.member)
        self.outsider=self.login(self.stranger)

    def login(self,user):
        client=APIClient()
        client.force_authenticate(user)
        session=client.session
        session['active_organization_id']=str(self.org.pk)
        session.save()
        return client

    def start(self):
        result=self.caller.post(self.url,{},format='json')
        self.assertEqual(result.status_code,201,result.content)
        return result.json()['id']

    def test_call_accept_history_and_meeting_isolation(self):
        call_id=self.start()
        detail=f'/api/chats/calls/{call_id}/'
        self.assertEqual(self.caller.get(detail).json()['state'],'ringing')
        self.assertEqual(self.receiver.get('/api/chats/calls/incoming/').json()['results'][0]['id'],call_id)
        self.assertEqual(self.receiver.get(f'/api/meetings/{call_id}/call/').status_code,404)
        self.assertEqual(self.outsider.get(detail).status_code,404)
        self.assertEqual(self.outsider.get(self.url).status_code,404)
        self.assertEqual(self.outsider.get('/api/chats/calls/incoming/').json()['results'],[])
        self.assertEqual(self.receiver.get('/api/meetings/').json()['results'],[])
        self.assertEqual(self.receiver.get('/api/meetings/notifications/').json()['results'],[])
        self.assertEqual(self.receiver.get(f'/api/meetings/{call_id}/').status_code,404)
        accepted=self.receiver.post(detail,{'action':'accept'},format='json')
        self.assertEqual(accepted.status_code,200,accepted.content)
        self.assertEqual(accepted.json()['state'],'connected')
        self.assertEqual(accepted.json()['meeting']['id'],call_id)
        self.assertEqual(self.caller.get(detail).json()['meeting']['id'],call_id)
        self.assertEqual(self.receiver.get(f'/api/meetings/{call_id}/call/').status_code,200)
        self.assertEqual(self.receiver.post(detail,{'action':'end'},format='json').status_code,200)
        for client in (self.caller,self.receiver):
            self.assertEqual(client.get(self.url).json()['results'][0]['state'],'completed')
            self.assertEqual(client.get('/api/meetings/').json()['results'],[])

    def test_declined_and_unanswered_calls(self):
        call_id=self.start()
        detail=f'/api/chats/calls/{call_id}/'
        self.assertEqual(self.receiver.post(detail,{'action':'decline'},format='json').status_code,200)
        self.assertEqual(self.caller.get(detail).json()['state'],'declined')
        next_id=self.start()
        future=timezone.now()+timedelta(seconds=60)
        with patch('workspace.chat_calls.timezone.now',return_value=future):
            self.assertEqual(self.receiver.get('/api/chats/calls/incoming/').json()['results'],[])
            self.assertEqual(self.caller.get(f'/api/chats/calls/{next_id}/').json()['state'],'missed')

    def test_removed_participant_cannot_receive_or_join_call(self):
        call_id=self.start()
        ChatParticipant.objects.filter(conversation=self.chat,user=self.member).delete()
        self.assertEqual(self.receiver.get('/api/chats/calls/incoming/').json()['results'],[])
        self.assertEqual(self.receiver.post(f'/api/chats/calls/{call_id}/',{'action':'accept'},format='json').status_code,404)
