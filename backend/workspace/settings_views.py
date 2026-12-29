"""Authenticated account-security and tenant-scoped notification settings."""
from django.contrib.auth import update_session_auth_hash
from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError as PasswordValidationError
from django.views.decorators.csrf import csrf_protect
from django.views.decorators.http import require_http_methods
from django.utils.decorators import method_decorator
from django.views.decorators.cache import never_cache
from django.db import transaction
from django.shortcuts import get_object_or_404
from rest_framework.permissions import IsAuthenticated
from .platform_admin import PlatformAdminPermission, audit
from django.http import HttpResponse, JsonResponse
from rest_framework.exceptions import NotFound, PermissionDenied, ValidationError
from rest_framework.response import Response
from rest_framework.views import APIView

from .auth_views import bad, json_body
from .models import NotificationPreference, Organization, OrganizationMember, OrganizationTheme
from .permissions import get_active_membership
from .branding import organization_logo_url


PREFERENCE_FIELDS = (
    'direct_chats', 'group_chats', 'team_channels', 'task_notifications',
    'meeting_notifications', 'sound_enabled', 'desktop_notifications',
)
DEFAULTS = {field: True for field in PREFERENCE_FIELDS}


class NotificationPreferencesView(APIView):
    """Only the signed-in user may read or change their active company's settings."""

    def get(self, request):
        membership = get_active_membership(request)
        record = NotificationPreference.objects.filter(
            organization_id=membership.organization_id, user=request.user,
        ).first()
        values = {field: getattr(record, field) if record else True
                  for field in PREFERENCE_FIELDS}
        return Response(values)

    def patch(self, request):
        membership = get_active_membership(request)
        payload = request.data
        if not isinstance(payload, dict) or not payload or any(
            key not in PREFERENCE_FIELDS or type(value) is not bool
            for key, value in payload.items()
        ):
            raise ValidationError({
                'detail': 'Notification preferences must use supported boolean fields.',
            })
        with transaction.atomic():
            record, _ = NotificationPreference.objects.get_or_create(
                organization_id=membership.organization_id,
                user=request.user,
                defaults=DEFAULTS,
            )
            record = NotificationPreference.objects.select_for_update().get(pk=record.pk)
            for key, value in payload.items():
                setattr(record, key, value)
            record.save(update_fields=[*payload.keys(), 'updated_at'])
            values = {field: getattr(record, field) for field in PREFERENCE_FIELDS}
        return Response(values)


LOGO_TYPES = {'.png': ('PNG', 'image/png'), '.jpg': ('JPEG', 'image/jpeg'),
              '.jpeg': ('JPEG', 'image/jpeg'), '.webp': ('WEBP', 'image/webp')}
MAX_LOGO_BYTES = 2 * 1024 * 1024


def validate_organization_logo(upload):
    from pathlib import Path
    from PIL import Image, UnidentifiedImageError
    suffix = Path(upload.name).suffix.lower()
    if suffix not in LOGO_TYPES:
        raise ValidationError({'logo': 'Choose a PNG, JPEG, or WebP logo.'})
    if not 0 < upload.size <= MAX_LOGO_BYTES:
        raise ValidationError({'logo': 'Company logos must be between 1 byte and 2 MB.'})
    try:
        with Image.open(upload) as image:
            if image.format != LOGO_TYPES[suffix][0]:
                raise ValidationError({'logo': 'The image content does not match its filename.'})
            if image.width > 4096 or image.height > 4096:
                raise ValidationError({'logo': 'Use a logo no larger than 4096 × 4096 pixels.'})
            image.verify()
    except (UnidentifiedImageError, OSError, ValueError, Image.DecompressionBombError):
        raise ValidationError({'logo': 'This image could not be read. Choose a valid image.'})
    finally:
        upload.seek(0)


