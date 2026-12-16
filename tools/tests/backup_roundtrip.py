import os,sys,tempfile
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[2]/'backend'))
os.environ['DJANGO_SETTINGS_MODULE']='config.test_settings'
from django.conf import settings
with tempfile.TemporaryDirectory() as tmp:
 root=Path(tmp)
 settings.DATABASES['default']['NAME']=str(root/'live.sqlite3')
 settings.MEDIA_ROOT=root/'uploads';settings.MEDIA_ROOT.mkdir()
 (settings.MEDIA_ROOT/'file.txt').write_text('real attachment contents')
 os.environ.update(BACKUP_ROOT=str(root/'backups'),BACKUP_CONTROL_ROOT=str(root/'control'),BACKUP_S3_BUCKET='')
 import django;django.setup()
 from django.core.management import call_command
 from django.contrib.auth import get_user_model
 from django.contrib.auth.tokens import default_token_generator
 from django.contrib.sessions.models import Session
 from django.db import connections
 from django.utils import timezone
 from datetime import timedelta
 from workspace.models import Organization,AccountSession
 from workspace import backup_storage as storage,backup_recovery as recovery
 call_command('migrate',verbosity=0,interactive=False)
 User=get_user_model()
 admin=User.objects.create_superuser('recovery-test@example.test','Password123!',full_name='Recovery test')
 org=Organization.objects.create(name='Original company',slug='original-company',created_by=admin)
 Session.objects.create(session_key='pre-restore-login',session_data='test-data',expire_date=timezone.now()+timedelta(days=1))
 AccountSession.objects.create(user=admin,session_key='pre-restore-login')
 token=default_token_generator.make_token(admin)
 snapshot=storage.create_backup();storage.verify_backup(snapshot['id'])
 target=root/'isolated-recovery.sqlite3'
 def select_database(path):
  connections.close_all();settings.DATABASES['default']['NAME']=str(path);connections['default'].settings_dict['NAME']=str(path)
 select_database(target);os.environ['BACKUP_DRILL_MODE']='1'
 tested=recovery.drill(snapshot['id'])
 assert User.objects.get(email=admin.email).full_name=='Recovery test'
 assert Organization.objects.get(pk=org.pk).name=='Original company'
 assert not Session.objects.exists() and not AccountSession.objects.exists()
 select_database(root/'live.sqlite3');os.environ.pop('BACKUP_DRILL_MODE')
 assert Session.objects.count()==1
 Organization.objects.filter(pk=org.pk).update(name='Changed company')
 User.objects.create_user('new-after-backup@example.test','Password123!',full_name='New user')
 (settings.MEDIA_ROOT/'file.txt').write_text('changed file')
 restored=recovery.restore(snapshot['id'])
 assert Organization.objects.get(pk=org.pk).name=='Original company'
 assert not User.objects.filter(email='new-after-backup@example.test').exists()
 assert not Session.objects.exists() and not AccountSession.objects.exists()
 admin=User.objects.get(pk=admin.pk)
 assert not default_token_generator.check_token(admin,token)
 assert (settings.MEDIA_ROOT/'file.txt').read_text()=='real attachment contents'
 print('PASS full Django database recovery:',tested['tables_checked'],'tables,',tested['rows_checked'],'rows,',tested['uploads_checked'],'upload; safety copy:',restored['safety_backup_id'])
 connections.close_all()
