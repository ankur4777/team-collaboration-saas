from django.test import TestCase
from rest_framework.test import APIClient
from workspace.models import User, Organization, OrganizationMember, CompanyLicense, ChatConversation, ChatParticipant, ChatMessage


class ChatCardTests(TestCase):
    def setUp(self):
        self.a,self.b,self.c=[User.objects.create_user(email=f'cards{i}@example.test',full_name=f'Card {i}') for i in range(3)]
        self.org=Organization.objects.create(name='Cards',slug='cards',created_by=self.a)
        CompanyLicense.objects.create(organization=self.org,status='active',enforce_modules=False)
        for u in (self.a,self.b,self.c):
            OrganizationMember.objects.create(organization=self.org,user=u,role='admin' if u==self.a else 'member')
        self.chat=ChatConversation.objects.create(organization=self.org,kind='group',created_by=self.a,title='Collaboration')
        for u in (self.a,self.b):
            ChatParticipant.objects.create(conversation=self.chat,user=u)
        self.path=f'/api/chats/{self.chat.pk}/cards/'

    def client_for(self,u):
        c=APIClient()
        c.force_authenticate(u)
        session=c.session
        session['active_organization_id']=str(self.org.pk)
        session.save()
        return c

    def test_poll_vote_toggle_and_nonparticipant_denial(self):
        c=self.client_for(self.a)
        response=c.post(self.path,{'kind':'poll','title':'Choose','items':['A','B']},format='json')
        self.assertEqual(response.status_code,201,response.content)
        url=self.path+response.json()['message']['id']+'/'
        b=self.client_for(self.b)
        self.assertEqual(b.patch(url,{'index':0},format='json').json()['card']['votes'],{str(self.b.pk):0})
        self.assertEqual(b.patch(url,{'index':0},format='json').json()['card']['votes'],{})
        self.assertEqual(self.client_for(self.c).patch(url,{'index':1},format='json').status_code,404)

    def test_note_revision_and_checklist_shared_update(self):
        a=self.client_for(self.a)
        b=self.client_for(self.b)
        for kind,payload,change in [('note',{'text':'First'},{'text':'Updated','revision':1}),('checklist',{'items':['Do it']},{'index':0})]:
            response=a.post(self.path,{'kind':kind,'title':'Work',**payload},format='json')
            self.assertEqual(response.status_code,201,response.content)
            url=self.path+response.json()['message']['id']+'/'
            updated=b.patch(url,change,format='json')
            self.assertEqual(updated.status_code,200,updated.content)
            self.assertEqual(updated.json()['card']['revision'],2)
            if kind=='note':
                self.assertEqual(b.patch(url,change,format='json').status_code,409)

    def test_approval_is_private_to_selected_approver(self):
        response=self.client_for(self.b).post(self.path,{'kind':'approval','title':'Review','recipient_id':str(self.a.pk)},format='json')
        self.assertEqual(response.status_code,201,response.content)
        message=ChatMessage.objects.get(card__kind='approval')
        self.assertEqual(message.conversation.kind,'direct')
        self.assertEqual(set(message.conversation.participants.values_list('user_id',flat=True)),{self.a.pk,self.b.pk})
        url=f'/api/chats/{message.conversation_id}/cards/{message.pk}/'
        self.assertEqual(self.client_for(self.b).patch(url,{'status':'approved'},format='json').status_code,403)
        self.assertEqual(self.client_for(self.a).patch(url,{'status':'approved'},format='json').json()['card']['status'],'approved')
