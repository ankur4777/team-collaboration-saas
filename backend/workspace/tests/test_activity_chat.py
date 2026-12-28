from datetime import timedelta
from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIClient
from workspace.models import User, Organization, OrganizationMember, CompanyLicense, ChatMessage, ChatConversation, WorkspaceFile, EmployeeTask
from workspace.activity_chat import send_activity
from workspace.shared_files import file_chat_recipients


class ActivityChatTests(TestCase):
    def setUp(self):
        self.users = [User.objects.create_user(email=f'activity{i}@example.test', full_name=f'User {i}') for i in range(5)]
        self.org = Organization.objects.create(name='Activity', slug='activity', created_by=self.users[0])
        self.other = Organization.objects.create(name='Other activity', slug='other-activity', created_by=self.users[4])
        CompanyLicense.objects.create(organization=self.org, status='active', enforce_modules=False)
        self.members = [OrganizationMember.objects.create(organization=self.org, user=u, role='admin' if i in (0,3) else 'member') for i,u in enumerate(self.users[:4])]
        OrganizationMember.objects.create(organization=self.other, user=self.users[4], role='admin')
        self.client = APIClient()
        self.client.force_authenticate(self.users[0])
        session = self.client.session
        session['active_organization_id'] = str(self.org.pk)
        session.save()

    def assert_recipients(self, expected, heading):
        rows = ChatMessage.objects.filter(body__startswith='[Workspace activity] '+heading)
        self.assertEqual(rows.count(), len(expected))
        actual = set()
        for msg in rows:
            self.assertEqual(msg.conversation.kind, ChatConversation.Kind.DIRECT)
            self.assertEqual(msg.conversation.organization_id, self.org.pk)
            peers = set(msg.conversation.participants.values_list('user_id', flat=True))
            self.assertEqual(len(peers), 2)
            self.assertIn(self.users[0].pk, peers)
            actual.update(peers - {self.users[0].pk})
        self.assertEqual(actual, {u.pk for u in expected})

    def test_meeting_invitation_goes_to_selected_people_individually(self):
        start = timezone.now()+timedelta(hours=2)
        response = self.client.post('/api/meetings/', {'title':'Private review','agenda':'Review plans',
            'starts_at':start.isoformat(),'ends_at':(start+timedelta(hours=1)).isoformat(),
            'time_zone':'Asia/Kolkata','attendee_ids':[str(u.pk) for u in self.users[1:3]]},format='json')
        self.assertEqual(response.status_code,201,response.content)
        self.assert_recipients(self.users[1:3], 'Meeting invitation')
        self.assertTrue(ChatMessage.objects.filter(body__contains='Agenda: Review plans').exists())
        for msg in ChatMessage.objects.filter(body__startswith='[Workspace activity] Meeting invitation'):
            self.assertEqual(msg.card['record_id'], response.json()['id'])
            self.assertEqual(msg.card['module'], 'meetings')

    def test_selected_task_assignees_get_one_message_each(self):
        response = self.client.post('/api/tasks/', {'title':'Private task','assignee_ids':[str(self.users[1].pk),str(self.users[1].pk),str(self.users[2].pk)]},format='json')
        self.assertEqual(response.status_code,201,response.content)
        self.assert_recipients(self.users[1:3], 'Task assigned')
        for msg in ChatMessage.objects.filter(body__startswith='[Workspace activity] Task assigned'):
            task = EmployeeTask.objects.get(pk=msg.card['record_id'])
            self.assertEqual(set(msg.conversation.participants.values_list('user_id',flat=True)),{self.users[0].pk,task.assignee_id})
            self.assertEqual(msg.card['module'],'tasks')

    def test_delete_one_individual_assignment_keeps_other_assignees(self):
        response = self.client.post('/api/tasks/', {'title':'Independent task','assignee_ids':[str(u.pk) for u in self.users[1:3]]},format='json')
        self.assertEqual(response.status_code,201,response.content)
        first = EmployeeTask.objects.get(organization=self.org,assignee=self.users[1],title='Independent task')
        second = EmployeeTask.objects.get(organization=self.org,assignee=self.users[2],title='Independent task')
        employee = APIClient()
        employee.force_authenticate(self.users[1])
        session = employee.session
        session['active_organization_id'] = str(self.org.pk)
        session.save()
        url = f'/api/tasks/{first.pk}/'
        self.assertEqual(employee.delete(url).status_code,403)
        self.assertEqual(self.client.delete(url).status_code,204)
        self.assertFalse(EmployeeTask.objects.filter(pk=first.pk).exists())
        self.assertTrue(EmployeeTask.objects.filter(pk=second.pk).exists())
        self.assert_recipients([self.users[1]], 'Task removed')

    def test_selected_file_scope_does_not_include_unselected_admin(self):
        row = WorkspaceFile.objects.create(organization=self.org, uploaded_by=self.users[0],
            original_name='private.txt',file='private.txt',size=1,content_type='text/plain',share_scope=WorkspaceFile.ShareScope.SELECTED)
        row.shared_members.add(self.members[1])
        self.assertEqual(file_chat_recipients(row),{self.users[1].pk})

    def test_sender_and_foreign_members_are_excluded_and_chat_reused(self):
        targets=[self.users[0].pk,self.users[1].pk,self.users[1].pk,self.users[4].pk]
        send_activity(self.org.pk,self.users[0].pk,targets,'Test activity')
        send_activity(self.org.pk,self.users[0].pk,targets,'Next activity')
        self.assert_recipients([self.users[1]],'Test activity')
        self.assertEqual(ChatConversation.objects.filter(organization=self.org).count(),1)
