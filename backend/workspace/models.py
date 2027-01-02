import secrets


def invite_expiry():
    from django.utils import timezone
    from datetime import timedelta
    return timezone.now() + timedelta(days=7)

import uuid
from datetime import timedelta
from django.contrib.auth.models import AbstractBaseUser, BaseUserManager, PermissionsMixin
from django.db import models
from django.utils import timezone


def make_id():
    return uuid.uuid4()


class UserManager(BaseUserManager):
    # This manager is serialized in the existing 0001_initial migration.
    # Keep it migration-aware to avoid a spurious AlterModelManagers change.
    use_in_migrations = True

    def create_user(self, email, password=None, **extra_fields):
        if not email:
            raise ValueError('An email address is required')
        email = self.normalize_email(email).lower()
        user = self.model(email=email, **extra_fields)
        user.set_password(password)
        user.save(using=self._db)
        return user

    def create_superuser(self, email, password=None, **extra_fields):
        extra_fields.setdefault('is_staff', True)
        extra_fields.setdefault('is_superuser', True)
        if not extra_fields['is_staff'] or not extra_fields['is_superuser']:
            raise ValueError('Superuser must have is_staff=True and is_superuser=True')
        return self.create_user(email, password, **extra_fields)


def profile_avatar_path(instance, filename):
    from pathlib import Path
    return f'profiles/{instance.pk}/{uuid.uuid4().hex}{Path(filename).suffix.lower()}'


class User(AbstractBaseUser, PermissionsMixin):
    id = models.UUIDField(primary_key=True, default=make_id, editable=False)
    email = models.EmailField(unique=True, max_length=254)
    full_name = models.CharField(max_length=150)
    avatar = models.FileField(upload_to=profile_avatar_path, blank=True)
    is_active = models.BooleanField(default=True)
    is_staff = models.BooleanField(default=False)
    email_verified_at = models.DateTimeField(null=True, blank=True)
    # Rotating this number invalidates every prior session, including pre-upgrade ones.
    session_generation = models.PositiveIntegerField(default=0)
    created_at = models.DateTimeField(auto_now_add=True)
    objects = UserManager()
    USERNAME_FIELD = 'email'
    REQUIRED_FIELDS = ['full_name']

    def __str__(self):
        return self.email


class Organization(models.Model):
    id = models.UUIDField(primary_key=True, default=make_id, editable=False)
    name = models.CharField(max_length=140)
    slug = models.SlugField(max_length=160, unique=True)
    logo = models.FileField(upload_to='organization-logos/', blank=True, default='')
    logo_updated_at = models.DateTimeField(null=True, blank=True)
    name_color = models.CharField(max_length=7, default='#172033')
    created_by = models.ForeignKey(User, on_delete=models.PROTECT, related_name='created_organizations')
    created_at = models.DateTimeField(auto_now_add=True)
    deleted_at = models.DateTimeField(null=True, blank=True)
    deleted_by = models.ForeignKey(User, null=True, blank=True, on_delete=models.SET_NULL, related_name='deleted_organizations')

    def __str__(self):
        return self.name