def read_organization_logo(organization):
    """Read only the validated, bounded company logo."""
    from pathlib import Path
    logo = organization.logo
    kind = LOGO_TYPES.get(Path(logo.name).suffix.lower()) if logo else None
    if not kind:
        raise NotFound('No company logo has been set.')
    try:
        with logo.open('rb') as stream:
            content = stream.read(MAX_LOGO_BYTES + 1)
    except (FileNotFoundError, OSError):
        raise NotFound('Company logo is unavailable.')
    if not content or len(content) > MAX_LOGO_BYTES:
        raise NotFound('Company logo is unavailable.')
    return content, kind[1]


def organization_brand_payload(organization, *, platform=False):
    return {
        'name': organization.name,
        'name_color': organization.name_color,
        'logo_url': organization_logo_url(organization, platform=platform),
    }


@method_decorator(never_cache, name='dispatch')
class OrganizationBrandingView(APIView):
    """Company admins manage branding; members may read the current branding."""
    permission_classes = [IsAuthenticated]
    platform = False

    def organization(self, request, company_id=None, *, write=False):
        membership = get_active_membership(request)
        if write and membership.role != OrganizationMember.Role.ADMIN:
            raise PermissionDenied('Only company admins can change company branding.')
        return membership.organization

    def get(self, request, company_id=None):
        organization = self.organization(request, company_id)
        payload = organization_brand_payload(organization, platform=self.platform)
        if request.query_params.get('include_logo') == '1':
            payload['logo_data'] = None
            if organization.logo:
                from base64 import b64encode
                content, content_type = read_organization_logo(organization)
                payload['logo_data'] = f'data:{content_type};base64,' + b64encode(content).decode('ascii')
        return Response(payload, headers={'Cache-Control': 'private, no-store'})

    def patch(self, request, company_id=None):
        organization = self.organization(request, company_id, write=True)
        payload = request.data
        if set(payload.keys()) - {'logo', 'remove_logo', 'name_color'} or not payload:
            raise ValidationError({'detail': 'Only the company logo and name color can be changed here.'})
        import re
        color = payload.get('name_color')
        if 'name_color' in payload and (not isinstance(color, str) or not re.fullmatch(r'#[0-9a-fA-F]{6}', color)):
            raise ValidationError({'name_color': 'Enter a valid six-digit hex color.'})
        remove = payload.get('remove_logo', False)
        if remove not in (True, False, 'true', 'false', '1', '0'):
            raise ValidationError({'remove_logo': 'Use true or false.'})
        remove = remove in (True, 'true', '1')
        upload = request.FILES.get('logo')
        if 'logo' in payload and upload is None:
            raise ValidationError({'logo': 'Choose an image file.'})
        if remove and upload:
            raise ValidationError({'logo': 'Choose a logo or remove the current logo, not both.'})
        if not upload and not remove and color is None:
            raise ValidationError({'detail': 'Choose a logo or a company name color.'})
        if upload:
            validate_organization_logo(upload)

        field = Organization._meta.get_field('logo')
        storage = field.storage
        new_name = storage.save(field.generate_filename(organization, upload.name), upload) if upload else ''
        try:
            with transaction.atomic():
                organization = get_object_or_404(Organization.objects.select_for_update(), pk=organization.pk, deleted_at__isnull=True)
                old_name = organization.logo.name
                fields, changes = [], {}
                if upload or remove:
                    organization.logo = new_name if upload else ''
                    from django.utils import timezone
                    organization.logo_updated_at = timezone.now()
                    fields.extend(['logo', 'logo_updated_at'])
                    changes['logo'] = 'updated' if upload else 'removed'
                    if old_name and old_name != new_name:
                        transaction.on_commit(lambda: storage.delete(old_name), robust=True)
                if color is not None:
                    changes['name_color'] = {'from': organization.name_color, 'to': color.lower()}
                    organization.name_color = color.lower()
                    fields.append('name_color')
                if fields:
                    organization.save(update_fields=fields)
                    if self.platform:
                        audit(organization, request.user, 'company_branding_updated', changes)
        except Exception:
            if new_name:
                storage.delete(new_name)
            raise
        return Response(organization_brand_payload(organization, platform=self.platform))


