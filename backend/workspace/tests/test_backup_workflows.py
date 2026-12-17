import base64
import io
import json
import os
import sqlite3
import tarfile
import tempfile
from datetime import datetime, timedelta, timezone
from pathlib import Path
from unittest.mock import patch
from django.conf import settings
from django.contrib.auth import get_user_model
from django.core.cache import cache
from django.test import SimpleTestCase, TestCase, Client
from workspace import backup_control as control, backup_storage as storage
from workspace import backup_offsite as offsite, backup_recovery as recovery
from workspace.management.commands.platform_backup import execute


class PrivatePaths:
    def setUp(self):
        super().setUp()
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.base = Path(temp.name)
        env = patch.dict(os.environ, {'BACKUP_CONTROL_ROOT': str(self.base / 'control'),
            'BACKUP_ROOT': str(self.base / 'backups'), 'BACKUP_S3_BUCKET': '', 'BACKUP_S3_ENDPOINT': '',
            'BACKUP_S3_PREFIX': 'test', 'BACKUP_ENCRYPTION_KEY': ''})
        env.start(); self.addCleanup(env.stop)

    def online(self):
        control.write_json(control.root_path() / 'worker.json', {'heartbeat': control.now().isoformat()})


class ScheduleQueueTests(PrivatePaths, SimpleTestCase):
    def test_timezone_and_weekly_schedule(self):
        policy = {**control.DEFAULT_POLICY, 'enabled': True}
        after = datetime(2026, 12, 16, 21, tzinfo=timezone.utc)
        self.assertEqual(control.next_run(policy, after), datetime(2026, 12, 17, 20, 30, tzinfo=timezone.utc))
        policy.update(frequency='weekly', weekday=0)
        self.assertEqual(control.next_run(policy, after), datetime(2026, 12, 20, 20, 30, tzinfo=timezone.utc))
        self.assertIsNone(control.next_run({**policy, 'enabled': False}, after))

    def test_monthly_schedule_clamps_short_months_and_rolls_year(self):
        config = control.validate_policy({**control.DEFAULT_POLICY, 'enabled': True,
                                          'frequency': 'monthly', 'monthday': 31,
                                          'timezone': 'UTC'})
        self.assertEqual(control.next_run(config, datetime(2026, 2, 1, tzinfo=timezone.utc)),
                         datetime(2026, 2, 28, 2, tzinfo=timezone.utc))
        self.assertEqual(control.next_run(config, datetime(2028, 2, 1, tzinfo=timezone.utc)),
                         datetime(2028, 2, 29, 2, tzinfo=timezone.utc))
        self.assertEqual(control.next_run(config, datetime(2026, 2, 28, 3, tzinfo=timezone.utc)),
                         datetime(2026, 3, 31, 2, tzinfo=timezone.utc))
        self.assertEqual(control.next_run(config, datetime(2026, 12, 31, 3, tzinfo=timezone.utc)),
                         datetime(2027, 1, 31, 2, tzinfo=timezone.utc))
        self.assertEqual(control.next_run({**config, 'timezone': 'Asia/Kolkata'},
                         datetime(2026, 2, 1, tzinfo=timezone.utc)),
                         datetime(2026, 2, 27, 20, 30, tzinfo=timezone.utc))
        for invalid in (0, 32, True):
            with self.assertRaises(ValueError):
                control.validate_policy({**config, 'monthday': invalid})

    def test_policy_validation(self):
        for update in ({'timezone': 'Wrong/Zone'}, {'time': '25:00'}, {'keep_count': 1}, {'retention_days': 0}, {'weekday': True}):
            with self.subTest(update=update), self.assertRaises(ValueError):
                control.save_policy({**control.DEFAULT_POLICY, **update})

    def test_offline_duplicate_and_running_jobs(self):
        with self.assertRaisesRegex(ValueError, 'offline'): control.enqueue('create')
        self.online(); job = control.enqueue('create', actor='admin')
        with self.assertRaisesRegex(ValueError, 'Another'): control.enqueue('create')
        self.assertEqual(control.claim()['id'], job['id'])
        self.assertIsNone(control.claim())
        self.assertTrue(control.status()['worker']['blocked'])
        control.update_job(job['id'], status='complete')
        self.assertIsNone(control.claim())

    def test_due_schedule_runs_once(self):
        config = control.save_policy({**control.DEFAULT_POLICY, 'enabled': True})
        control.write_json(control.root_path() / 'scheduler.json', {'policy': config,
            'next_run': (control.now() - timedelta(seconds=5)).isoformat()})
        row = control.claim(); self.assertEqual(row['actor'], 'schedule')
        control.update_job(row['id'], status='failed')
        self.assertIsNone(control.claim())
        self.assertGreater(datetime.fromisoformat(control.status()['next_run']), control.now())

    def test_execute_requires_stopped_writers_and_records_failure(self):
        self.online(); row = control.enqueue('create'); control.claim()
        with self.assertRaisesRegex(ValueError, 'Stop all'): execute(row['id'], False)
        with patch.object(storage, 'create_backup', side_effect=RuntimeError('disk full')):
            self.assertFalse(execute(row['id'], True)['ok'])
        self.assertEqual(control.jobs()[0]['status'], 'failed')


