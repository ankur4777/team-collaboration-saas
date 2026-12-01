import sqlite3
import tempfile
from pathlib import Path
from unittest.mock import patch
from django.conf import settings
from django.contrib.auth import get_user_model
from django.test import SimpleTestCase, TestCase, Client
from workspace import backup_storage


class BackupStorageTests(SimpleTestCase):
    def test_sqlite_snapshot_and_integrity(self):
        with tempfile.TemporaryDirectory() as tmp:
            base=Path(tmp)
            source=base/'source.sqlite3'
            media=base/'uploads'
            media.mkdir()
            (media/'example.txt').write_text('example')
            with sqlite3.connect(source) as db:
                db.execute('CREATE TABLE sample (name TEXT)')
                db.execute("INSERT INTO sample VALUES ('saved')")
            database={'ENGINE':'django.db.backends.sqlite3','NAME':source}
            with self.settings(MEDIA_ROOT=media), patch.object(backup_storage,'root_path',return_value=base/'backups'), patch.dict(settings.DATABASES,{'default':database}):
                result=backup_storage.create_backup()
                self.assertEqual(result['status'],'complete')
                self.assertEqual(len(backup_storage.backup_records()),1)
                verified=backup_storage.verify_backup(result['id'])
                self.assertIsNotNone(verified['verified_at'])
                folder=base/'backups'/result['id']
                with sqlite3.connect(folder/'database.sqlite3') as db:
                    self.assertEqual(db.execute('SELECT name FROM sample').fetchone(),('saved',))
                (folder/'uploads.tar.gz').write_bytes(b'corruption')
                with self.assertRaises(ValueError):
                    backup_storage.verify_backup(result['id'])
                self.assertIsNone(backup_storage.backup_records()[0]['verified_at'])
                with self.assertRaises(ValueError):
                    backup_storage.verify_backup('../invalid')

    def test_failed_backup_record(self):
        with tempfile.TemporaryDirectory() as tmp:
            base=Path(tmp)
            with patch.object(backup_storage,'root_path',return_value=base/'backups'), patch.object(backup_storage,'dump_database',side_effect=RuntimeError('secret')):
                with self.assertRaisesRegex(RuntimeError,'Backup failed. Failed record:'):
                    backup_storage.create_backup()
                self.assertEqual(backup_storage.backup_records()[0]['status'],'failed')


class BackupDirectoryTests(TestCase):
    def test_provider_only_metadata(self):
        User=get_user_model()
        provider=User.objects.create_superuser('backup-provider@example.test','StrongProvider123!',full_name='Provider')
        member=User.objects.create_user('backup-member@example.test','StrongMember123!',full_name='Member')
        client=Client()
        url='/api/platform/backups/'
        client.force_login(member)
        self.assertEqual(client.get(url).status_code,403)
        client.force_login(provider)
        with tempfile.TemporaryDirectory() as tmp, patch.object(backup_storage,'root_path',return_value=Path(tmp)):
            response=client.get(url)
            self.assertEqual(response.status_code,200,response.content)
            self.assertEqual(response.json()['total'],0)
            self.assertEqual(client.post(url,{},content_type='application/json').status_code,405)
