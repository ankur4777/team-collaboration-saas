from django.conf import settings
from django.core.mail import EmailMessage, get_connection
from django.core.management.base import BaseCommand, CommandError
from django.core.validators import validate_email
from django.core.exceptions import ValidationError

from workspace.transactional_email import NON_DELIVERY_BACKENDS, validate_invitation_mail_settings


class Command(BaseCommand):
    help = 'Check invitation mail configuration and optionally send a test message.'

    def add_arguments(self, parser):
        parser.add_argument('--to', help='Send a test email to this address after connecting.')

    def handle(self, *args, **options):
        recipient = options.get('to')
        if recipient:
            try:
                validate_email(recipient)
            except ValidationError:
                raise CommandError('Enter a valid test recipient address.')
        try:
            validate_invitation_mail_settings()
        except ValueError as exc:
            raise CommandError(str(exc))
        if settings.EMAIL_BACKEND in NON_DELIVERY_BACKENDS:
            raise CommandError('The configured backend does not deliver external email. Configure SMTP first.')
        connection = get_connection(fail_silently=False)
        try:
            connection.open()
            if recipient:
                sent = EmailMessage('TeamWorkspace invitation email test',
                                    'This is a test of the TeamWorkspace outgoing mail service.',
                                    settings.DEFAULT_FROM_EMAIL, [recipient], connection=connection).send()
                if not sent:
                    raise CommandError('The mail backend did not accept the test message.')
        except CommandError:
            raise
        except Exception as exc:
            code = getattr(exc, 'smtp_code', None)
            detail = f' (SMTP {code})' if isinstance(code, int) else ''
            raise CommandError(f'Mail connection or delivery failed: {type(exc).__name__}{detail}. Check server SMTP settings.')
        finally:
            connection.close()
        self.stdout.write(self.style.SUCCESS('Test message submitted.' if recipient else 'Mail connection opened successfully.'))