class PlatformLoginEvent(models.Model):
    id = models.UUIDField(primary_key=True, default=make_id, editable=False)
    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name='platform_login_events')
    outcome = models.CharField(max_length=12, choices=[('success','Success'),('failed','Failed')])
    ip_address = models.GenericIPAddressField(null=True, blank=True)
    user_agent = models.CharField(max_length=255, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['-created_at', '-pk']
        indexes = [models.Index(fields=['user','created_at'], name='platform_login_user_date')]


class PlatformAnnouncement(models.Model):
    id = models.UUIDField(primary_key=True, default=make_id, editable=False)
    organization = models.ForeignKey(Organization, null=True, blank=True, on_delete=models.CASCADE, related_name='platform_announcements')
    actor = models.ForeignKey(User, on_delete=models.PROTECT, related_name='published_announcements')
    title = models.CharField(max_length=160)
    body = models.TextField(max_length=2000)
    severity = models.CharField(max_length=12, choices=[('info','Information'),('important','Important')], default='info')
    is_active = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['-created_at', '-pk']


class PlatformConfiguration(models.Model):
    id = models.PositiveSmallIntegerField(primary_key=True, default=1, editable=False)
    platform_name = models.CharField(max_length=80, default='TeamWorkspace')
    issuer_name = models.CharField(max_length=140, blank=True)
    support_email = models.EmailField(blank=True)
    business_website = models.URLField(max_length=250, blank=True)
    default_currency = models.CharField(max_length=3, default='CAD')
    updated_at = models.DateTimeField(auto_now=True)


class SubscriptionPlan(models.Model):
    id = models.UUIDField(primary_key=True, default=make_id, editable=False)
    name = models.CharField(max_length=80, unique=True)
    description = models.CharField(max_length=500, blank=True)
    currency = models.CharField(max_length=3)
    monthly_price = models.DecimalField(max_digits=12, decimal_places=2)
    yearly_price = models.DecimalField(max_digits=12, decimal_places=2)
    seat_limit = models.PositiveIntegerField(null=True, blank=True)
    storage_limit_mib = models.PositiveIntegerField(null=True, blank=True)
    modules = models.JSONField(default=list, blank=True)
    enforce_modules = models.BooleanField(default=True)
    is_active = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['name', 'pk']


class CompanyLicense(models.Model):
    class Status(models.TextChoices):
        UNASSIGNED = 'unassigned', 'Unassigned'
        TRIAL = 'trial', 'Trial'
        ACTIVE = 'active', 'Active'
        SUSPENDED = 'suspended', 'Suspended'
        CANCELLED = 'cancelled', 'Cancelled'

    organization = models.OneToOneField(Organization, on_delete=models.CASCADE, related_name='license')
    contact_email = models.EmailField(blank=True)
    country = models.CharField(max_length=80, blank=True)
    country_code = models.CharField(max_length=5, blank=True)
    phone = models.CharField(max_length=15, blank=True)
    website = models.URLField(max_length=250, blank=True)
    tax_number = models.CharField(max_length=60, blank=True)
    address = models.CharField(max_length=500, blank=True)
    plan = models.CharField(max_length=80, blank=True)
    status = models.CharField(max_length=16, choices=Status.choices, default=Status.UNASSIGNED)
    seat_limit = models.PositiveIntegerField(null=True, blank=True)
    starts_on = models.DateField(null=True, blank=True)
    ends_on = models.DateField(null=True, blank=True)
    starts_time = models.TimeField(null=True, blank=True)
    ends_time = models.TimeField(null=True, blank=True)
    time_zone = models.CharField(max_length=64, blank=True)
    billing_cycle = models.CharField(max_length=10, choices=(('monthly', 'Monthly'), ('yearly', 'Yearly')), default='monthly')
    modules = models.JSONField(default=list, blank=True)
    enforce_modules = models.BooleanField(default=False)
    updated_at = models.DateTimeField(auto_now=True)


class SubscriptionRenewal(models.Model):
    organization = models.ForeignKey(Organization, on_delete=models.PROTECT, related_name='subscription_renewals')
    actor = models.ForeignKey(User, on_delete=models.PROTECT, related_name='subscription_renewals')
    request_id = models.UUIDField()
    days = models.PositiveIntegerField()
    previous_start = models.DateField(null=True, blank=True)
    previous_end = models.DateField(null=True, blank=True)
    previous_status = models.CharField(max_length=16)
    new_start = models.DateField()
    new_end = models.DateField()
    new_status = models.CharField(max_length=16)
    reactivate = models.BooleanField(default=False)
    note = models.CharField(max_length=500, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['-created_at', '-pk']
        constraints = [models.UniqueConstraint(fields=['organization', 'request_id'], name='uq_company_renewal_request')]


class BillingInvoice(models.Model):
    class Status(models.TextChoices):
        UNPAID = 'unpaid', 'Unpaid'
        PAID = 'paid', 'Paid'
        VOID = 'void', 'Void'

    id = models.UUIDField(primary_key=True, default=make_id, editable=False)
    organization = models.ForeignKey(Organization, on_delete=models.PROTECT, related_name='billing_invoices')
    actor = models.ForeignKey(User, on_delete=models.PROTECT, related_name='issued_invoices')
    request_id = models.UUIDField()
    company_name = models.CharField(max_length=140)
    contact_email = models.EmailField(blank=True)
    contact_phone = models.CharField(max_length=32, blank=True, default='')
    transaction_id = models.CharField(max_length=120, blank=True, default='')
    issuer_name = models.CharField(max_length=140)
    description = models.CharField(max_length=300)
    # Immutable item snapshots; an empty list denotes a legacy single-charge invoice.
    line_items = models.JSONField(default=list, blank=True)
    billing_details = models.JSONField(default=dict, blank=True)
    received_amount = models.DecimalField(max_digits=12, decimal_places=2, default=0)
    credit_amount = models.DecimalField(max_digits=12, decimal_places=2, default=0)
    refund_amount = models.DecimalField(max_digits=12, decimal_places=2, default=0)
    currency = models.CharField(max_length=3)
    amount = models.DecimalField(max_digits=12, decimal_places=2)
    issued_on = models.DateField()
    due_on = models.DateField(null=True, blank=True)
    status = models.CharField(max_length=10, choices=Status.choices, default=Status.UNPAID)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['-created_at', '-pk']
        constraints = [models.UniqueConstraint(fields=['organization','request_id'], name='uq_invoice_request')]

    @property
    def number(self):
        return 'TW-' + self.pk.hex.upper()

    @property
    def balance_due(self):
        return max(self.amount-self.credit_amount-self.received_amount+self.refund_amount, 0) if self.status != 'void' else 0

    @property
    def refundable_amount(self):
        return max(self.received_amount-self.refund_amount-(self.amount-self.credit_amount), 0)

    @property
    def billing_items(self):
        return self.line_items or [{'description': self.description, 'quantity': 1,
                                    'unit_price': str(self.amount), 'amount': str(self.amount)}]


class BillingPayment(models.Model):
    invoice = models.OneToOneField(BillingInvoice, on_delete=models.PROTECT, related_name='payment')
    actor = models.ForeignKey(User, on_delete=models.PROTECT, related_name='recorded_payments')
    paid_on = models.DateField()
    method = models.CharField(max_length=20)
    reference = models.CharField(max_length=120)
    note = models.CharField(max_length=300, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)


class BillingEntry(models.Model):
    """Append-only financial entries. Only pending payment decisions can change."""
    id = models.UUIDField(primary_key=True, default=make_id, editable=False)
    invoice = models.ForeignKey(BillingInvoice, on_delete=models.PROTECT, related_name='entries')
    actor = models.ForeignKey(User, on_delete=models.PROTECT, related_name='billing_entries')
    reviewer = models.ForeignKey(User, null=True, blank=True, on_delete=models.PROTECT, related_name='reviewed_billing_entries')
    kind = models.CharField(max_length=10, choices=(('payment','Payment'),('credit','Credit note'),('refund','Refund')))
    status = models.CharField(max_length=10, choices=(('pending','Pending'),('approved','Approved'),('rejected','Rejected')))
    amount = models.DecimalField(max_digits=12, decimal_places=2)
    occurred_on = models.DateField()
    method = models.CharField(max_length=20, blank=True)
    reference = models.CharField(max_length=120, blank=True)
    note = models.CharField(max_length=300, blank=True)
    decision_reason = models.CharField(max_length=300, blank=True)
    workspace_submitted = models.BooleanField(default=False)
    created_at = models.DateTimeField(auto_now_add=True)
    decided_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ['created_at','pk']
        indexes = [models.Index(fields=['status','kind','occurred_on'], name='billing_entry_report_idx')]

    @property
    def number(self):
        return ('CN-' if self.kind == 'credit' else 'RF-' if self.kind == 'refund' else 'PM-') + self.pk.hex.upper()


class BillingPaymentProof(models.Model):
    entry = models.OneToOneField(BillingEntry,on_delete=models.PROTECT,related_name='proof')
    image = models.BinaryField()
    sha256 = models.CharField(max_length=64)
    created_at = models.DateTimeField(auto_now_add=True)


class SubscriptionChangeRequest(models.Model):
    id = models.UUIDField(primary_key=True,default=make_id,editable=False)
    organization = models.ForeignKey(Organization,on_delete=models.PROTECT,related_name='subscription_requests')
    requester = models.ForeignKey(User,on_delete=models.PROTECT,related_name='subscription_requests')
    reviewer = models.ForeignKey(User,null=True,blank=True,on_delete=models.PROTECT,related_name='reviewed_subscription_requests')
    kind = models.CharField(max_length=12,choices=(('renewal','Renewal'),('upgrade','Upgrade'),('downgrade','Downgrade'),('seats','Additional seats')))
    status = models.CharField(max_length=10,choices=(('pending','Pending'),('approved','Approved'),('rejected','Rejected')),default='pending')
    details = models.JSONField(default=dict)
    note = models.CharField(max_length=500,blank=True)
    decision_reason = models.CharField(max_length=500,blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    decided_at = models.DateTimeField(null=True,blank=True)

    class Meta:
        ordering = ['-created_at','-pk']
        indexes = [models.Index(fields=['organization','status'],name='subscription_request_idx')]


def billing_midnight():
    from datetime import time
    return time(0,0)


class BillingSchedule(models.Model):
    organization = models.OneToOneField(Organization, on_delete=models.PROTECT, related_name='billing_schedule')
    actor = models.ForeignKey(User, on_delete=models.PROTECT, related_name='billing_schedules')
    source_invoice = models.ForeignKey(BillingInvoice, null=True, blank=True, on_delete=models.PROTECT, related_name='billing_schedules')
    enabled = models.BooleanField(default=False)
    cycle = models.CharField(max_length=10, choices=(('monthly','Monthly'),('yearly','Yearly')), default='monthly')
    next_on = models.DateField(null=True, blank=True)
    next_time = models.TimeField(default=billing_midnight)
    time_zone = models.CharField(max_length=64, blank=True, default='')
    anchor_day = models.PositiveSmallIntegerField(default=1)
    due_days = models.PositiveSmallIntegerField(default=14)
    reminders_enabled = models.BooleanField(default=False)
    reminder_days = models.PositiveSmallIntegerField(default=3)
    last_invoice = models.ForeignKey(BillingInvoice, null=True, blank=True, on_delete=models.PROTECT, related_name='last_schedule_runs')
    updated_at = models.DateTimeField(auto_now=True)


class BillingReminder(models.Model):
    invoice = models.ForeignKey(BillingInvoice, on_delete=models.PROTECT, related_name='reminders')
    stage = models.CharField(max_length=10, choices=(('due','Upcoming due'),('overdue','Overdue')))
    status = models.CharField(max_length=10, choices=(('sending','Sending'),('sent','Sent'),('failed','Failed')))
    created_at = models.DateTimeField(auto_now_add=True)
    sent_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        constraints = [models.UniqueConstraint(fields=['invoice','stage'], name='uq_invoice_reminder_stage')]


class SupportTicket(models.Model):
    id = models.UUIDField(primary_key=True, default=make_id, editable=False)
    organization = models.ForeignKey(Organization, on_delete=models.PROTECT, related_name='support_tickets')
    requester = models.ForeignKey(User, on_delete=models.PROTECT, related_name='support_requests')
    subject = models.CharField(max_length=160)
    priority = models.CharField(max_length=10, choices=[('normal','Normal'),('high','High')], default='normal')
    status = models.CharField(max_length=20, choices=[('open','Open'),('in_progress','In progress'),('resolved','Resolved'),('closed','Closed')], default='open')
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['-updated_at', '-pk']


class SupportReply(models.Model):
    ticket = models.ForeignKey(SupportTicket, on_delete=models.CASCADE, related_name='replies')
    author = models.ForeignKey(User, on_delete=models.PROTECT, related_name='support_replies')
    from_provider = models.BooleanField(default=False)
    body = models.TextField()
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['created_at', 'pk']


class PlatformAuditEntry(models.Model):
    organization = models.ForeignKey(Organization, null=True, blank=True, on_delete=models.PROTECT, related_name='platform_audit_entries')
    actor = models.ForeignKey(User, on_delete=models.PROTECT, related_name='platform_audit_entries')
    action = models.CharField(max_length=40)
    changes = models.JSONField(default=dict)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['-created_at', '-pk']


class OrganizationMember(models.Model):
    class Role(models.TextChoices):
        ADMIN = 'admin', 'Admin'
        MEMBER = 'member', 'Member'

    id = models.UUIDField(primary_key=True, default=make_id, editable=False)
    organization = models.ForeignKey(Organization, on_delete=models.CASCADE, related_name='members')
    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name='organization_memberships')
    department = models.ForeignKey('Department', null=True, blank=True, on_delete=models.SET_NULL, related_name='employees')
    role = models.CharField(max_length=16, choices=Role.choices, default=Role.MEMBER)
    department_module_overrides = models.JSONField(default=dict, blank=True)
    contact_phone = models.CharField(max_length=16, blank=True)
    job_title = models.CharField(max_length=100, blank=True)
    position_rank = models.PositiveIntegerField(default=100)
    is_senior = models.BooleanField(default=False)
    suspended_until = models.DateTimeField(null=True, blank=True)
    suspension_reason = models.CharField(max_length=500, blank=True)
    joined_at = models.DateTimeField(auto_now_add=True)
    last_seen_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        constraints = [models.UniqueConstraint(fields=['organization', 'user'], name='uq_organization_user')]


class OrganizationTheme(models.Model):
    """Brand colors selected by an organization administrator."""
    organization = models.OneToOneField(Organization, on_delete=models.CASCADE, related_name='theme')
    primary_color = models.CharField(max_length=7, default='#f00018')
    updated_at = models.DateTimeField(auto_now=True)


class Invitation(models.Model):
    id = models.UUIDField(primary_key=True, default=make_id, editable=False)
    organization = models.ForeignKey(Organization, on_delete=models.CASCADE, related_name='invitations')
    email = models.EmailField(max_length=254)
    full_name = models.CharField(max_length=150, blank=True)
    job_title = models.CharField(max_length=100, blank=True)
    department = models.ForeignKey('Department', null=True, blank=True, on_delete=models.SET_NULL, related_name='invitations')
    team = models.ForeignKey('Team', null=True, blank=True, on_delete=models.SET_NULL, related_name='invitations')
    role = models.CharField(max_length=16, choices=OrganizationMember.Role.choices, default=OrganizationMember.Role.MEMBER)
    token_hash = models.CharField(max_length=64, unique=True)
    invited_by = models.ForeignKey(User, on_delete=models.PROTECT, related_name='invitations_sent')
    issued_by_hod = models.BooleanField(default=False)
    expires_at = models.DateTimeField(default=invite_expiry)
    accepted_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    @staticmethod
    def generate_token():
        return secrets.token_urlsafe(36)

    @property
    def is_valid(self):
        return self.accepted_at is None and self.expires_at > timezone.now()


class Department(models.Model):
    id = models.UUIDField(primary_key=True, default=make_id, editable=False)
    organization = models.ForeignKey(Organization, on_delete=models.CASCADE, related_name='departments')
    name = models.CharField(max_length=120)
    head_name = models.CharField(max_length=150, blank=True, default='')
    head_member = models.OneToOneField(OrganizationMember, null=True, blank=True, on_delete=models.SET_NULL, related_name='headed_department')
    hod_modules = models.JSONField(default=list, blank=True)


    class Meta:
        ordering = ['name', 'id']
        constraints = [models.UniqueConstraint(fields=['organization', 'name'], name='uq_department_org_name')]


class Team(models.Model):
    id = models.UUIDField(primary_key=True, default=make_id, editable=False)
    organization = models.ForeignKey(Organization, on_delete=models.CASCADE, related_name='teams')
    department = models.ForeignKey(Department, null=True, blank=True, on_delete=models.SET_NULL, related_name='teams')
    name = models.CharField(max_length=120)
    description = models.CharField(max_length=500, blank=True)
    created_by = models.ForeignKey(User, on_delete=models.PROTECT, related_name='teams_created')
    created_at = models.DateTimeField(auto_now_add=True)

    archived_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        constraints = [models.UniqueConstraint(fields=['organization', 'name'], name='uq_team_name_per_org')]


class TeamMember(models.Model):
    class Role(models.TextChoices):
        OWNER = 'owner', 'Owner'
        MEMBER = 'member', 'Member'

    id = models.UUIDField(primary_key=True, default=make_id, editable=False)
    team = models.ForeignKey(Team, on_delete=models.CASCADE, related_name='members')
    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name='team_memberships')
    role = models.CharField(max_length=16, choices=Role.choices, default=Role.MEMBER)
    joined_at = models.DateTimeField(default=timezone.now)

    class Meta:
        constraints = [models.UniqueConstraint(fields=['team', 'user'], name='uq_team_user')]


class Channel(models.Model):
    id = models.UUIDField(primary_key=True, default=make_id, editable=False)
    team = models.ForeignKey(Team, on_delete=models.CASCADE, related_name='channels')
    name = models.CharField(max_length=100)
    description = models.CharField(max_length=500, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    is_private = models.BooleanField(default=False)
    archived_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        constraints = [models.UniqueConstraint(fields=['team', 'name'], name='uq_channel_name_per_team')]


class PrivateChannelMember(models.Model):
    channel = models.ForeignKey(Channel, on_delete=models.CASCADE, related_name='private_members')
    team_member = models.ForeignKey(TeamMember, on_delete=models.CASCADE, related_name='private_channel_memberships')
    joined_at = models.DateTimeField(default=timezone.now)

    class Meta:
        constraints = [models.UniqueConstraint(fields=['channel', 'team_member'], name='uq_private_channel_member')]


class Message(models.Model):
    id = models.UUIDField(primary_key=True, default=make_id, editable=False)
    channel = models.ForeignKey(Channel, on_delete=models.CASCADE, related_name='messages')
    sender = models.ForeignKey(User, on_delete=models.PROTECT, related_name='messages_sent')
    body = models.TextField(max_length=4000)
    reply_to = models.ForeignKey('self', null=True, blank=True, on_delete=models.SET_NULL, related_name='+')
    is_forwarded = models.BooleanField(default=False)
    pinned_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    edited_at = models.DateTimeField(null=True, blank=True)
    deleted_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ['created_at', 'id']


class ChannelReadCursor(models.Model):
    """Per-user read position in a team channel.

    Membership of the team and organization is independently checked before
    reading or updating this cursor. Old cursors never grant access.
    """
    id = models.UUIDField(primary_key=True, default=make_id, editable=False)
    channel = models.ForeignKey(Channel, on_delete=models.CASCADE, related_name='read_cursors')
    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name='channel_read_cursors')
    last_read_at = models.DateTimeField(null=True, blank=True)

    is_muted = models.BooleanField(default=False)
    is_pinned = models.BooleanField(default=False)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=['channel', 'user'], name='uq_channel_read_user'),
        ]