class PlatformOrganizationBrandingView(OrganizationBrandingView):
    permission_classes = [IsAuthenticated, PlatformAdminPermission]
    platform = True

    def organization(self, request, company_id=None, *, write=False):
        return get_object_or_404(Organization, pk=company_id, deleted_at__isnull=True)


@method_decorator(never_cache, name='dispatch')
class OrganizationBrandingLogoView(APIView):
    """Serve a company logo only to a current member of that company."""
    permission_classes = [IsAuthenticated]

    def organization(self, request, company_id=None):
        if company_id is None:
            return get_active_membership(request).organization
        membership = OrganizationMember.objects.select_related('organization').filter(
            organization_id=company_id, user=request.user,
            organization__deleted_at__isnull=True,
        ).first()
        if membership is None:
            raise PermissionDenied('You do not belong to this company.')
        from django.utils import timezone
        if membership.suspended_until and membership.suspended_until > timezone.now():
            raise PermissionDenied('Your access to this workspace is temporarily inactive.')
        return membership.organization

    def get(self, request, company_id=None):
        content, content_type = read_organization_logo(self.organization(request, company_id))
        response = HttpResponse(content, content_type=content_type)
        response['Cache-Control'] = 'private, no-store'
        response['X-Content-Type-Options'] = 'nosniff'
        response['Content-Security-Policy'] = "default-src 'none'; sandbox"
        return response


class PlatformOrganizationBrandingLogoView(OrganizationBrandingLogoView):
    permission_classes = [IsAuthenticated, PlatformAdminPermission]

    def organization(self, request, company_id=None):
        return get_object_or_404(Organization, pk=company_id, deleted_at__isnull=True)


@method_decorator(never_cache, name='dispatch')
class OrganizationThemeView(APIView):
    """Read company branding; only company admins may change it."""

    def get(self, request):
        membership = get_active_membership(request)
        theme = OrganizationTheme.objects.filter(organization_id=membership.organization_id).first()
        return Response({'primary_color': theme.primary_color if theme else '#f00018'})

    def patch(self, request):
        membership = get_active_membership(request)
        if membership.role != OrganizationMember.Role.ADMIN:
            from rest_framework.exceptions import PermissionDenied
            raise PermissionDenied('Only company admins can change workspace colors.')
        color = request.data.get('primary_color') if isinstance(request.data, dict) else None
        import re
        if not isinstance(color, str) or not re.fullmatch(r'#[0-9a-fA-F]{6}', color):
            raise ValidationError({'primary_color': 'Enter a valid six-digit hex color.'})
        theme, _ = OrganizationTheme.objects.update_or_create(
            organization_id=membership.organization_id,
            defaults={'primary_color': color.lower()},
        )
        return Response({'primary_color': theme.primary_color})


@require_http_methods(['POST'])
@csrf_protect
def change_password(request):
    """Keep the current browser signed in, invalidate other old-hash sessions."""
    if not request.user.is_authenticated:
        return bad('Authentication required', 401)

    data = json_body(request)
    current = data.get('current_password')
    new = data.get('new_password')
    if not isinstance(current, str) or not isinstance(new, str):
        return bad('Current password and new password are required')
    if not request.user.check_password(current):
        return bad('Current password is incorrect', 400)
    if current == new:
        return bad('Choose a new password different from your current password')
    try:
        validate_password(new, user=request.user)
    except PasswordValidationError as exc:
        return bad(' '.join(exc.messages))
    request.user.set_password(new)
    request.user.save(update_fields=['password'])
    update_session_auth_hash(request, request.user)
    from .device_sessions import after_password_change
    after_password_change(request)
    return JsonResponse({'detail': 'Password changed. Other sessions must sign in again.'})
