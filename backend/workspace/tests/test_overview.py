from django.contrib.auth import get_user_model
from django.test import Client, TestCase
from workspace.models import CompanyLicense, Department, EmployeeTask, Organization, OrganizationMember


class WorkspaceOverviewTests(TestCase):
    def setUp(self):
        user = get_user_model()
        self.admin = user.objects.create_user('overview-admin@example.test', 'StrongPass123!', full_name='Admin')
        self.employee = user.objects.create_user('overview-employee@example.test', 'StrongPass123!', full_name='Employee')
        self.other = user.objects.create_user('overview-other@example.test', 'StrongPass123!', full_name='Other')
        self.org = Organization.objects.create(name='Workspace', slug='overview', created_by=self.admin)
        self.other_org = Organization.objects.create(name='Other', slug='overview-other', created_by=self.other)
        CompanyLicense.objects.create(organization=self.org, status='active', enforce_modules=False)
        CompanyLicense.objects.create(organization=self.other_org, status='active', enforce_modules=False)
        self.department = Department.objects.create(organization=self.org, name='Product')
        OrganizationMember.objects.create(organization=self.org, user=self.admin, role='admin')
        OrganizationMember.objects.create(organization=self.org, user=self.employee, department=self.department)
        OrganizationMember.objects.create(organization=self.other_org, user=self.other, role='admin')
        EmployeeTask.objects.create(organization=self.org, assignee=self.employee, assigned_by=self.admin, title='Open')
        EmployeeTask.objects.create(organization=self.org, assignee=self.employee, assigned_by=self.admin, title='Done', status='done')
        EmployeeTask.objects.create(organization=self.other_org, assignee=self.other, assigned_by=self.other, title='Private')

    def client_for(self, user, org):
        client = Client()
        client.force_login(user)
        session = client.session
        session['active_organization_id'] = str(org.pk)
        session.save()
        return client

    def test_employee_sees_only_own_tasks(self):
        response = self.client_for(self.employee, self.org).get('/api/overview/')
        self.assertEqual(response.status_code, 200, response.content)
        data = response.json()
        self.assertEqual(data['open_tasks'], 1)
        self.assertEqual([task['title'] for task in data['tasks']], ['Open'])
        self.assertNotIn('departments', data)
        self.assertNotIn('active_employees', data)

    def test_admin_summary_is_scoped_and_counts_all_tasks(self):
        EmployeeTask.objects.bulk_create([
            EmployeeTask(organization=self.org, assignee=self.employee, assigned_by=self.admin, title=f'Task {i}')
            for i in range(205)
        ])
        response = self.client_for(self.admin, self.org).get('/api/overview/')
        self.assertEqual(response.status_code, 200, response.content)
        data = response.json()
        self.assertEqual(data['open_tasks'], 206)
        self.assertEqual(len(data['tasks']), 5)
        self.assertEqual(data['active_employees'], 2)
        self.assertEqual(data['departments'][0]['open_tasks'], 206)
        self.assertEqual(data['departments'][0]['total_tasks'], 207)
        self.assertNotIn('Private', str(data))

    def test_disabled_chat_module_hides_task_data(self):
        license_row = CompanyLicense.objects.get(organization=self.org)
        license_row.enforce_modules = True
        license_row.modules = ['email']
        license_row.save()
        response = self.client_for(self.admin, self.org).get('/api/overview/')
        self.assertEqual(response.status_code, 200, response.content)
        self.assertEqual(response.json()['tasks'], [])
        self.assertEqual(response.json()['open_tasks'], 0)
        self.assertEqual(response.json()['departments'], [])