class ChatConversation(models.Model):
    """Private direct or group chat scoped to one company workspace."""

    class Kind(models.TextChoices):
        DIRECT = 'direct', 'Direct'
        GROUP = 'group', 'Group'

    id = models.UUIDField(primary_key=True, default=make_id, editable=False)
    organization = models.ForeignKey(Organization, on_delete=models.CASCADE, related_name='chat_conversations')
    department = models.ForeignKey(Department, null=True, blank=True, on_delete=models.PROTECT, related_name='chat_groups')
    kind = models.CharField(max_length=8, choices=Kind.choices)
    title = models.CharField(max_length=100, blank=True)
    # Deterministic hash for one direct chat per pair, unique across tenants.
    # Null is allowed for group chats and for archived direct chats.
    direct_key = models.CharField(max_length=64, unique=True, null=True, blank=True)
    created_by = models.ForeignKey(User, on_delete=models.PROTECT, related_name='chats_created')
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['-updated_at', '-created_at']


class ChatParticipant(models.Model):
    id = models.UUIDField(primary_key=True, default=make_id, editable=False)
    conversation = models.ForeignKey(ChatConversation, on_delete=models.CASCADE, related_name='participants')
    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name='chat_memberships')
    joined_at = models.DateTimeField(auto_now_add=True)
    # Latest message timestamp explicitly viewed by this participant.
    last_read_at = models.DateTimeField(null=True, blank=True)

    archived_at = models.DateTimeField(null=True, blank=True)
    deleted_at = models.DateTimeField(null=True, blank=True)

    is_muted = models.BooleanField(default=False)
    is_pinned = models.BooleanField(default=False)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=['conversation', 'user'], name='uq_chat_participant'),
        ]


