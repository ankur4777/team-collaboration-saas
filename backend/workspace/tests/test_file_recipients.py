import json
import tempfile

from django.contrib.auth import get_user_model
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import TestCase, override_settings

from workspace.models import CompanyLicense, Department, Organization, OrganizationMember, WorkspaceFile


class FileRecipientTests(TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        media = override_settings(MEDIA_ROOT=self.temp.name)
        media.enable()
        self.addCleanup(media.disable)
        User = get_user_model()
        self.owner, self.employee, self.colleague, self.outsider = [
            User.objects.create_user(email=f'{name}@test.invalid', full_name=name)
            for name in ('owner', 'employee', 'colleague', 'outsider')
        ]
        self.org = Organization.objects.create(name='Workspace', slug='files-test', created_by=self.owner)
        self.other = Organization.objects.create(name='Other', slug='other-files-test', created_by=self.outsider)
        for org in (self.org, self.other):
            CompanyLicense.objects.create(organization=org, status='active', enforce_modules=False)
        self.department = Department.objects.create(organization=self.org, name='Design')
        self.other_department = Department.objects.create(organization=self.other, name='Other')
        self.owner_member = OrganizationMember.objects.create(organization=self.org, user=self.owner, role='admin')
        self.employee_member = OrganizationMember.objects.create(organization=self.org, user=self.employee)
        self.colleague_member = OrganizationMember.objects.create(organization=self.org, user=self.colleague, department=self.department)
        self.outsider_member = OrganizationMember.objects.create(organization=self.other, user=self.outsider, role='admin')

    def login(self, user, org=None):
        self.client.force_login(user)
        session = self.client.session
        session['active_organization_id'] = str((org or self.org).pk)
        session.save()

    def upload(self, sharing):
        return self.client.post('/api/files/', {
            'file': SimpleUploadedFile('notes.txt', b'Notes', content_type='text/plain'),
            'sharing': json.dumps(sharing),
        })

    def test_selected_employee_and_department_can_access_but_others_cannot(self):
        self.login(self.owner)
        response = self.upload({'scope':'selected', 'member_ids':[str(self.employee_member.pk)],
                                'department_ids':[str(self.department.pk)]})
        self.assertEqual(response.status_code, 201, response.content)
        file_id = response.json()['id']
        for user in (self.employee, self.colleague):
            self.login(user)
            self.assertIn(file_id, [row['id'] for row in self.client.get('/api/files/').json()['results']])
            self.assertEqual(self.client.get(f'/api/files/{file_id}/download/').status_code, 200)
        self.login(self.outsider, self.other)
        self.assertEqual(self.client.get(f'/api/files/{file_id}/download/').status_code, 404)

    def test_unselected_member_cannot_list_download_or_change_sharing(self):
        self.login(self.owner)
        response = self.upload({'scope':'selected','member_ids':[str(self.employee_member.pk)]})
        file_id = response.json()['id']
        self.login(self.colleague)
        self.assertEqual(self.client.get('/api/files/').json()['results'], [])
        self.assertEqual(self.client.get(f'/api/files/{file_id}/download/').status_code, 404)
        self.assertEqual(self.client.patch(f'/api/files/{file_id}/', data=json.dumps({'scope':'workspace'}),
                                           content_type='application/json').status_code, 404)

    def test_rejects_foreign_or_empty_recipients(self):
        self.login(self.owner)
        for sharing in ({'scope':'selected'}, {'scope':'selected','member_ids':[str(self.outsider_member.pk)]},
                        {'scope':'selected','department_ids':[str(self.other_department.pk)]}):
            self.assertEqual(self.upload(sharing).status_code, 400)
        self.assertFalse(WorkspaceFile.objects.exists())

    def test_only_uploader_or_admin_can_change_sharing(self):
        self.login(self.owner)
        response = self.upload({'scope':'workspace'})
        file_id = response.json()['id']
        self.login(self.employee)
        self.assertEqual(self.client.patch(f'/api/files/{file_id}/', data=json.dumps({'scope':'workspace'}),
                                           content_type='application/json').status_code, 403)
        self.login(self.owner)
        self.assertEqual(self.client.patch(f'/api/files/{file_id}/', data=json.dumps({
            'scope':'selected','department_ids':[str(self.department.pk)]}), content_type='application/json').status_code, 200)
        self.login(self.employee)
        self.assertEqual(self.client.get(f'/api/files/{file_id}/download/').status_code, 404)

    def test_legacy_upload_remains_workspace_wide(self):
        self.login(self.owner)
        response = self.client.post('/api/files/', {'file':SimpleUploadedFile('notes.txt',b'Notes',content_type='text/plain')})
        self.assertEqual(response.status_code, 201)
        self.login(self.employee)
        self.assertEqual(self.client.get(f"/api/files/{response.json()['id']}/download/").status_code, 200)
