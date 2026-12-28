"""Authenticated account-security and tenant-scoped notification settings."""
from django.contrib.auth import update_session_auth_hash
from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError as PasswordValidationError
from django.views.decorators.csrf import csrf_protect
from django.views.decorators.http import require_http_methods
from django.utils.decorators import method_decorator
from django.views.decorators.cache import never_cache
from django.db import transaction
from django.http import FileResponse, JsonResponse
from rest_framework.exceptions import NotFound, PermissionDenied, ValidationError
from rest_framework.response import Response
from rest_framework.views import APIView

from .auth_views import bad, json_body
from .models import NotificationPreference, Organization, OrganizationMember, OrganizationTheme
from .permissions import get_active_membership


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


@method_decorator(never_cache, name='dispatch')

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


def organization_brand_payload(organization):
    return {
        'name': organization.name,
        'logo_url': (
            f'/api/organization/branding/logo/?v={int(organization.logo_updated_at.timestamp())}'
            if organization.logo and organization.logo_updated_at else None
        ),
    }


@method_decorator(never_cache, name='dispatch')
class OrganizationBrandingView(APIView):
    """Company admins manage the active company's sidebar logo."""

    def patch(self, request):
        membership = get_active_membership(request)
        if membership.role != OrganizationMember.Role.ADMIN:
            raise PermissionDenied('Only company admins can change the company logo.')
        payload = request.data
        if set(payload.keys()) - {'logo', 'remove_logo'} or not payload:
            raise ValidationError({'detail': 'Only the company logo can be changed here.'})
        remove = payload.get('remove_logo', False)
        if remove not in (True, False, 'true', 'false', '1', '0'):
            raise ValidationError({'remove_logo': 'Use true or false.'})
        remove = remove in (True, 'true', '1')
        upload = request.FILES.get('logo')
        if 'logo' in payload and upload is None:
            raise ValidationError({'logo': 'Choose an image file.'})
        if remove and upload:
            raise ValidationError({'logo': 'Choose a logo or remove the current logo, not both.'})
        if not upload and not remove:
            raise ValidationError({'logo': 'Choose a logo image to upload.'})
        if upload:
            validate_organization_logo(upload)

        organization = membership.organization
        field = Organization._meta.get_field('logo')
        storage = field.storage
        new_name = storage.save(field.generate_filename(organization, upload.name), upload) if upload else ''
        try:
            with transaction.atomic():
                organization = Organization.objects.select_for_update().get(pk=organization.pk)
                old_name = organization.logo.name
                organization.logo = new_name if upload else ''
                from django.utils import timezone
                organization.logo_updated_at = timezone.now()
                organization.save(update_fields=['logo', 'logo_updated_at'])
                if old_name and (upload or remove):
                    transaction.on_commit(lambda: storage.delete(old_name), robust=True)
        except Exception:
            if new_name:
                storage.delete(new_name)
            raise
        return Response(organization_brand_payload(organization))


@method_decorator(never_cache, name='dispatch')
class OrganizationBrandingLogoView(APIView):
    """Serve a company logo only to a current member of that company."""

    def get(self, request):
        membership = get_active_membership(request)
        logo = membership.organization.logo
        from pathlib import Path
        kind = LOGO_TYPES.get(Path(logo.name).suffix.lower()) if logo else None
        if not kind:
            raise NotFound('No company logo has been set.')
        try:
            stream = logo.open('rb')
        except (FileNotFoundError, OSError):
            raise NotFound('Company logo is unavailable.')
        response = FileResponse(stream, content_type=kind[1])
        response['Cache-Control'] = 'private, no-store'
        response['X-Content-Type-Options'] = 'nosniff'
        response['Content-Security-Policy'] = "default-src 'none'; sandbox"
        return response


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