class SnapshotFixture(PrivatePaths):
    def setUp(self):
        super().setUp()
        self.source = self.base / 'live.sqlite3'; self.media = self.base / 'uploads'; self.media.mkdir()
        (self.media / 'original.txt').write_text('original upload')
        with sqlite3.connect(self.source) as db:
            db.executescript("CREATE TABLE sample (name TEXT); INSERT INTO sample VALUES ('original');"
                "CREATE TABLE django_migrations (app TEXT,name TEXT); INSERT INTO django_migrations VALUES ('workspace','0001');"
                "CREATE TABLE django_session (session_key TEXT); INSERT INTO django_session VALUES ('old-login');"
                "CREATE TABLE workspace_accountsession (session_key TEXT); INSERT INTO workspace_accountsession VALUES ('old-login');")
        self.database = {'ENGINE': 'django.db.backends.sqlite3', 'NAME': self.source}
        db_patch = patch.dict(settings.DATABASES, {'default': self.database}); db_patch.start(); self.addCleanup(db_patch.stop)
        media_patch = self.settings(MEDIA_ROOT=self.media); media_patch.enable(); self.addCleanup(media_patch.disable)
        self.backup = storage.create_backup(); storage.verify_backup(self.backup['id'])

    def value(self, path=None):
        with sqlite3.connect(path or self.source) as db: return db.execute('SELECT name FROM sample').fetchone()[0]

    def mutate(self):
        with sqlite3.connect(self.source) as db: db.execute("UPDATE sample SET name='latest'")
        (self.media / 'latest.txt').write_text('latest upload'); (self.media / 'original.txt').write_text('changed upload')

    def run_drill(self):
        target = self.base / 'test-recovery.sqlite3'
        with patch.dict(os.environ, {'BACKUP_DRILL_MODE': '1'}), patch.dict(settings.DATABASES,
                {'default': {'ENGINE': 'django.db.backends.sqlite3', 'NAME': target}}):
            result = recovery.drill(self.backup['id'])
        return result, target


