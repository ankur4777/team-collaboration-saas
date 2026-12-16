from datetime import timedelta
from django.utils import timezone
from django.test import TestCase
from rest_framework.test import APIClient
from workspace.models import CompanyLicense, Department, EmployeeTask, Meeting, Organization, OrganizationMember, User


class DepartmentHodTests(TestCase):
    def setUp(self):
        self.admin=User.objects.create_user(email='admin@hod.test',password='SafePassword123!',full_name='Admin')
        self.org=Organization.objects.create(name='HOD test',slug='hod-test',created_by=self.admin)
        self.sales=Department.objects.create(organization=self.org,name='Sales',head_name='Legacy name')
        self.engineering=Department.objects.create(organization=self.org,name='Engineering')
        CompanyLicense.objects.update_or_create(organization=self.org,defaults={'status':'active','enforce_modules':True,'modules':['chats','reports','meetings','calendar']})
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
        self.assertEqual(self.hod_client.patch(f"/api/meetings/{row['id']}/",{**data,'revision':row['revision']},format='json').status_code,403)
        staff_client=self.client_for(self.staff.user)
        self.assertIn(row['id'],[m['id'] for m in staff_client.get('/api/meetings/').json()['results']])
        self.configure(['calendar'])
        self.assertEqual(self.hod_client.get('/api/hod/meetings/').status_code,403)
        self.assertEqual(self.hod_client.patch(f"/api/hod/meetings/{row['id']}/",{'cancelled':True,'revision':row['revision']},format='json').status_code,403)
        self.assertEqual(self.hod_client.get('/api/hod/calendar/').status_code,200)
        self.staff.department=self.engineering
        self.staff.save(update_fields=['department'])
        self.assertNotIn(row['id'],[m['id'] for m in staff_client.get('/api/meetings/').json()['results']])

    def test_employee_order_is_scoped(self):
        self.configure(['employees'])
        url=f'/api/hod/employees/{self.staff.pk}/'
        self.assertEqual(self.hod_client.patch(url,{'position_rank':0},format='json').status_code,400)
        self.assertEqual(self.hod_client.patch(url,{'position_rank':2},format='json').status_code,200)
        self.staff.refresh_from_db()
        self.assertEqual(self.staff.position_rank,2)
        self.assertEqual(self.hod_client.patch(url,{'department_id':str(self.engineering.pk)},format='json').status_code,400)
