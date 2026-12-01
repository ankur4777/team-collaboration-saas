from django.core.management.base import BaseCommand, CommandError
from workspace.backup_storage import create_backup, verify_backup


class Command(BaseCommand):
    help = 'Create or verify private platform backups. Creation requires all application writers stopped.'

    def add_arguments(self, parser):
        parser.add_argument('action',choices=('create','verify'))
        parser.add_argument('backup_id',nargs='?')
        parser.add_argument('--writers-stopped',action='store_true',help='Confirm all application writers are stopped')

    def handle(self,*args,**options):
        try:
            if options['action']=='create':
                if not options['writers_stopped'] or options['backup_id']:
                    raise CommandError('Stop all application writers and pass --writers-stopped')
                result=create_backup()
                self.stdout.write(self.style.SUCCESS('Backup created: '+result['id']))
            else:
                if not options['backup_id']:
                    raise CommandError('Provide a backup ID')
                result=verify_backup(options['backup_id'])
                self.stdout.write(self.style.SUCCESS('Checksums verified: '+result['id']))
        except (ValueError,RuntimeError,OSError,KeyError) as exc:
            raise CommandError(str(exc)) from None
