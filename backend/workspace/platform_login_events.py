"""Record platform-account login outcomes without credentials or session keys."""
import ipaddress
import logging
from datetime import timedelta
from django.db import DatabaseError, transaction
from django.utils import timezone
from .models import PlatformLoginEvent, User

logger = logging.getLogger(__name__)


def record_platform_login(request, email, user=None):
    # Failed attempts are recorded only against a known provider account.
    # Do not collect tenant or unknown email addresses in this log.
    try:
        if user is None:
            if len(email)>254:
                return
            account = User.objects.filter(email__iexact=email,is_staff=True,is_superuser=True,is_active=True).first()
            outcome = 'failed'
        else:
            account = user if user.is_staff and user.is_superuser and user.is_active else None
            outcome = 'success'
        if account is None:
            return
        try:
            ip = str(ipaddress.ip_address(request.META.get('REMOTE_ADDR') or ''))
        except ValueError:
            ip = None
        agent = (request.META.get('HTTP_USER_AGENT') or '')[:255]
        with transaction.atomic():
            PlatformLoginEvent.objects.create(user=account,outcome=outcome,ip_address=ip,user_agent=agent)
    except DatabaseError:
        # Preserve existing authentication availability if optional monitoring fails.
        logger.exception('Platform login event recording failed')