class ChatMessage(models.Model):
    id = models.UUIDField(primary_key=True, default=make_id, editable=False)
    conversation = models.ForeignKey(ChatConversation, on_delete=models.CASCADE, related_name='messages')
    sender = models.ForeignKey(User, on_delete=models.PROTECT, related_name='private_messages_sent')
    body = models.TextField(max_length=4000)
    card = models.JSONField(null=True, blank=True)
    reply_to = models.ForeignKey('self', null=True, blank=True, on_delete=models.SET_NULL, related_name='+')
    is_forwarded = models.BooleanField(default=False)
    pinned_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    edited_at = models.DateTimeField(null=True, blank=True)
    deleted_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ['created_at', 'id']
        indexes = [models.Index(fields=['conversation', '-created_at', '-id'], name='chat_message_recent_idx')]


class DeletedGroupHistory(models.Model):
    """Read-only snapshots retained for workspace admins and platform admins."""
    id = models.UUIDField(primary_key=True, default=make_id, editable=False)
    kind = models.CharField(max_length=8, default='group')
    organization = models.ForeignKey(Organization, on_delete=models.PROTECT, related_name='deleted_group_history')
    deleted_by = models.ForeignKey(User, null=True, blank=True, on_delete=models.SET_NULL, related_name='deleted_groups')
    deleted_by_name = models.CharField(max_length=150)
    deleted_by_email = models.EmailField(max_length=254)
    deleted_by_role = models.CharField(max_length=16)
    group_title = models.CharField(max_length=100)
    group_created_at = models.DateTimeField()
    deleted_at = models.DateTimeField(auto_now_add=True)
    workspace_admin_visible = models.BooleanField(default=False)
    participants = models.JSONField(default=list)
    messages = models.JSONField(default=list)

    class Meta:
        ordering = ['-deleted_at', '-pk']
        indexes = [models.Index(fields=['organization', 'deleted_at'], name='deleted_group_org_date')]