class RecoveryTests(SnapshotFixture, SimpleTestCase):
    def test_company_names_are_captured_at_snapshot_time(self):
        with sqlite3.connect(self.source) as db:
            db.executescript("CREATE TABLE workspace_organization (id INTEGER PRIMARY KEY, name TEXT); INSERT INTO workspace_organization VALUES (1, 'Alpha'), (2, 'Beta');")
        snapshot = storage.create_backup()
        with sqlite3.connect(self.source) as db:
            db.execute("UPDATE workspace_organization SET name='Renamed' WHERE id=1")
        records = {row['id']: row for row in storage.backup_records()}
        self.assertEqual(records[snapshot['id']]['company_names'], ['Alpha', 'Beta'])
        self.assertEqual(records[snapshot['id']]['company_count'], 2)
        self.assertIsNone(records[self.backup['id']]['company_names'])
        self.assertIsNone(records[self.backup['id']]['company_count'])

    def test_bulk_delete_preserves_live_data_and_last_copy(self):
        second = storage.create_backup()
        third = storage.create_backup()
        ids = [self.backup['id'], second['id']]
        with self.assertRaisesRegex(ValueError, 'at least one'):
            storage.deletable_backups(ids + [third['id']])
        self.assertEqual(len(storage.backup_records()), 3)
        self.online()
        job = control.enqueue('delete_many', backup_ids=ids)
        control.claim()
        self.assertTrue(execute(job['id'], False)['ok'])
        self.assertEqual(control.jobs()[0]['result']['deleted_ids'], ids)
        self.assertEqual([row['id'] for row in storage.backup_records()], [third['id']])
        self.assertEqual(self.value(), 'original')
        self.assertEqual((self.media / 'original.txt').read_text(), 'original upload')

    def test_delete_worker_removes_only_selected_snapshot(self):
        other = storage.create_backup()
        self.online()
        job = control.enqueue('delete', self.backup['id'])
        control.claim()
        self.assertTrue(execute(job['id'], False)['ok'])
        self.assertFalse((storage.root_path() / self.backup['id']).exists())
        self.assertEqual([row['id'] for row in storage.backup_records()], [other['id']])
        self.assertEqual(self.value(), 'original')
        self.assertEqual((self.media / 'original.txt').read_text(), 'original upload')
        with self.assertRaisesRegex(ValueError, 'at least one'):
            storage.delete_backup(other['id'])
        with self.assertRaises(ValueError):
            storage.delete_backup('../uploads')

    def test_real_drill_preserves_live_data_and_verifies_uploads(self):
        self.mutate(); result, target = self.run_drill()
        self.assertEqual(result['status'], 'passed'); self.assertEqual(result['uploads_checked'], 1)
        self.assertEqual(result['tables_checked'], 4); self.assertEqual(self.value(target), 'original')
        self.assertEqual(self.value(), 'latest'); self.assertEqual((self.media / 'original.txt').read_text(), 'changed upload')
        with sqlite3.connect(target) as db: self.assertEqual(db.execute('SELECT COUNT(*) FROM django_session').fetchone()[0], 0)

    def test_restore_safety_snapshot_uploads_and_session_revocation(self):
        self.run_drill(); self.mutate(); result = recovery.restore(self.backup['id'])
        self.assertEqual(self.value(), 'original'); self.assertFalse((self.media / 'latest.txt').exists())
        self.assertEqual((self.media / 'original.txt').read_text(), 'original upload')
        self.assertEqual(self.value(storage.backup_directory(result['safety_backup_id']) / 'database.sqlite3'), 'latest')
        with sqlite3.connect(self.source) as db:
            for table in ('django_session', 'workspace_accountsession'):
                self.assertEqual(db.execute('SELECT COUNT(*) FROM ' + table).fetchone()[0], 0)

    def test_failed_restore_rolls_back(self):
        self.run_drill(); self.mutate(); original = recovery.apply_snapshot; calls = []
        def fail_first(backup_id, **kwargs):
            calls.append(backup_id)
            if len(calls) == 1:
                with sqlite3.connect(self.source) as db: db.execute("UPDATE sample SET name='partial'")
                raise ValueError('Interrupted import')
            return original(backup_id, **kwargs)
        with patch.object(recovery, 'apply_snapshot', side_effect=fail_first), self.assertRaisesRegex(RuntimeError, 'previous data was recovered'):
            recovery.restore(self.backup['id'])
        self.assertEqual(self.value(), 'latest'); self.assertTrue((self.media / 'latest.txt').exists())

    def test_corruption_schema_and_missing_test_fail_before_restore(self):
        with self.assertRaisesRegex(ValueError, 'successful recovery test'): recovery.restore(self.backup['id'])
        self.run_drill()
        with sqlite3.connect(self.source) as db: db.execute("INSERT INTO django_migrations VALUES ('workspace','0002')")
        with self.assertRaisesRegex(ValueError, 'different schema'): recovery.restore(self.backup['id'])
        (storage.backup_directory(self.backup['id']) / 'uploads.tar.gz').write_bytes(b'bad')
        with self.assertRaisesRegex(ValueError, 'integrity'): recovery.restore(self.backup['id'])

    def test_drill_rejects_snapshot_without_active_superadmin_and_records_failure(self):
        with sqlite3.connect(self.source) as db:
            db.execute('CREATE TABLE workspace_user (is_active INTEGER,is_staff INTEGER,is_superuser INTEGER)')
            db.execute('INSERT INTO workspace_user VALUES (1,0,0)')
        self.backup = storage.create_backup()
        with self.assertRaisesRegex(ValueError, 'active Super Admin'):
            self.run_drill()
        manifest=storage.read_manifest(storage.backup_directory(self.backup['id']))
        self.assertEqual(manifest['recovery_test']['status'],'failed')
        self.assertEqual(self.value(),'original')

    def test_drill_rejects_live_destination(self):
        with self.assertRaisesRegex(ValueError, 'isolated'): recovery.drill(self.backup['id'])
        with patch.dict(os.environ, {'BACKUP_DRILL_MODE': '1'}), self.assertRaisesRegex(ValueError, 'separate'):
            recovery.drill(self.backup['id'])

    def test_archive_traversal_and_links_rejected(self):
        for name, link in [('../escape.txt', False), ('private_uploads/link', True)]:
            path = self.base / 'evil.tar.gz'
            with tarfile.open(path, 'w:gz') as bundle:
                root = tarfile.TarInfo('private_uploads'); root.type = tarfile.DIRTYPE; bundle.addfile(root)
                item = tarfile.TarInfo(name)
                if link: item.type = tarfile.SYMTYPE; item.linkname = '/etc/passwd'; bundle.addfile(item)
                else: item.size = 1; bundle.addfile(item, io.BytesIO(b'x'))
            with self.assertRaises(ValueError): recovery.extract_uploads(path, self.base / 'extracted')
        self.assertFalse((self.base / 'escape.txt').exists())

    def test_retention_protects_recent_minimum_and_selected_backup(self):
        ids = [self.backup['id']]
        for _ in range(5):
            row = storage.create_backup(); storage.verify_backup(row['id']); ids.append(row['id'])
        for index, backup_id in enumerate(ids):
            directory = storage.backup_directory(backup_id); manifest = storage.read_manifest(directory)
            manifest['created_at'] = (datetime.now(timezone.utc) - timedelta(days=60-index)).isoformat()
            storage.manifest_write(directory, manifest)
        removed = recovery.prune({'retention_days': 14, 'keep_count': 2}, protected=[ids[0]])
        self.assertEqual(len(removed), 3); self.assertTrue(storage.backup_directory(ids[0]).exists())
        self.assertEqual(len(storage.backup_records()), 3)


