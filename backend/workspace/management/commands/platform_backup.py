import json
import logging
from django.core.management.base import BaseCommand, CommandError
from workspace import backup_control as control, backup_storage as storage
from workspace import backup_offsite as offsite, backup_recovery as recovery, company_backups as company, company_recovery


def complete_snapshot():
    result = storage.create_backup()
    storage.verify_backup(result['id'])
    if offsite.configuration()['bucket']:
        offsite.upload(result['id'])
    protected = [row['backup_id'] for row in control.jobs() if row['status'] in ('queued', 'running') and row['backup_id']]
    protected.append(result['id'])
    if offsite.configuration()['bucket']:
        offsite.prune(control.policy(), protected)
    recovery.prune(control.policy(), protected)
    return {'backup_id': result['id'], 'message': 'Backup created and verified'}


def execute(job_id, writers_stopped):
    row = control.read_json(control.job_path(job_id))
    if not row or row['status'] != 'running':
        raise ValueError('Claim this queued operation before executing it')
    kind, backup_id = row['kind'], row['backup_id']
    if kind in ('create', 'restore', 'company_create', 'company_drill', 'company_restore') and not writers_stopped:
        raise ValueError('Stop all application writers before creating or restoring a backup')
    try:
        if kind == 'create':
            result = complete_snapshot()
        elif kind == 'company_create':
            saved = company.create(backup_id, backup_type='scheduled' if row['actor'] == 'schedule' else 'manual')
            company.verify(saved['id'])
            result = {'backup_id': saved['id'], 'company_id': saved['company_id'], 'message': 'Company backup created and verified'}
            # Saving retention settings is explicit opt-in. Legacy schedules never
            # start deleting archives merely because the application was upgraded.
            schedule = control.company_schedules().get(saved['company_id'], {})
            if schedule.get('retention_configured'):
                protected = [saved['id']]
                for job in control.jobs():
                    if job['status'] in ('queued', 'running'):
                        protected.extend(job.get('backup_ids') or [])
                        if job.get('backup_id'):
                            protected.append(job['backup_id'])
                try:
                    cleanup = company.prune(saved['company_id'], schedule['policy'], protected)
                    result['retention_deleted_ids'] = cleanup['removed_ids']
                    result['retention_failed_ids'] = cleanup['failed_ids']
                    result['message'] += f"; retention removed {len(cleanup['removed_ids'])} expired backups"
                    if cleanup['failed_ids']:
                        result['message'] += f"; {len(cleanup['failed_ids'])} cleanup failures"
                except (ValueError, OSError, KeyError, TypeError):
                    logging.getLogger('workspace.backups').exception('Company retention cleanup failed')
                    result['message'] += '; retention cleanup failed; inspect agent logs'
        elif kind == 'company_drill':
            result = {'backup_id': backup_id, **company_recovery.drill(backup_id), 'message': 'Company recovery test passed (database writes rolled back)'}
        elif kind == 'company_restore':
            result = {**company_recovery.restore(backup_id), 'message': 'Eligible company tasks and chat messages recovered; newer records retained'}
        elif kind == 'company_delete_many':
            result = company.delete_many(row['backup_ids'])
        elif kind == 'company_verify':
            company.verify(backup_id)
            result = {'backup_id': backup_id, 'message': 'Company backup verified'}
        elif kind == 'company_delete':
            company.delete(backup_id)
            result = {'backup_id': backup_id, 'message': 'Company backup deleted from server storage'}
        elif kind == 'verify':
            storage.verify_backup(backup_id)
            result = {'backup_id': backup_id, 'message': 'Backup checksums verified'}
        elif kind == 'upload':
            result = {'backup_id': backup_id, 'offsite': offsite.upload(backup_id), 'message': 'Encrypted off-site copy verified'}
        elif kind == 'fetch':
            offsite.fetch(backup_id)
            result = {'backup_id': backup_id, 'message': 'Off-site backup downloaded and verified'}
        elif kind == 'drill':
            result = {'backup_id': backup_id, **recovery.drill(backup_id), 'message': 'Isolated database and upload recovery test passed'}
        elif kind == 'delete_many':
            result = storage.delete_backups(row['backup_ids'])
        elif kind == 'delete':
            result = storage.delete_backup(backup_id)
        elif kind == 'restore':
            result = {**recovery.restore(backup_id), 'message': 'Backup restored; all existing sessions were signed out'}
        else:
            raise ValueError('Invalid backup operation')
        ok = not result.get('failed_ids')
        control.update_job(job_id, status='complete' if ok else 'failed', finished_at=control.now().isoformat(), result=result, message=result['message'])
        return {'ok': ok, 'keep_stopped': False, 'result': result}
    except Exception as exc:
        logging.getLogger('workspace.backups').exception('Backup operation failed; job %s', job_id)
        # Never persist database errors, dump output, credentials or request passwords.
        message = str(exc)[:500] if isinstance(exc, (ValueError, RuntimeError)) else 'Operation failed. Check the backup agent logs.'
        keep_stopped = message.startswith('RESTORE AND ROLLBACK FAILED')
        control.update_job(job_id, status='failed', finished_at=control.now().isoformat(), message=message,
                           result={'keep_stopped': keep_stopped})
        return {'ok': False, 'keep_stopped': keep_stopped, 'message': message}


class Command(BaseCommand):
    help = 'Create, verify, schedule, test and restore private platform backups.'

    def add_arguments(self, parser):
        parser.add_argument('action', choices=('create', 'verify', 'claim', 'execute', 'drill', 'restore', 'fetch', 'abandon', 'heartbeat'))
        parser.add_argument('backup_id', nargs='?')
        parser.add_argument('--writers-stopped', action='store_true')
        parser.add_argument('--confirm', default='')

    def handle(self, *args, **options):
        action, identifier = options['action'], options['backup_id']
        try:
            if action == 'heartbeat':
                result = control.ping()
            elif action == 'claim':
                result = control.claim()
            elif action == 'execute':
                result = execute(identifier, options['writers_stopped'])
            elif action == 'create':
                if not options['writers_stopped'] or identifier:
                    raise ValueError('Stop all application writers and pass --writers-stopped')
                result = complete_snapshot()
            elif action == 'verify':
                result = {'backup_id': storage.verify_backup(identifier)['id'], 'message': 'Backup checksums verified'}
            elif action == 'drill':
                result = recovery.drill(identifier)
            elif action == 'fetch':
                result = {'backup_id': offsite.fetch(identifier)['id']}
            elif action == 'restore':
                if not options['writers_stopped'] or options['confirm'] != identifier:
                    raise ValueError('Stop all application writers and confirm the complete backup ID with --confirm')
                result = recovery.restore(identifier)
            else:
                if not identifier or options['confirm'] != identifier:
                    raise ValueError('Inspect the interrupted operation, then confirm its job ID with --confirm')
                result = control.update_job(identifier, status='failed', finished_at=control.now().isoformat(),
                                            message='Operator acknowledged an interrupted operation; inspect server data before continuing')
            self.stdout.write(json.dumps(result))
        except (ValueError, RuntimeError, OSError, KeyError, TypeError) as exc:
            raise CommandError(str(exc)) from None