class ChatReaction(models.Model):
    """One emoji by one user per private/group message."""
    id = models.UUIDField(primary_key=True, default=make_id, editable=False)
    message = models.ForeignKey(ChatMessage, on_delete=models.CASCADE, related_name='reactions')
    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name='chat_reactions')
    emoji = models.CharField(max_length=8)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(
                fields=['message', 'user', 'emoji'],
                name='uq_chat_reaction_message_user_emoji',
            ),
        ]


class MentionNotification(models.Model):
    """Durable, recipient-specific mention in an accessible chat or channel."""
    id = models.UUIDField(primary_key=True, default=make_id, editable=False)
    organization = models.ForeignKey(Organization, on_delete=models.CASCADE, related_name='mention_notifications')
    recipient = models.ForeignKey(User, on_delete=models.CASCADE, related_name='mention_notifications')
    chat_message = models.ForeignKey(
        ChatMessage, on_delete=models.CASCADE, related_name='mention_notifications',
        null=True, blank=True,
    )
    channel_message = models.ForeignKey(
        Message, on_delete=models.CASCADE, related_name='mention_notifications',
        null=True, blank=True,
    )
    read_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [
            models.CheckConstraint(
                condition=(
                    models.Q(chat_message__isnull=False, channel_message__isnull=True)
                    | models.Q(chat_message__isnull=True, channel_message__isnull=False)
                ),
                name='ck_mention_single_message',
            ),
            models.UniqueConstraint(fields=['recipient', 'chat_message'], name='uq_mention_chat_recipient'),
            models.UniqueConstraint(fields=['recipient', 'channel_message'], name='uq_mention_channel_recipient'),
        ]
        indexes = [
            models.Index(fields=['organization', 'recipient', 'created_at'], name='idx_mention_org_user_date'),
        ]