class FakeBody(io.BytesIO):
    def iter_chunks(self, chunk_size):
        while value := self.read(chunk_size): yield value


class FakeS3:
    def __init__(self): self.objects = {}
    def upload_file(self, filename, bucket, key, **kwargs): self.objects[key] = Path(filename).read_bytes()
    def delete_object(self, **kwargs): self.objects.pop(kwargs['Key'], None)
    def put_object(self, **kwargs): self.objects[kwargs['Key']] = kwargs['Body']
    def get_object(self, **kwargs): return {'Body': FakeBody(self.objects[kwargs['Key']])}
    def download_file(self, bucket, key, filename): Path(filename).write_bytes(self.objects[key])


class OffsiteTests(SnapshotFixture, SimpleTestCase):
    def test_encrypted_remote_round_trip(self):
        key = base64.urlsafe_b64encode(os.urandom(32)).decode(); remote = FakeS3()
        with patch.dict(os.environ, {'BACKUP_S3_BUCKET': 'test-bucket', 'BACKUP_ENCRYPTION_KEY': key}), patch.object(offsite, 'client', return_value=remote):
            self.assertEqual(offsite.upload(self.backup['id'])['status'], 'verified')
            encrypted = next(iter(remote.objects.values()))
            self.assertTrue(encrypted.startswith(offsite.MAGIC)); self.assertNotIn(b'original upload', encrypted)
            original = storage.backup_directory(self.backup['id']); moved = self.base / 'moved'; original.rename(moved)
            self.assertEqual(offsite.fetch(self.backup['id'])['id'], self.backup['id'])
            self.assertEqual(storage.checksum(original / 'database.sqlite3'), storage.checksum(moved / 'database.sqlite3'))

    def test_wrong_key_and_ciphertext_tampering_remove_plaintext(self):
        source = self.base / 'source.bin'; source.write_bytes(os.urandom(3*1024*1024))
        encrypted, output = self.base / 'ciphertext', self.base / 'plaintext'; key = os.urandom(32)
        offsite.encrypt(source, encrypted, key); offsite.decrypt(encrypted, output, key)
        self.assertEqual(storage.checksum(source), storage.checksum(output))
        with self.assertRaises(Exception): offsite.decrypt(encrypted, output, os.urandom(32))
        self.assertFalse(output.exists())
        value = bytearray(encrypted.read_bytes()); value[40] ^= 1; encrypted.write_bytes(value)
        with self.assertRaises(Exception): offsite.decrypt(encrypted, output, key)
        self.assertFalse(output.exists())

    def test_missing_configuration_and_insecure_endpoint(self):
        self.assertFalse(offsite.state()['ready'])
        with patch.dict(os.environ, {'BACKUP_S3_ENDPOINT': 'http://insecure.example'}), self.assertRaises(ValueError): offsite.configuration()


