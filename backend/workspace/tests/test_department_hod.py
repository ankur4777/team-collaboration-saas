from datetime import timedelta
from django.utils import timezone
from django.test import TestCase, override_settings
from django.core import mail
from django.core.files.uploadedfile import SimpleUploadedFile
import re
import tempfile
from rest_framework.test import APIClient
from workspace.models import CompanyLicense, ChatConversation, ChatMessage, ChatParticipant, Department, EmployeeTask, Invitation, Meeting, Organization, OrganizationMember, User


class DepartmentHodTests(TestCase):
    def setUp(self):
        self.admin=User.objects.create_user(email='admin@hod.test',password='SafePassword123!',full_name='Admin')
        self.org=Organization.objects.create(name='HOD test',slug='hod-test',created_by=self.admin)
        self.sales=Department.objects.create(organization=self.org,name='Sales',head_name='Legacy name')
        self.engineering=Department.objects.create(organization=self.org,name='Engineering')
        CompanyLicense.objects.update_or_create(organization=self.org,defaults={'status':'active','enforce_modules':True,'modules':['chats','reports','meetings','calendar','files']})
        OrganizationMember.objects.create(organization=self.org,user=self.admin,role='admin')
        self.head=self.employee('head',self.sales)
        self.staff=self.employee('staff',self.sales)
        self.other=self.employee('other',self.engineering)
        self.admin_client=self.client_for(self.admin)
        self.hod_client=self.client_for(self.head.user)
        self.access_url=f'/api/departments/{self.sales.pk}/hod/'

    def employee(self,name,department):
        user=User.objects.create_user(email=f'{name}@hod.test',password='SafePassword123!',full_name=name.title())
        return OrganizationMember.objects.create(organization=self.org,user=user,department=department)

    def client_for(self,user):
        client=APIClient()
        client.force_login(user)
        session=client.session
        session['active_organization_id']=str(self.org.pk)
        session.save()
        return client

    def configure(self,modules=None,member=None):
        result=self.admin_client.patch(self.access_url,{'member_id':str((member or self.head).pk),
            'modules':modules if modules is not None else ['employees','tasks','reports']},format='json')
        self.assertEqual(result.status_code,200,result.content)

    def test_legacy_name_does_not_grant_access_and_assignment_is_scoped(self):
        self.assertEqual(self.hod_client.get('/api/hod/overview/').status_code,403)
        self.assertEqual(self.admin_client.patch(self.access_url,{'member_id':str(self.other.pk),'modules':['employees']},format='json').status_code,404)
        self.configure()
        self.head.refresh_from_db()
        self.assertEqual(self.head.role,'member')
        self.assertEqual(self.hod_client.get('/api/auth/me/').json()['organizations'][0]['hod']['department_id'],str(self.sales.pk))
        data=self.hod_client.get('/api/hod/employees/').json()['results']
        self.assertEqual({row['id'] for row in data},{str(self.head.pk),str(self.staff.pk)})
        self.assertEqual(self.hod_client.patch(f'/api/hod/employees/{self.other.pk}/',{'job_title':'Changed'},format='json').status_code,404)
        self.assertEqual(self.hod_client.patch(f'/api/hod/employees/{self.staff.pk}/',{'role':'admin'},format='json').status_code,400)
        self.assertEqual(self.hod_client.patch(f'/api/hod/employees/{self.staff.pk}/',{'job_title':'Sales Lead'},format='json').status_code,200)
        self.staff.refresh_from_db()
        self.assertEqual(self.staff.job_title,'Sales Lead')
        self.assertEqual(self.hod_client.patch(self.access_url,{'member_id':str(self.head.pk),'modules':['reports']},format='json').status_code,403)

    def test_company_logo_is_shared_with_hod_and_employee(self):
        from io import BytesIO
        from PIL import Image

        self.configure(['employees'])
        employee_client = self.client_for(self.staff.user)
        provider = User.objects.create_superuser(email='provider@hod.test',
            password='SafePassword123!', full_name='Provider')
        provider_client = self.client_for(provider)
        outsider = User.objects.create_user(email='outsider@hod.test',
            password='SafePassword123!', full_name='Outsider')
        outsider_client = self.client_for(outsider)

        def upload_image(client, path, color):
            buffer = BytesIO()
            Image.new('RGB', (8, 8), color=color).save(buffer, format='PNG')
            image = SimpleUploadedFile('company.png', buffer.getvalue(), content_type='image/png')
            response = client.patch(path, {'logo': image}, format='multipart')
            self.assertEqual(response.status_code, 200, response.content)
            return buffer.getvalue()

        def check_logo(expected):
            urls = []
            for client in (self.admin_client, self.hod_client, employee_client):
                branding = client.get('/api/organization/branding/')
                self.assertEqual(branding.status_code, 200, branding.content)
                url = branding.json()['logo_url']
                self.assertTrue(url)
                org = next(row for row in client.get('/api/auth/me/').json()['organizations']
                           if row['id'] == str(self.org.pk))
                self.assertEqual(url, org['logo_url'])
                response = client.get(url)
                self.assertEqual(response.status_code, 200)
                self.assertEqual(response['Content-Type'], 'image/png')
                self.assertEqual(response.content, expected)
                if client is self.hod_client:
                    from base64 import b64decode
                    inline = client.get('/api/organization/branding/?include_logo=1')
                    self.assertEqual(inline.status_code, 200, inline.content)
                    self.assertEqual(inline.json()['logo_url'], url)
                    prefix, encoded = inline.json()['logo_data'].split(',', 1)
                    self.assertEqual(prefix, 'data:image/png;base64')
                    self.assertEqual(b64decode(encoded), expected)
                    self.assertIn('no-store', inline['Cache-Control'])
                urls.append(url)
            self.assertEqual(len(set(urls)), 1)
            self.assertEqual(outsider_client.get(urls[0]).status_code, 403)
            self.assertEqual(outsider_client.get('/api/organization/branding/?include_logo=1').status_code, 403)
            return urls[0]

        with tempfile.TemporaryDirectory() as media, override_settings(MEDIA_ROOT=media):
            first = upload_image(self.admin_client, '/api/organization/branding/', 'blue')
            old_url = check_logo(first)
            second = upload_image(provider_client, f'/api/platform/companies/{self.org.pk}/branding/', 'green')
            self.assertNotEqual(old_url, check_logo(second))
            # Legacy records with a stored image must not fall back to an icon
            # simply because the optional version timestamp is missing.
            Organization.objects.filter(pk=self.org.pk).update(logo_updated_at=None)
            check_logo(second)
            # Branding is shell infrastructure, including when all HOD modules
            # are disabled or a regular employee has a delegated module override.
            self.configure([])
            self.staff.department_module_overrides={'chats':False}
            self.staff.save(update_fields=['department_module_overrides'])
            check_logo(second)
            for client in (self.hod_client, employee_client):
                legacy=client.get('/api/organization/branding/logo/')
                self.assertEqual(legacy.status_code,200,legacy.content)
                self.assertEqual(legacy.content,second)
                self.assertEqual(client.patch('/api/organization/branding/',
                    {'name_color':'#123456'}, format='json').status_code,403)
                self.assertEqual(client.get(f'/api/platform/companies/{self.org.pk}/branding/').status_code,403)
            foreign=Organization.objects.create(name='Unrelated company',slug='unrelated-brand-company',created_by=outsider)
            OrganizationMember.objects.create(organization=foreign,user=outsider,role='admin')
            self.assertEqual(self.hod_client.get(f'/api/organization/{foreign.pk}/branding/logo/').status_code,403)
            self.assertEqual(self.hod_client.get('/api/chats/').status_code,403)

    def test_task_discussion_and_updates_are_scoped(self):
        self.configure(['tasks'])
        staff=self.client_for(self.staff.user)
        other=self.client_for(self.other.user)
        task=EmployeeTask.objects.create(organization=self.org,assigned_by=self.admin,assignee=self.staff.user,title='Discuss task')
        foreign=EmployeeTask.objects.create(organization=self.org,assigned_by=self.admin,assignee=self.other.user,title='Other task')
        url=f'/api/tasks/{task.pk}/discussion/'
        comment=staff.post(url,{'body':'Ready for review'},format='json')
        self.assertEqual(comment.status_code,201,comment.content)
        reply=self.hod_client.post(url,{'body':'Please check tests','parent_id':comment.json()['id']},format='json')
        self.assertEqual(reply.status_code,201,reply.content)
        self.assertEqual(reply.json()['parent_body'],'Ready for review')
        self.assertEqual(self.admin_client.get(url).status_code,200)
        self.assertEqual(len(staff.get(url).json()['results']),2)
        admin_comment=self.admin_client.post(url,{'body':'Approved for review'},format='json')
        self.assertEqual(admin_comment.status_code,201,admin_comment.content)
        self.assertEqual(len(staff.get(url).json()['results']),3)
        self.assertEqual(other.get(url).status_code,404)
        self.assertEqual(other.post(url,{'body':'Unauthorized'},format='json').status_code,404)
        self.assertEqual(self.hod_client.get(f'/api/tasks/{foreign.pk}/discussion/').status_code,404)
        self.assertEqual(self.admin_client.post(f'/api/tasks/{foreign.pk}/discussion/',
            {'body':'Wrong thread','parent_id':comment.json()['id']},format='json').status_code,404)
        changed=staff.patch(f'/api/tasks/{task.pk}/',{'status':'done'},format='json')
        self.assertEqual(changed.status_code,200,changed.content)
        updates=self.hod_client.get('/api/tasks/updates/').json()['results']
        self.assertTrue(any(row['kind']=='update' and 'Done' in row['body'] for row in updates))
        self.assertTrue(all(row['task_id']==str(task.pk) for row in updates))
        listing=self.hod_client.get('/api/tasks/?include_people=1&assignee='+str(self.staff.user_id)).json()
        self.assertEqual([row['id'] for row in listing['results']],[str(task.pk)])
        self.assertNotIn(str(self.other.user_id),[person['id'] for person in listing['people']])
        self.assertEqual(self.hod_client.get('/api/tasks/?assignee='+str(self.other.user_id)).json()['results'],[])
        self.configure([])
        self.assertEqual(self.hod_client.get(url).status_code,403)
        self.assertEqual(self.hod_client.get('/api/tasks/updates/').status_code,403)

    def test_task_scope_and_module_revocation(self):
        self.configure()
        foreign=EmployeeTask.objects.create(organization=self.org,assigned_by=self.admin,assignee=self.other.user,title='Other task')
        own=EmployeeTask.objects.create(organization=self.org,assigned_by=self.admin,assignee=self.staff.user,title='Sales task')
        self.assertEqual([row['id'] for row in self.hod_client.get('/api/hod/tasks/').json()['results']],[str(own.pk)])
        self.assertEqual(self.hod_client.patch(f'/api/hod/tasks/{foreign.pk}/',{'status':'done'},format='json').status_code,404)
        self.assertEqual(self.hod_client.delete(f'/api/hod/tasks/{foreign.pk}/').status_code,404)
        self.assertEqual(self.hod_client.post('/api/hod/tasks/',{'title':'Wrong department','assignee_id':str(self.other.user_id)},format='json').status_code,400)
        self.assertEqual(self.hod_client.post('/api/hod/tasks/',{'title':'Sales assignment','assignee_id':str(self.staff.user_id)},format='json').status_code,201)
        self.assertEqual(self.hod_client.get('/api/hod/reports/').json()['tasks'],2)
        self.configure(['employees'])
        self.assertEqual(self.hod_client.get('/api/hod/tasks/').status_code,403)
        self.assertEqual(self.hod_client.patch(f'/api/hod/tasks/{own.pk}/',{'status':'done'},format='json').status_code,403)
        self.assertEqual(self.hod_client.get('/api/hod/reports/').status_code,403)
        self.assertEqual(self.hod_client.get('/api/hod/employees/').status_code,200)

    def test_company_plan_and_department_reassignment_revoke_access(self):
        self.configure()
        CompanyLicense.objects.filter(organization=self.org).update(modules=['chats'])
        self.assertEqual(self.hod_client.get('/api/hod/reports/').status_code,403)
        self.head.department=self.engineering
        self.head.save(update_fields=['department'])
        self.assertEqual(self.hod_client.get('/api/hod/overview/').status_code,403)
        self.assertIsNone(self.hod_client.get('/api/auth/me/').json()['organizations'][0]['hod'])

    def test_department_meetings_calendar_and_revocation(self):
        self.configure(['meetings','calendar'])
        starts=timezone.now()+timedelta(hours=1)
        ends=starts+timedelta(hours=1)
        data={'title':'Sales planning','starts_at':starts.isoformat(),'ends_at':ends.isoformat(),
              'time_zone':'UTC','attendee_ids':[str(self.other.user_id)]}
        self.assertEqual(self.hod_client.post('/api/hod/meetings/',data,format='json').status_code,400)
        data['attendee_ids']=[str(self.staff.user_id)]
        result=self.hod_client.post('/api/hod/meetings/',data,format='json')
        self.assertEqual(result.status_code,201,result.content)
        row=result.json()
        foreign=Meeting.objects.create(organization=self.org,department=self.engineering,
            organizer=self.other.user,title='Engineering only',starts_at=starts,ends_at=ends)
        self.assertEqual([m['id'] for m in self.hod_client.get('/api/hod/calendar/').json()['results']],[row['id']])
        self.assertEqual(self.hod_client.patch(f'/api/hod/meetings/{foreign.pk}/',{'cancelled':True,'revision':1},format='json').status_code,404)
        self.assertEqual(self.hod_client.patch(f"/api/meetings/{row['id']}/",{**data,'revision':row['revision']},format='json').status_code,200)
        row['revision'] += 1
        staff_client=self.client_for(self.staff.user)
        self.assertIn(row['id'],[m['id'] for m in staff_client.get('/api/meetings/').json()['results']])
        self.configure(['calendar'])
        self.assertEqual(self.hod_client.get('/api/hod/meetings/').status_code,403)
        self.assertEqual(self.hod_client.patch(f"/api/hod/meetings/{row['id']}/",{'cancelled':True,'revision':row['revision']},format='json').status_code,403)
        self.assertEqual(self.hod_client.get('/api/hod/calendar/').status_code,200)
        self.staff.department=self.engineering
        self.staff.save(update_fields=['department'])
        self.assertNotIn(row['id'],[m['id'] for m in staff_client.get('/api/meetings/').json()['results']])

    def test_standard_hod_meeting_creation_is_department_scoped(self):
        self.configure(['meetings','calendar'])
        starts=timezone.now()+timedelta(hours=1)
        data={'title':'Department meeting','agenda':'Planning',
              'starts_at':starts.isoformat(),'ends_at':(starts+timedelta(hours=1)).isoformat(),
              'time_zone':'UTC','channel_id':None,'invite_channel':False,'notes':'',
              'attendee_ids':[str(self.staff.user_id)]}
        response=self.hod_client.post('/api/meetings/',{**data,'attendee_ids':[str(self.other.user_id)]},format='json')
        self.assertEqual(response.status_code,400,response.content)
        data['attendee_ids'].append(str(self.admin.pk))
        response=self.hod_client.post('/api/meetings/',data,format='json')
        self.assertEqual(response.status_code,201,response.content)
        row=response.json()
        meeting=Meeting.objects.get(pk=row['id'])
        self.assertEqual(meeting.department_id,self.sales.pk)
        self.assertEqual(set(meeting.attendees.values_list('user_id',flat=True)),{self.head.user_id,self.staff.user_id,self.admin.pk})
        self.assertIn(row['id'],[m['id'] for m in self.admin_client.get('/api/meetings/notifications/').json()['results']])
        self.assertEqual(self.admin_client.post(f"/api/meetings/{row['id']}/rsvp/",{'response':'accepted'},format='json').status_code,200)
        from unittest.mock import patch
        from workspace.meeting_calls import socket_allowed
        with patch('workspace.meeting_calls.live_websocket_session',return_value=True):
            self.assertTrue(socket_allowed({'user':self.admin,'session':self.admin_client.session},meeting.pk))
            other_client=self.client_for(self.other.user)
            self.assertFalse(socket_allowed({'user':self.other.user,'session':other_client.session},meeting.pk))
        staff_client=self.client_for(self.staff.user)
        self.assertIn(row['id'],[m['id'] for m in staff_client.get('/api/meetings/').json()['results']])
        self.assertIn(row['id'],[m['id'] for m in self.hod_client.get('/api/hod/calendar/').json()['results']])
        url=f"/api/meetings/{row['id']}/"
        self.assertEqual(self.hod_client.patch(url,{**data,'revision':row['revision'],'attendee_ids':[str(self.other.user_id)]},format='json').status_code,400)
        self.configure(['calendar'])
        self.assertEqual(self.hod_client.post('/api/meetings/',data,format='json').status_code,403)
        self.assertEqual(self.hod_client.patch(url,{**data,'revision':row['revision']},format='json').status_code,403)

    def test_hod_admin_invitees_are_active_and_workspace_scoped(self):
        self.configure(['meetings','calendar'])
        suspended=self.employee('suspended-admin',self.engineering)
        suspended.role='admin'
        suspended.suspended_until=timezone.now()+timedelta(days=1)
        suspended.save(update_fields=['role','suspended_until'])
        foreign_org=Organization.objects.create(name='Foreign',slug='foreign-hod-meeting',created_by=self.other.user)
        foreign_admin=User.objects.create_user(email='foreign-admin@hod.test',password='SafePassword123!',full_name='Foreign Admin')
        OrganizationMember.objects.create(organization=foreign_org,user=foreign_admin,role='admin')
        response=self.hod_client.get('/api/hod/meetings/?invitees_only=1')
        self.assertEqual(response.status_code,200,response.content)
        self.assertEqual([row['user_id'] for row in response.json()['admins']],[str(self.admin.pk)])
        starts=timezone.now()+timedelta(hours=1)
        data={'title':'Admin review','starts_at':starts.isoformat(),'ends_at':(starts+timedelta(hours=1)).isoformat()}
        for path in ('/api/meetings/','/api/hod/meetings/'):
            for target in (suspended.user_id,foreign_admin.pk,self.other.user_id):
                self.assertEqual(self.hod_client.post(path,{**data,'attendee_ids':[str(target)]},format='json').status_code,400)
        response=self.hod_client.post('/api/hod/meetings/',{**data,'attendee_ids':[str(self.admin.pk)]},format='json')
        self.assertEqual(response.status_code,201,response.content)
        self.assertIn(str(self.admin.pk),response.json()['attendee_ids'])

    def test_employee_order_is_scoped(self):
        self.configure(['employees'])
        url=f'/api/hod/employees/{self.staff.pk}/'
        self.assertEqual(self.hod_client.patch(url,{'position_rank':0},format='json').status_code,400)
        self.assertEqual(self.hod_client.patch(url,{'position_rank':2},format='json').status_code,200)
        self.staff.refresh_from_db()
        self.assertEqual(self.staff.position_rank,2)
        self.assertEqual(self.hod_client.patch(url,{'department_id':str(self.engineering.pk)},format='json').status_code,400)

    def test_hod_suspension_and_removal_are_scoped(self):
        self.configure(['employees'])
        url=f'/api/hod/employees/{self.staff.pk}/'
        until=(timezone.now()+timedelta(hours=1)).isoformat()
        self.assertEqual(self.hod_client.patch(f'/api/hod/employees/{self.other.pk}/',{'suspended_until':until},format='json').status_code,404)
        self.assertEqual(self.hod_client.patch(f'/api/hod/employees/{self.head.pk}/',{'suspended_until':until},format='json').status_code,403)
        self.assertEqual(self.hod_client.patch(url,{'suspended_until':until,'suspension_reason':'Test'},format='json').status_code,200)
        self.staff.refresh_from_db()
        self.assertIsNotNone(self.staff.suspended_until)
        self.assertEqual(self.hod_client.patch(url,{'suspended_until':None},format='json').status_code,200)
        self.staff.refresh_from_db()
        self.assertIsNone(self.staff.suspended_until)
        self.assertEqual(self.hod_client.delete(f'/api/hod/employees/{self.other.pk}/remove/').status_code,404)
        self.configure([])
        self.assertEqual(self.hod_client.delete(url+'remove/').status_code,403)
        self.configure(['employees'])
        self.assertEqual(self.hod_client.delete(url+'remove/').status_code,204)
        self.assertFalse(OrganizationMember.objects.filter(pk=self.staff.pk).exists())
        self.assertTrue(User.objects.filter(pk=self.staff.user_id).exists())

    @override_settings(EMAIL_BACKEND='django.core.mail.backends.locmem.EmailBackend')
    def test_hod_invitation_is_scoped_and_revoked_before_acceptance(self):
        self.configure(['invitations'])
        data={'email':'new@hod.test','full_name':'New Employee','job_title':'Sales'}
        self.assertEqual(self.hod_client.post('/api/hod/invitations/',{**data,'role':'admin'},format='json').status_code,400)
        result=self.hod_client.post('/api/hod/invitations/',data,format='json')
        self.assertEqual(result.status_code,201,result.content)
        invite=Invitation.objects.get(email=data['email'])
        self.assertEqual(invite.department_id,self.sales.pk)
        self.assertEqual(invite.role,'member')
        self.assertTrue(invite.issued_by_hod)
        token=re.search(r'token=([A-Za-z0-9_-]+)',mail.outbox[-1].body).group(1)
        self.configure([])
        anonymous=APIClient()
        result=anonymous.post(f'/api/invitations/{token}/accept/',{'full_name':'New Employee','password':'SafePassword123!'},format='json')
        self.assertEqual(result.status_code,403,result.content)
        self.assertFalse(User.objects.filter(email=data['email']).exists())

    def test_department_files_are_not_visible_to_other_departments(self):
        self.configure(['files'])
        with tempfile.TemporaryDirectory() as folder, override_settings(MEDIA_ROOT=folder):
            result=self.hod_client.post('/api/hod/files/',{'file':SimpleUploadedFile('note.txt',b'department notes',content_type='text/plain')},format='multipart')
            self.assertEqual(result.status_code,201,result.content)
            file_id=result.json()['id']
            other=self.client_for(self.other.user)
            staff=self.client_for(self.staff.user)
            self.assertNotIn(file_id,[f['id'] for f in other.get('/api/files/').json()['results']])
            self.assertEqual(other.get(f'/api/files/{file_id}/download/').status_code,404)
            self.assertEqual(staff.get(f'/api/files/{file_id}/download/').status_code,200)
            self.assertEqual(staff.delete(f'/api/files/{file_id}/').status_code,403)
            self.configure([])
            self.assertEqual(self.hod_client.get('/api/hod/files/').status_code,403)
            self.assertEqual(self.hod_client.delete(f'/api/hod/files/{file_id}/').status_code,403)

    def test_shared_files_accept_any_type_for_authorized_roles(self):
        from workspace.models import WorkspaceFile
        self.configure(['files'])
        staff = self.client_for(self.staff.user)
        other = self.client_for(self.other.user)
        samples = (
            ('report.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'),
            ('budget.xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'),
            ('slides.pptx', 'application/vnd.openxmlformats-officedocument.presentationml.presentation'),
            ('archive.zip', 'application/zip'),
            ('sample.bin', 'application/octet-stream'),
            ('README', 'application/octet-stream'),
        )
        # These fixtures test the file-type policy and byte-preserving storage,
        # not document parsing. Arbitrary shared files are download-only.
        payload = b'original file bytes'
        with tempfile.TemporaryDirectory() as folder, override_settings(MEDIA_ROOT=folder):
            for role, client, endpoint in (
                ('admin', self.admin_client, '/api/files/'),
                ('employee', staff, '/api/files/'),
                ('hod', self.hod_client, '/api/files/'),
                ('hod legacy', self.hod_client, '/api/hod/files/'),
            ):
                for filename, content_type in samples:
                    with self.subTest(role=role, filename=filename):
                        result = client.post(endpoint, {'file': SimpleUploadedFile(
                            filename, payload, content_type=content_type)}, format='multipart')
                        self.assertEqual(result.status_code, 201, result.content)
                        row = WorkspaceFile.objects.get(pk=result.json()['id'])
                        self.assertEqual(row.original_name, filename)
                        self.assertEqual(row.content_type, content_type)
                        self.assertEqual(row.size, len(payload))
                        response = client.get(f'/api/files/{row.pk}/download/')
                        self.assertEqual(response.status_code, 200)
                        self.assertEqual(response['Content-Type'], 'application/octet-stream')
                        self.assertEqual(response['X-Content-Type-Options'], 'nosniff')
                        self.assertIn('attachment;', response['Content-Disposition'])
                        self.assertEqual(b''.join(response.streaming_content), payload)
                        response.close()
                        if role.startswith('hod'):
                            self.assertEqual(row.department_id, self.sales.pk)
                            self.assertEqual(other.get(f'/api/files/{row.pk}/download/').status_code, 404)
                for invalid in (b'', b'x' * (5 * 1024 * 1024 + 1)):
                    response = client.post(endpoint, {'file': SimpleUploadedFile(
                        'oversize.bin', invalid)}, format='multipart')
                    self.assertEqual(response.status_code, 400, response.content)
            self.configure([])
            for endpoint in ('/api/files/', '/api/hod/files/'):
                response = self.hod_client.post(endpoint, {'file': SimpleUploadedFile(
                    'report.docx', payload)}, format='multipart')
                self.assertEqual(response.status_code, 403, response.content)
            self.staff.department_module_overrides = {'files': False}
            self.staff.save(update_fields=['department_module_overrides'])
            response = staff.post('/api/files/', {'file': SimpleUploadedFile(
                'report.docx', payload)}, format='multipart')
            self.assertEqual(response.status_code, 403, response.content)

    def test_hod_standard_file_upload_and_recipient_scope(self):
        import json
        self.configure(['files'])
        with tempfile.TemporaryDirectory() as folder, override_settings(MEDIA_ROOT=folder):
            recipients=self.hod_client.get('/api/files/recipients/').json()
            self.assertEqual({m['id'] for m in recipients['members']},{str(self.head.pk),str(self.staff.pk)})
            self.assertEqual([d['id'] for d in recipients['departments']],[str(self.sales.pk)])
            for sharing in ({'scope':'selected','member_ids':[str(self.other.pk)]},
                            {'scope':'selected','department_ids':[str(self.engineering.pk)]}):
                result=self.hod_client.post('/api/files/',{'file':SimpleUploadedFile('notes.pdf',b'%PDF-1.4'), 'sharing':json.dumps(sharing)},format='multipart')
                self.assertEqual(result.status_code,400,result.content)
            for filename,content,sharing in (
                ('notes.pdf',b'%PDF-1.4',{'scope':'workspace'}),
                ('photo.jpeg',b'\xff\xd8\xfftest',{'scope':'selected','member_ids':[str(self.staff.pk)]}),
            ):
                result=self.hod_client.post('/api/files/',{'file':SimpleUploadedFile(filename,content),'sharing':json.dumps(sharing)},format='multipart')
                self.assertEqual(result.status_code,201,result.content)
                file_id=result.json()['id']
                from workspace.models import WorkspaceFile
                self.assertEqual(WorkspaceFile.objects.get(pk=file_id).department_id,self.sales.pk)
                self.assertEqual(self.client_for(self.staff.user).get(f'/api/files/{file_id}/download/').status_code,200)
                self.assertEqual(self.client_for(self.other.user).get(f'/api/files/{file_id}/download/').status_code,404)
            self.configure([])
            self.assertEqual(self.hod_client.post('/api/files/',{'file':SimpleUploadedFile('notes.txt',b'Notes')},format='multipart').status_code,403)

    def test_hod_meeting_invitation_feed(self):
        self.configure(['meetings','calendar'])
        starts=timezone.now()+timedelta(minutes=10)
        result=self.hod_client.post('/api/meetings/',{'title':'HOD review','starts_at':starts.isoformat(),
            'ends_at':(starts+timedelta(hours=1)).isoformat(),'attendee_ids':[str(self.staff.user_id)]},format='json')
        self.assertEqual(result.status_code,201,result.content)
        notice=self.client_for(self.staff.user).get('/api/meetings/notifications/')
        self.assertEqual(notice.status_code,200,notice.content)
        self.assertIn(result.json()['id'],[m['id'] for m in notice.json()['results']])
        admin=self.admin_client.get('/api/meetings/notifications/')
        self.assertEqual(admin.status_code,200,admin.content)
        self.assertEqual(admin.json()['results'],[])
        self.assertEqual(self.client_for(self.other.user).get('/api/meetings/notifications/').json()['results'],[])

    def test_department_groups_and_disabled_standard_routes(self):
        self.configure(['chats','meetings'])
        directory=self.hod_client.get('/api/chat-directory/').json()
        self.assertTrue(directory['can_create_groups'])
        self.assertEqual([d['id'] for d in directory['departments']],[str(self.sales.pk)])
        data={'title':'Sales team','member_ids':[str(self.other.user_id)]}
        self.assertEqual(self.hod_client.post('/api/hod/groups/',data,format='json').status_code,400)
        data['member_ids']=[str(self.staff.user_id)]
        result=self.hod_client.post('/api/hod/groups/',data,format='json')
        self.assertEqual(result.status_code,201,result.content)
        group_id=result.json()['id']
        group=ChatConversation.objects.get(pk=group_id)
        self.assertEqual(group.department_id,self.sales.pk)
        self.assertSetEqual(set(group.participants.values_list('user_id',flat=True)),{self.head.user_id,self.staff.user_id})
        self.assertFalse(group.participants.filter(user=self.admin).exists())
        foreign=ChatConversation.objects.create(organization=self.org,department=self.engineering,kind='group',title='Other group',created_by=self.other.user)
        self.assertEqual(self.hod_client.patch(f'/api/hod/groups/{foreign.pk}/',data,format='json').status_code,404)
        self.assertEqual(self.hod_client.patch(f'/api/chats/{group_id}/',{'title':'Bypass'},format='json').status_code,403)
        other=self.client_for(self.other.user)
        ChatParticipant.objects.create(conversation=group,user=self.other.user)
        self.assertEqual(other.get(f'/api/chats/{group_id}/messages/').status_code,404)
        self.assertNotIn(group_id,[g['id'] for g in other.get('/api/chats/').json()])
        self.staff.department=self.engineering
        self.staff.save(update_fields=['department'])
        staff=self.client_for(self.staff.user)
        self.assertEqual(staff.get(f'/api/chats/{group_id}/messages/').status_code,404)
        self.configure([])
        self.assertFalse(self.hod_client.get('/api/chat-directory/').json().get('can_create_groups',False))
        self.assertEqual(self.hod_client.get('/api/hod/groups/').status_code,403)
        self.assertEqual(self.hod_client.get('/api/chats/').status_code,403)
        self.assertEqual(self.hod_client.post(f'/api/chats/{group_id}/calls/',{},format='json').status_code,403)
        self.assertEqual(self.hod_client.get('/api/files/').status_code,403)
        self.configure(['chats'])
        self.assertEqual(self.hod_client.post(f'/api/chats/{group_id}/calls/',{},format='json').status_code,403)
        self.assertEqual(self.hod_client.delete(f'/api/hod/groups/{group_id}/').status_code,204)
        self.assertFalse(ChatConversation.objects.filter(pk=group_id).exists())


    def test_hod_can_delete_department_group_from_chat_menu(self):
        from workspace.models import DeletedGroupHistory, PlatformAuditEntry

        self.configure(['chats'])
        result = self.hod_client.post('/api/hod/groups/',
            {'title':'Delete from chat','member_ids':[str(self.staff.user_id)]},format='json')
        self.assertEqual(result.status_code,201,result.content)
        group_id = result.json()['id']
        group = ChatConversation.objects.get(pk=group_id)
        # The current HOD can manage a department group even when its
        # original creator is another employee.
        group.created_by = self.staff.user
        group.save(update_fields=['created_by'])
        ChatMessage.objects.create(conversation=group,sender=self.staff.user,body='Retained in deletion history')
        url = f'/api/chats/{group_id}/'
        staff_client = self.client_for(self.staff.user)
        staff_row = next(row for row in staff_client.get('/api/chats/').json() if row['id']==group_id)
        self.assertFalse(staff_row['can_delete'])
        self.assertEqual(staff_client.delete(url).status_code,403)
        general = ChatConversation.objects.create(organization=self.org,kind='group',title='Workspace group',created_by=self.head.user)
        foreign = ChatConversation.objects.create(organization=self.org,department=self.engineering,kind='group',title='Other department group',created_by=self.other.user)
        direct = ChatConversation.objects.create(organization=self.org,kind='direct',created_by=self.head.user)
        for row in (general,foreign,direct):
            ChatParticipant.objects.create(conversation=row,user=self.head.user)
            self.assertEqual(self.hod_client.delete(f'/api/chats/{row.pk}/').status_code,404)
            self.assertTrue(ChatConversation.objects.filter(pk=row.pk).exists())
        rows = self.hod_client.get('/api/chats/').json()
        self.assertTrue(next(row for row in rows if row['id']==group_id)['can_delete'])
        self.assertFalse(next(row for row in rows if row['id']==str(general.pk))['can_delete'])
        self.configure([])
        self.assertEqual(self.hod_client.delete(url).status_code,403)
        self.configure(['chats'])
        self.assertEqual(self.hod_client.delete(url).status_code,204)
        self.assertFalse(ChatConversation.objects.filter(pk=group_id).exists())
        history = DeletedGroupHistory.objects.get(organization=self.org,group_title='Delete from chat')
        self.assertEqual(history.deleted_by_id,self.head.user_id)
        self.assertTrue(history.workspace_admin_visible)
        self.assertTrue(any(message['body']=='Retained in deletion history' for message in history.messages))
        self.assertTrue(PlatformAuditEntry.objects.filter(organization=self.org,actor=self.head.user,
            action='hod.group.deleted').exists())

    def test_forwarding_and_overview_respect_department_and_revocation(self):
        self.configure(['chats','tasks'])
        group_data={'title':'Department notes','member_ids':[str(self.staff.user_id)]}
        first=self.hod_client.post('/api/hod/groups/',group_data,format='json')
        self.assertEqual(first.status_code,201,first.content)
        second=self.hod_client.post('/api/hod/groups/',{**group_data,'title':'Department destination'},format='json')
        self.assertEqual(second.status_code,201,second.content)
        source=ChatConversation.objects.get(pk=first.json()['id'])
        dest=ChatConversation.objects.get(pk=second.json()['id'])
        direct=ChatConversation.objects.create(organization=self.org,kind='direct',created_by=self.head.user)
        ChatParticipant.objects.create(conversation=direct,user=self.head.user)
        ChatParticipant.objects.create(conversation=direct,user=self.other.user)
        msg=ChatMessage.objects.create(conversation=source,sender=self.head.user,body='Department only')
        payload={'source_kind':'chat','source_id':str(source.pk),'destination_kind':'chat','destination_id':str(direct.pk),'message_id':str(msg.pk)}
        self.assertEqual(self.hod_client.post('/api/messages/forward/',payload,format='json').status_code,403)
        payload['destination_id']=str(dest.pk)
        self.assertEqual(self.hod_client.post('/api/messages/forward/',payload,format='json').status_code,201)
        self.assertEqual(ChatMessage.objects.filter(conversation=dest,body='Department only').count(),1)
        EmployeeTask.objects.create(organization=self.org,assigned_by=self.admin,assignee=self.head.user,title='Personal task')
        self.assertEqual(self.hod_client.get('/api/overview/').json()['open_tasks'],1)
        self.configure([])
        self.assertEqual(self.hod_client.get('/api/messages/forward/destinations/').json(),[])
        self.assertEqual(self.hod_client.post('/api/messages/forward/',payload,format='json').status_code,403)
        self.assertEqual(self.hod_client.get('/api/overview/').json()['open_tasks'],0)
        self.assertEqual(self.hod_client.post('/api/call-push-subscription/',{},format='json').status_code,403)

    def test_department_module_delegation_and_isolation(self):
        self.configure(['employees','tasks','files'])
        staff_client=self.client_for(self.staff.user)
        url=f'/api/hod/employees/{self.staff.pk}/modules/'
        self.assertEqual(self.hod_client.patch(url,{'modules':{'tasks':False}},format='json').status_code,200)
        self.assertEqual(staff_client.get('/api/tasks/').status_code,403)
        self.assertEqual(self.hod_client.patch(url,{'modules':{'tasks':True}},format='json').status_code,200)
        self.assertEqual(staff_client.get('/api/tasks/').status_code,200)
        self.assertEqual(self.hod_client.patch(f'/api/hod/employees/{self.other.pk}/modules/',
            {'modules':{'tasks':False}},format='json').status_code,404)
        self.assertEqual(self.hod_client.patch(url,{'modules':{'meetings':True}},format='json').status_code,400)
        self.assertEqual(self.hod_client.patch(f'/api/hod/employees/{self.head.pk}/modules/',
            {'modules':{'tasks':False}},format='json').status_code,404)
        self.assertEqual(self.hod_client.get('/api/departments/').status_code,403)
        # Enabled files are now available in the integrated employee portal.
        self.assertEqual(self.hod_client.get('/api/files/').status_code,200)
        data=self.hod_client.get('/api/hod/overview/').json()
        self.assertEqual(data['department_id'],str(self.sales.pk))
        self.assertEqual(data['stats']['employees'],2)


    def test_company_contact_search_is_cross_department_but_not_cross_company(self):
        self.configure(['chats', 'employees'])
        outsider = User.objects.create_user(email='other@external.test', password='SafePassword123!', full_name='Other')
        external = Organization.objects.create(name='External', slug='external-contact-test', created_by=outsider)
        OrganizationMember.objects.create(organization=external, user=outsider)
        inactive = self.employee('other-inactive', self.engineering)
        inactive.suspended_until = timezone.now() + timedelta(days=1)
        inactive.save(update_fields=['suspended_until'])
        for client in (self.hod_client, self.client_for(self.staff.user), self.admin_client):
            result = client.get('/api/chat-directory/', {'purpose':'direct_chat', 'q':'other'})
            self.assertEqual(result.status_code, 200, result.content)
            self.assertEqual([row['id'] for row in result.json()['people']], [str(self.other.user_id)])
            self.assertEqual(result.json()['people'][0]['department'], 'Engineering')
            opened = client.post('/api/chats/', {'kind':'direct','email':self.other.user.email}, format='json')
            self.assertIn(opened.status_code, [200,201], opened.content)
            self.assertEqual(client.post('/api/chats/', {'kind':'direct','email':outsider.email}, format='json').status_code,400)
            sent = client.post(f"/api/chats/{opened.json()['id']}/messages/", {'body':'Across departments'}, format='json')
            self.assertEqual(sent.status_code, 201, sent.content)
        original = self.hod_client.get('/api/chat-directory/').json()
        self.assertEqual({row['id'] for row in original['members']}, {str(self.head.pk),str(self.staff.pk)})
        self.configure(['employees'])
        self.assertEqual(self.hod_client.get('/api/chat-directory/', {'purpose':'direct_chat','q':'other'}).status_code,403)

    def test_integrated_employee_portal_chat_and_shell_routes(self):
        from workspace.department_access import socket_allowed
        self.configure(['chats','tasks','employees','files','meetings','calendar'])
        result=self.hod_client.post('/api/chats/',{'kind':'direct','email':self.staff.user.email},format='json')
        self.assertIn(result.status_code,[200,201],result.content)
        chat_id=result.json()['id']
        self.assertIn(chat_id,[row['id'] for row in self.hod_client.get('/api/chats/').json()])
        message=self.hod_client.post(f'/api/chats/{chat_id}/messages/',{'body':'HOD personal chat'},format='json')
        self.assertEqual(message.status_code,201,message.content)
        self.assertEqual(self.hod_client.get(f'/api/chats/{chat_id}/messages/').status_code,200)
        directory=self.hod_client.get('/api/chat-directory/')
        self.assertEqual(directory.status_code,200,directory.content)
        self.assertEqual({row['id'] for row in directory.json()['members']},{str(self.head.pk),str(self.staff.pk)})
        for url in ['/api/tasks/','/api/files/','/api/meetings/','/api/notification-preferences/','/api/organization-theme/',f'/api/organizations/{self.org.pk}/members/']:
            response=self.hod_client.get(url)
            self.assertEqual(response.status_code,200,(url,response.content))
        self.assertEqual(self.hod_client.post(f'/api/organizations/{self.org.pk}/presence/',{},format='json').status_code,200)
        self.assertEqual(self.hod_client.patch('/api/organization-theme/',{'primary_color':'#123456'},format='json').status_code,403)
        self.assertEqual(self.hod_client.get('/api/reports/workspace/').status_code,403)
        self.assertEqual(self.hod_client.patch(self.access_url,{'member_id':str(self.head.pk),'modules':['chats']},format='json').status_code,403)
        scope={'user':self.head.user,'session':{'active_organization_id':str(self.org.pk)},'path':f'/ws/chats/{chat_id}/'}
        self.assertTrue(socket_allowed(scope))
        self.assertTrue(socket_allowed({**scope,'path':'/ws/notifications/'}))
        self.configure(['tasks'])
        self.assertEqual(self.hod_client.get('/api/chats/').status_code,403)
        self.assertFalse(socket_allowed(scope))
        self.assertEqual(self.hod_client.get('/api/tasks/').status_code,200)
        self.assertEqual(self.hod_client.get('/api/notification-preferences/').status_code,200)
        self.assertTrue(ChatMessage.objects.filter(conversation_id=chat_id,body='HOD personal chat').exists())


    def test_hod_identity_labels_follow_current_department_appointment(self):
        self.head.job_title = 'Software Engineer'
        self.head.save(update_fields=['job_title'])
        self.configure(['chats','employees'])
        result = self.admin_client.post('/api/chats/', {'kind':'direct','email':self.head.user.email}, format='json')
        self.assertIn(result.status_code,[200,201])
        chat_id = result.json()['id']
        def head_identity(rows):
            return next(row['user'] for row in rows if row['user']['id']==str(self.head.user_id))
        member = head_identity(self.admin_client.get(f'/api/organizations/{self.org.pk}/members/').json())
        self.assertEqual(member['job_title'],'Software Engineer')
        self.assertEqual(member['hod_department'],'Sales')
        directory = head_identity(self.admin_client.get('/api/chat-directory/').json()['members'])
        self.assertEqual(directory['hod_department'],'Sales')
        chat = next(row for row in self.admin_client.get('/api/chats/').json() if row['id']==chat_id)
        self.assertEqual(head_identity(chat['participants'])['hod_department'],'Sales')
        msg = self.hod_client.post(f'/api/chats/{chat_id}/messages/', {'body':'Hello'}, format='json')
        self.assertEqual(msg.status_code,201,msg.content)
        self.assertEqual(msg.json()['sender']['hod_department'],'Sales')
        self.configure(['chats'],member=self.staff)
        chat = next(row for row in self.admin_client.get('/api/chats/').json() if row['id']==chat_id)
        self.assertEqual(head_identity(chat['participants'])['hod_department'],'')
        self.assertEqual(head_identity(chat['participants'])['job_title'],'Software Engineer')


    def test_hod_assigns_tasks_from_normal_employee_portal(self):
        from workspace.models import Team, TeamMember
        self.configure(['tasks'])
        url='/api/tasks/'
        staff_client=self.client_for(self.staff.user)
        data=self.hod_client.get(url).json()
        self.assertTrue(data['can_assign'])
        self.assertEqual(data['assignment_department_id'],str(self.sales.pk))
        directory=self.hod_client.get('/api/chat-directory/').json()
        self.assertTrue(directory['can_assign_tasks'])
        self.assertFalse(directory['can_create_groups'])
        payload={'title':'Review accounts','description':'Prepare summary','priority':'high','due_date':'2027-01-01','assignment_type':'employee','assignee_id':str(self.staff.user_id)}
        result=self.hod_client.post(url,payload,format='json')
        self.assertEqual(result.status_code,201,result.content)
        task=EmployeeTask.objects.get(title=payload['title'])
        self.assertEqual(task.assigned_by_id,self.head.user_id)
        self.assertEqual(task.assignee_id,self.staff.user_id)
        self.assertEqual(task.priority,'high')
        self.assertIn(str(task.pk),[row['id'] for row in staff_client.get(url).json()['results']])
        self.assertEqual(staff_client.patch(f'{url}{task.pk}/',{'status':'done'},format='json').status_code,200)
        self.assertEqual(self.hod_client.patch(f'{url}{task.pk}/',{'title':'Updated'},format='json').status_code,200)
        self.assertEqual(self.hod_client.post(url,{**payload,'assignee_id':str(self.other.user_id)},format='json').status_code,400)
        self.assertEqual(self.hod_client.post(url,{**payload,'assignee_id':str(self.admin.pk)},format='json').status_code,400)
        self.assertEqual(self.hod_client.patch(f'{url}{task.pk}/',{'assignee_id':str(self.other.user_id)},format='json').status_code,400)
        foreign=EmployeeTask.objects.create(organization=self.org,assigned_by=self.admin,assignee=self.other.user,title='Foreign task')
        self.assertNotIn(str(foreign.pk),[row['id'] for row in self.hod_client.get(url).json()['results']])
        self.assertEqual(self.hod_client.patch(f'{url}{foreign.pk}/',{'status':'done'},format='json').status_code,404)
        self.assertEqual(self.hod_client.delete(f'{url}{foreign.pk}/').status_code,404)
        group={'title':'Department work','assignment_type':'department','target_id':str(self.sales.pk)}
        response=self.hod_client.post(url,group,format='json')
        self.assertEqual(response.status_code,201,response.content)
        self.assertEqual(response.json()['created_count'],2)
        self.assertEqual(self.hod_client.post(url,{**group,'target_id':str(self.engineering.pk)},format='json').status_code,400)
        team=Team.objects.create(organization=self.org,department=self.sales,name='Sales team',created_by=self.admin)
        foreign_team=Team.objects.create(organization=self.org,department=self.engineering,name='Engineering team',created_by=self.admin)
        TeamMember.objects.create(team=team,user=self.staff.user)
        TeamMember.objects.create(team=team,user=self.other.user)
        team_payload={'title':'Team work','assignment_type':'team','target_id':str(team.pk)}
        result=self.hod_client.post(url,team_payload,format='json')
        self.assertEqual(result.status_code,201,result.content)
        self.assertEqual(result.json()['created_count'],1)
        self.assertEqual(EmployeeTask.objects.get(title='Team work').assignee_id,self.staff.user_id)
        self.assertEqual(self.hod_client.post(url,{**team_payload,'target_id':str(foreign_team.pk)},format='json').status_code,400)
        # A transferred employee's existing batch must not be changed or deleted by the HOD.
        batch=EmployeeTask.objects.filter(title='Department work')
        head_task=batch.get(assignee=self.head.user)
        self.staff.department=self.engineering
        self.staff.save(update_fields=['department'])
        self.assertEqual(self.hod_client.delete(f'{url}{head_task.pk}/').status_code,403)
        self.assertEqual(batch.count(),2)
        self.assertEqual(self.hod_client.patch(f'{url}{head_task.pk}/',{'status':'done'},format='json').status_code,200)
        self.assertEqual(batch.get(assignee=self.staff.user).status,'todo')
        self.assertEqual(staff_client.post(url,payload,format='json').status_code,403)
        self.configure(['employees'])
        self.assertEqual(self.hod_client.post(url,payload,format='json').status_code,403)
        self.assertEqual(self.hod_client.get(url).status_code,403)


    def test_hod_customer_support_remains_available_and_private(self):
        self.configure([])
        url='/api/support/'
        payload={'subject':'Need help with workspace','priority':'normal','body':'Please help with my account.'}
        staff_client=self.client_for(self.staff.user)
        other=staff_client.post(url,{**payload,'subject':'Private staff ticket'},format='json')
        self.assertEqual(other.status_code,201,other.content)
        created=self.hod_client.post(url,payload,format='json')
        self.assertEqual(created.status_code,201,created.content)
        ticket_id=created.json()['id']
        other_id=other.json()['id']
        response=self.hod_client.get(url)
        self.assertEqual(response.status_code,200,response.content)
        self.assertEqual([row['id'] for row in response.json()['items']],[ticket_id])
        detail=self.hod_client.get(f'{url}{ticket_id}/')
        self.assertEqual(detail.status_code,200,detail.content)
        self.assertEqual(detail.json()['replies'][0]['body'],payload['body'])
        reply=self.hod_client.post(f'{url}{ticket_id}/',{'body':'Additional information'},format='json')
        self.assertEqual(reply.status_code,200,reply.content)
        self.assertEqual(len(reply.json()['replies']),2)
        self.assertEqual(self.hod_client.get(f'{url}{other_id}/').status_code,404)
        self.assertEqual(self.hod_client.post(f'{url}{other_id}/',{'body':'Unauthorized'},format='json').status_code,404)
        self.assertEqual(self.hod_client.post(f'{url}{ticket_id}/',{'body':'Change status','status':'closed'},format='json').status_code,400)
        self.assertEqual(self.hod_client.get('/api/platform/support/').status_code,403)
        self.assertEqual(self.hod_client.get('/api/tasks/').status_code,403)
        self.assertEqual(staff_client.get(f'{url}{ticket_id}/').status_code,404)
        self.assertEqual(self.admin_client.get(url).json()['total'],2)
        # Ordinary staff retain support access even when a department module is disabled.
        self.staff.department_module_overrides={'chats':False}
        self.staff.save(update_fields=['department_module_overrides'])
        self.assertEqual(staff_client.get(url).status_code,200)
        self.assertEqual(staff_client.get(f'{url}{ticket_id}/').status_code,404)


    def test_task_assignment_emits_recipient_scoped_refresh_after_commit(self):
        from unittest.mock import patch
        self.configure(['tasks'])
        payload={'title':'Live task','assignment_type':'employee','assignee_id':str(self.staff.user_id)}
        with patch('workspace.notification_events.publish_notification_refresh') as refresh:
            with self.captureOnCommitCallbacks(execute=True):
                response=self.hod_client.post('/api/tasks/',payload,format='json')
                self.assertEqual(response.status_code,201,response.content)
            refresh.assert_called_with(self.org.pk,{self.head.user_id,self.staff.user_id})


    def test_hod_deletes_only_visible_files_from_own_department(self):
        import json
        from workspace.models import WorkspaceFile
        self.configure(['files'])
        staff=self.client_for(self.staff.user)
        other=self.client_for(self.other.user)
        with tempfile.TemporaryDirectory() as folder, override_settings(MEDIA_ROOT=folder):
            own=staff.post('/api/files/',{'file':SimpleUploadedFile('notes.txt',b'sales notes')},format='multipart')
            self.assertEqual(own.status_code,201,own.content)
            own_id=own.json()['id']
            foreign=other.post('/api/files/',{
                'file':SimpleUploadedFile('other.txt',b'other notes'),
                'sharing':json.dumps({'scope':'selected','member_ids':[str(self.head.pk)]}),
            },format='multipart')
            self.assertEqual(foreign.status_code,201,foreign.content)
            foreign_id=foreign.json()['id']
            rows={row['id']:row for row in self.hod_client.get('/api/files/').json()['results']}
            self.assertTrue(rows[own_id]['can_delete'])
            self.assertFalse(rows[foreign_id]['can_delete'])
            self.assertEqual(self.hod_client.delete(f'/api/files/{foreign_id}/').status_code,403)
            stored=WorkspaceFile.objects.get(pk=own_id)
            storage,name=stored.file.storage,stored.file.name
            with self.captureOnCommitCallbacks(execute=True):
                self.assertEqual(self.hod_client.delete(f'/api/files/{own_id}/').status_code,204)
            self.assertFalse(WorkspaceFile.objects.filter(pk=own_id).exists())
            self.assertFalse(storage.exists(name))
            self.assertTrue(WorkspaceFile.objects.filter(pk=foreign_id).exists())