def private_attachment_path(instance, filename):
    """Return a random key: users cannot choose private storage paths."""
    from pathlib import Path
    suffix = Path(instance.original_name).suffix.lower()
    return f'organizations/{instance.organization_id}/{uuid.uuid4().hex}{suffix}'


class PrivateAttachment(models.Model):
    """An attachment belongs to exactly one company channel or chat."""
    id = models.UUIDField(primary_key=True, default=make_id, editable=False)
    organization = models.ForeignKey(Organization, on_delete=models.CASCADE, related_name='private_attachments')
    uploaded_by = models.ForeignKey(User, on_delete=models.PROTECT, related_name='uploaded_attachments')
    chat = models.ForeignKey(ChatConversation, on_delete=models.CASCADE, related_name='attachments', null=True, blank=True)
    channel = models.ForeignKey(Channel, on_delete=models.CASCADE, related_name='attachments', null=True, blank=True)
    chat_message = models.OneToOneField(ChatMessage, on_delete=models.CASCADE, related_name='file_attachment', null=True, blank=True)
    file = models.FileField(upload_to=private_attachment_path)
    original_name = models.CharField(max_length=120)
    content_type = models.CharField(max_length=100)
    size = models.PositiveIntegerField()
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [
            models.CheckConstraint(
                condition=(
                    models.Q(chat__isnull=False, channel__isnull=True)
                    | models.Q(chat__isnull=True, channel__isnull=False)
                ),
                name='ck_private_file_single_source',
            ),
        ]
        indexes = [
            models.Index(fields=['organization', 'chat', 'created_at'], name='idx_file_org_chat_date'),
            models.Index(fields=['organization', 'channel', 'created_at'], name='idx_file_org_chan_date'),
        ]


class NotificationPreference(models.Model):
    """In-app notification visibility per employee and organization.

    This record is not an authorization grant. The active workspace membership
    must be verified every time it is read or changed.
    """
    id = models.UUIDField(primary_key=True, default=make_id, editable=False)
    organization = models.ForeignKey(Organization, on_delete=models.CASCADE, related_name='notification_preferences')
    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name='notification_preferences')
    direct_chats = models.BooleanField(default=True)
    group_chats = models.BooleanField(default=True)
    team_channels = models.BooleanField(default=True)
    task_notifications = models.BooleanField(default=True)
    meeting_notifications = models.BooleanField(default=True)
    sound_enabled = models.BooleanField(default=False)
    desktop_notifications = models.BooleanField(default=False)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(
                fields=['organization', 'user'], name='uq_notification_preference_user_org',
            ),
        ]