class BackupControlApiTests(PrivatePaths, TestCase):
    def setUp(self):
        super().setUp(); cache.clear(); User = get_user_model()
        self.admin = User.objects.create_superuser('backup-admin@example.test', 'AdminPassword123!', full_name='Backup Admin')
        self.employee = User.objects.create_user('employee@example.test', 'EmployeePassword123!', full_name='Employee')
        self.client = Client(); self.online(); self.backup_id = 'a'*32
        directory = storage.root_path() / self.backup_id; directory.mkdir(parents=True)
        storage.manifest_write(directory, {'id': self.backup_id, 'engine': 'sqlite', 'status': 'complete',
            'created_at': control.now().isoformat(), 'size_bytes': 25, 'verified_at': control.now().isoformat(),
            'format_version': 2, 'inventory': {'tables': {'sample': 1}, 'migrations': []},
            'recovery_test': {'status': 'passed', 'tested_at': control.now().isoformat()}})
    def post(self, data): return self.client.post('/api/platform/backups/requests/', data, content_type='application/json')

    def test_only_superadmins_can_access_and_change(self):
        self.assertIn(self.client.get('/api/platform/backups/control/').status_code, (401,403))
        self.client.force_login(self.employee)
        self.assertEqual(self.post({'kind': 'create'}).status_code, 403)
        self.assertEqual(self.client.get('/api/platform/backups/control/').status_code, 403)

    def test_delete_permissions_confirmation_and_last_copy(self):
        data = {'kind': 'delete', 'backup_id': self.backup_id}
        self.client.force_login(self.employee)
        self.assertEqual(self.post(data).status_code, 403)
        self.client.force_login(self.admin)
        self.assertEqual(self.post(data).status_code, 400)
        data['confirmation'] = 'DELETE ' + self.backup_id
        self.assertEqual(self.post(data).status_code, 409)
        other = storage.root_path() / ('b'*32)
        other.mkdir()
        manifest = storage.read_manifest(storage.backup_directory(self.backup_id))
        storage.manifest_write(other, {**manifest, 'id': other.name})
        self.assertEqual(self.post(data).status_code, 202)
        self.assertTrue(storage.backup_directory(self.backup_id).exists())
        control.claim()
        self.assertTrue(execute(control.jobs()[0]['id'], False)['ok'])
        self.assertEqual(self.client.get('/api/platform/backups/').json()['total'], 1)
        self.assertTrue(other.exists())

    def test_policy_queue_duplicate_and_secret_redaction(self):
        self.client.force_login(self.admin)
        response = self.client.patch('/api/platform/backups/control/', {**control.DEFAULT_POLICY, 'enabled': True}, content_type='application/json')
        self.assertEqual(response.status_code, 200, response.content)
        self.assertEqual(self.post({'kind': 'create'}).status_code, 202)
        self.assertEqual(self.post({'kind': 'create'}).status_code, 409)
        with patch.dict(os.environ, {'AWS_SECRET_ACCESS_KEY': 'top-secret'}): state = self.client.get('/api/platform/backups/control/')
        self.assertNotIn('top-secret', state.content.decode()); self.assertNotIn('password', state.content.decode())

    def test_restore_password_confirmation_and_job_redaction(self):
        self.client.force_login(self.admin)
        data = {'kind': 'restore', 'backup_id': self.backup_id, 'confirmation': 'RESTORE '+self.backup_id}
        self.assertEqual(self.post({**data, 'password': 'wrong'}).status_code, 400)
        self.assertEqual(self.post({**data, 'password': 'AdminPassword123!', 'confirmation': 'wrong'}).status_code, 400)
        response = self.post({**data, 'password': 'AdminPassword123!'})
        self.assertEqual(response.status_code, 202, response.content)
        self.assertNotIn('password', control.jobs()[0]); self.assertNotIn('AdminPassword123!', json.dumps(control.jobs()))

    def test_stale_drill_and_unconfigured_offsite_rejected(self):
        self.client.force_login(self.admin)
        directory = storage.backup_directory(self.backup_id); manifest = storage.read_manifest(directory)
        manifest['recovery_test']['tested_at'] = (control.now()-timedelta(days=8)).isoformat(); storage.manifest_write(directory, manifest)
        self.assertEqual(self.post({'kind':'restore','backup_id':self.backup_id,'password':'AdminPassword123!','confirmation':'RESTORE '+self.backup_id}).status_code, 409)
        self.assertEqual(self.post({'kind':'upload','backup_id':self.backup_id}).status_code, 409)

    def test_csrf_is_required(self):
        strict = Client(enforce_csrf_checks=True); strict.force_login(self.admin)
        self.assertEqual(strict.post('/api/platform/backups/requests/', {'kind':'create'}, content_type='application/json').status_code, 403)

    def test_restore_password_cooldown(self):
        self.client.force_login(self.admin)
        data = {'kind':'restore','backup_id':self.backup_id,'password':'wrong','confirmation':'RESTORE '+self.backup_id}
        for _ in range(5): self.assertEqual(self.post(data).status_code, 400)
        self.assertEqual(self.post({**data,'password':'AdminPassword123!'}).status_code, 409)

    def test_verified_download_and_corrupt_archive_rejection(self):
        self.client.force_login(self.admin)
        directory = storage.backup_directory(self.backup_id)
        manifest = storage.read_manifest(directory); manifest['files'] = {}
        for name in storage.FILES['sqlite']:
            (directory / name).write_bytes(b'sample backup artifact')
            manifest['files'][name] = {'size_bytes': (directory/name).stat().st_size,'sha256':storage.checksum(directory/name)}
        storage.manifest_write(directory, manifest)
        response = self.client.get(f'/api/platform/backups/{self.backup_id}/download/')
        self.assertEqual(response.status_code, 200)
        archive = b''.join(response.streaming_content)
        import zipfile
        with zipfile.ZipFile(io.BytesIO(archive)) as bundle:
            self.assertEqual(set(bundle.namelist()), {'database.sqlite3','uploads.tar.gz','manifest.json'})
        (directory/'uploads.tar.gz').write_bytes(b'corrupt')
        self.assertEqual(self.client.get(f'/api/platform/backups/{self.backup_id}/download/').status_code, 409)

    def test_invalid_offsite_configuration_reports_actionable_error(self):
        self.client.force_login(self.admin)
        with patch.dict(os.environ, {'BACKUP_S3_ENDPOINT':'http://insecure.example'}):
            self.assertTrue(self.client.get('/api/platform/backups/control/').json()['offsite']['configuration_error'])
            self.assertEqual(self.post({'kind':'upload','backup_id':self.backup_id}).status_code, 409)


