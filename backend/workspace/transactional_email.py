from urllib.parse import urlsplit
from email.utils import parseaddr

from django.conf import settings
from django.core.mail import get_connection


NON_DELIVERY_BACKENDS = {
    'django.core.mail.backends.console.EmailBackend',
    'django.core.mail.backends.filebased.EmailBackend',
    'django.core.mail.backends.dummy.EmailBackend',
}


def validate_invitation_mail_settings():
    if not settings.DEBUG and settings.EMAIL_BACKEND in NON_DELIVERY_BACKENDS:
        raise ValueError('Configure a delivery email backend for production invitations.')
    if not settings.DEBUG and parseaddr(settings.DEFAULT_FROM_EMAIL)[1].lower() == 'noreply@example.local':
        raise ValueError('Set DEFAULT_FROM_EMAIL to an authorized sender address.')
    origin = urlsplit(settings.FRONTEND_ORIGIN)
    if not settings.DEBUG and (origin.scheme != 'https' or not origin.hostname or
                               origin.hostname in {'localhost', '127.0.0.1', '::1'}):
        raise ValueError('Set FRONTEND_ORIGIN to the public HTTPS address.')
    if settings.EMAIL_USE_TLS and settings.EMAIL_USE_SSL:
        raise ValueError('Enable only one of EMAIL_USE_TLS and EMAIL_USE_SSL.')


def check_invitation_connection():
    validate_invitation_mail_settings()
    connection = get_connection(fail_silently=False)
    try:
        connection.open()
    finally:
        connection.close()
