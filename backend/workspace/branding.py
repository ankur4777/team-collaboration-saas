"""Canonical, tenant-scoped company logo URLs shared by session and branding APIs."""
from urllib.parse import urlencode


def organization_logo_url(organization, *, platform=False):
    if not organization.logo:
        return None
    path = (f'/api/platform/companies/{organization.pk}/branding/logo/' if platform
            else f'/api/organization/{organization.pk}/branding/logo/')
    # Older logo records can have no timestamp; the stored file is still valid.
    version = (int(organization.logo_updated_at.timestamp() * 1000000)
               if organization.logo_updated_at else organization.logo.name)
    return path + '?' + urlencode({'v': version})