class RetentionAndConcurrencyTests(PrivatePaths, SimpleTestCase):
    def test_remote_retention_counts_only_verified_copies(self):
        from unittest.mock import Mock
        remote = Mock()
        ids = [f'{n:032x}' for n in range(1,7)]
        objects = []
        for index, backup_id in enumerate(ids):
            key = 'test/'+backup_id+'.zip.aes'
            objects.append({'Key':key,'LastModified':control.now()-timedelta(days=60-index)})
            if index<5: objects.append({'Key':key+'.verified.json','LastModified':control.now()})
        objects.append({'Key':'test/not-a-backup.txt','LastModified':control.now()-timedelta(days=100)})
        remote.get_paginator.return_value.paginate.return_value = [{'Contents':objects}]
        with patch.object(offsite,'client',return_value=remote):
            removed = offsite.prune({'retention_days':14,'keep_count':2},protected=[ids[0]])
        self.assertEqual(set(removed),set(ids[1:3]))
        deleted = [call.kwargs['Key'] for call in remote.delete_object.call_args_list]
        self.assertEqual(len(deleted),4)
        self.assertNotIn('test/'+ids[5]+'.zip.aes',deleted)
        self.assertNotIn('test/not-a-backup.txt',deleted)

    def test_concurrent_requests_produce_exactly_one_queued_job(self):
        from concurrent.futures import ThreadPoolExecutor
        self.online()
        def request(_):
            try: return control.enqueue('create')['id']
            except ValueError: return None
        with ThreadPoolExecutor(max_workers=4) as pool: results=list(pool.map(request,range(8)))
        self.assertEqual(sum(value is not None for value in results),1)
        self.assertEqual(len(control.jobs()),1)