class AccountSession(models.Model):
    """A login session belonging to a user, never scoped to only one company.

    The Django session in django_session remains the source of authentication.
    This metadata record only enables listing and revocation by the user.
    """
    id = models.UUIDField(primary_key=True, default=make_id, editable=False)
    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name='account_sessions')
    session_key = models.CharField(max_length=40, unique=True)
    user_agent = models.CharField(max_length=255, blank=True)
    ip_address = models.GenericIPAddressField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    last_seen_at = models.DateTimeField(default=timezone.now)
    revoked_at = models.DateTimeField(null=True, blank=True)
    presence_organization = models.ForeignKey(Organization, null=True, blank=True, on_delete=models.SET_NULL, related_name='+')
    presence_seen_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ['-last_seen_at', '-created_at']



class PresenceConnection(models.Model):
    """A browser tab's recent workspace heartbeat for an authenticated session."""
    session = models.ForeignKey(AccountSession, on_delete=models.CASCADE, related_name='presence_connections')
    organization = models.ForeignKey(Organization, on_delete=models.CASCADE, related_name='+')
    tab_id = models.UUIDField()
    foreground = models.BooleanField(default=True)
    seen_at = models.DateTimeField(default=timezone.now, db_index=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=['session', 'tab_id'], name='unique_session_presence_tab'),
        ]


class Meeting(models.Model):
    id = models.UUIDField(primary_key=True, default=make_id, editable=False)
    organization = models.ForeignKey(Organization, on_delete=models.CASCADE, related_name='meetings')
    department = models.ForeignKey(Department, null=True, blank=True, on_delete=models.SET_NULL, related_name='scheduled_meetings')
    organizer = models.ForeignKey(User, on_delete=models.PROTECT, related_name='organized_meetings')
    channel = models.ForeignKey(Channel, null=True, blank=True, on_delete=models.SET_NULL, related_name='meetings')
    title = models.CharField(max_length=180)
    agenda = models.TextField(max_length=10000, blank=True)
    starts_at = models.DateTimeField()
    ends_at = models.DateTimeField()
    time_zone = models.CharField(max_length=64, default='UTC')
    meeting_url = models.URLField(max_length=1000, blank=True, default='')
    call_ended_at = models.DateTimeField(null=True, blank=True)
    is_chat_call = models.BooleanField(default=False)
    chat_conversation = models.ForeignKey(ChatConversation, null=True, blank=True, on_delete=models.SET_NULL, related_name='video_calls')
    chat_answered_at = models.DateTimeField(null=True, blank=True)
    notes = models.TextField(max_length=20000, blank=True)
    cancelled = models.BooleanField(default=False)
    revision = models.PositiveIntegerField(default=1)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['starts_at', 'id']
        indexes = [models.Index(fields=['organization', 'starts_at'], name='meeting_org_start')]
        constraints = [models.CheckConstraint(condition=models.Q(ends_at__gt=models.F('starts_at')), name='meeting_end_after_start')]


class MeetingAttendee(models.Model):
    class Response(models.TextChoices):
        PENDING = 'pending', 'Invited'
        ACCEPTED = 'accepted', 'Accepted'
        TENTATIVE = 'tentative', 'Tentative'
        DECLINED = 'declined', 'Declined'

    meeting = models.ForeignKey(Meeting, on_delete=models.CASCADE, related_name='attendees')
    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name='meeting_invitations')
    response = models.CharField(max_length=12, choices=Response.choices, default=Response.PENDING)
    notice_kind = models.CharField(max_length=12, default='invited')
    notice_read = models.BooleanField(default=False)
    invited_at = models.DateTimeField(default=timezone.now)
    chat_call_guest = models.BooleanField(default=False)
    reminder_read_start = models.DateTimeField(null=True, blank=True)
    joined_at = models.DateTimeField(null=True, blank=True)
    skip_reason = models.CharField(max_length=500, blank=True)

    class Meta:
        constraints = [models.UniqueConstraint(fields=['meeting', 'user'], name='uq_meeting_attendee')]


class MeetingActionItem(models.Model):
    id = models.UUIDField(primary_key=True, default=make_id, editable=False)
    meeting = models.ForeignKey(Meeting, on_delete=models.CASCADE, related_name='action_items')
    title = models.CharField(max_length=300)
    assignee = models.ForeignKey(User, null=True, blank=True, on_delete=models.SET_NULL, related_name='meeting_actions')
    due_date = models.DateField(null=True, blank=True)
    done = models.BooleanField(default=False)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['created_at', 'id']


class MeetingCallPeer(models.Model):
    """Short-lived signaling presence; no audio, video, SDP or ICE is stored."""
    id = models.UUIDField(primary_key=True, default=make_id, editable=False)
    meeting = models.ForeignKey(Meeting, on_delete=models.CASCADE, related_name='call_peers')
    user = models.ForeignKey(User, on_delete=models.CASCADE)
    channel_name = models.CharField(max_length=255, unique=True)
    session_key = models.CharField(max_length=40)
    admitted = models.BooleanField(default=False)
    updated_at = models.DateTimeField(default=timezone.now)
    audio = models.BooleanField(default=True)
    video = models.BooleanField(default=True)
    hand_raised = models.BooleanField(default=False)
    screen_sharing = models.BooleanField(default=False)

    class Meta:
        constraints = [models.UniqueConstraint(fields=['meeting', 'user'], name='uq_meeting_call_user')]




def workspace_file_path(instance, filename):
    """Use a random tenant-scoped storage key for workspace library files."""
    from pathlib import Path
    suffix = Path(instance.original_name).suffix.lower()
    return f'organizations/{instance.organization_id}/workspace-files/{uuid.uuid4().hex}{suffix}'


class WorkspaceFile(models.Model):
    """A private file shared within one workspace."""
    class ShareScope(models.TextChoices):
        WORKSPACE = 'workspace', 'Entire workspace'
        SELECTED = 'selected', 'Selected recipients'

    id = models.UUIDField(primary_key=True, default=make_id, editable=False)
    organization = models.ForeignKey(Organization, on_delete=models.CASCADE, related_name='workspace_files')
    department = models.ForeignKey(Department, null=True, blank=True, on_delete=models.PROTECT, related_name='shared_files')
    share_scope = models.CharField(max_length=12, choices=ShareScope.choices, default=ShareScope.WORKSPACE)
    read_by = models.ManyToManyField(User, blank=True, related_name='workspace_files_read')
    shared_members = models.ManyToManyField(OrganizationMember, blank=True, related_name='received_workspace_files')
    shared_departments = models.ManyToManyField(Department, blank=True, related_name='received_workspace_files')
    uploaded_by = models.ForeignKey(User, on_delete=models.PROTECT, related_name='workspace_files_uploaded')
    file = models.FileField(upload_to=workspace_file_path)
    original_name = models.CharField(max_length=120)
    content_type = models.CharField(max_length=100)
    size = models.PositiveIntegerField()
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['-created_at', '-id']
        indexes = [
            models.Index(fields=['organization', 'created_at'], name='idx_workspace_file_date'),
        ]


class EmployeeTask(models.Model):
    class Status(models.TextChoices):
        TODO = 'todo', 'To do'
        IN_PROGRESS = 'in_progress', 'In progress'
        DONE = 'done', 'Done'

    id = models.UUIDField(primary_key=True, default=make_id, editable=False)
    organization = models.ForeignKey(Organization, on_delete=models.CASCADE, related_name='employee_tasks')
    assignment_batch_id = models.UUIDField(default=uuid.uuid4, editable=False)
    assignment_type = models.CharField(max_length=12, choices=[('employee','Employee'),('team','Team'),('department','Department')], default='employee')
    assignment_target_name = models.CharField(max_length=140, blank=True, default='')
    title = models.CharField(max_length=200)
    description = models.TextField(max_length=4000, blank=True)
    assignee = models.ForeignKey(User, on_delete=models.PROTECT, related_name='assigned_tasks')
    assigned_by = models.ForeignKey(User, on_delete=models.PROTECT, related_name='created_tasks')
    status = models.CharField(max_length=16, choices=Status.choices, default=Status.TODO)
    priority = models.CharField(max_length=10, choices=[('low','Low'),('normal','Normal'),('high','High')], default='normal')
    due_date = models.DateField(null=True, blank=True)
    seen_at = models.DateTimeField(null=True, blank=True)
    assignment_dismissed_at = models.DateTimeField(null=True, blank=True)
    seen_notification_dismissed_at = models.DateTimeField(null=True, blank=True)
    completed_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['-created_at', '-id']
        indexes = [models.Index(fields=['organization', 'assignee', 'status'], name='idx_task_org_assignee_status')]




class TaskDiscussionEntry(models.Model):
    id = models.UUIDField(primary_key=True, default=make_id, editable=False)
    task = models.ForeignKey(EmployeeTask, on_delete=models.CASCADE, related_name='discussion_entries')
    author = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, related_name='task_discussion_entries')
    kind = models.CharField(max_length=12, choices=[('comment','Comment'),('update','Update')])
    body = models.TextField(max_length=4000)
    parent = models.ForeignKey('self', on_delete=models.CASCADE, null=True, blank=True, related_name='replies')
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['-created_at', '-id']
        indexes = [models.Index(fields=['task', 'created_at'], name='idx_task_discussion_date')]


class PendingPasswordChange(models.Model):
    """One-time email-confirmed password change; password_hash is never plaintext."""
    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name='pending_password_changes')
    token_hash = models.CharField(max_length=64, unique=True)
    password_hash = models.CharField(max_length=256)
    created_at = models.DateTimeField(auto_now_add=True)
    expires_at = models.DateTimeField()

    class Meta:
        indexes = [models.Index(fields=['user', 'expires_at'], name='idx_pending_pwd_user_exp')]


class CallPushSubscription(models.Model):
    id = models.UUIDField(primary_key=True, default=make_id, editable=False)
    endpoint_hash = models.CharField(max_length=64, unique=True)
    subscription = models.JSONField()
    created_at = models.DateTimeField(auto_now_add=True)
    organization = models.ForeignKey(Organization, on_delete=models.CASCADE)
    session = models.ForeignKey(AccountSession, on_delete=models.CASCADE)

