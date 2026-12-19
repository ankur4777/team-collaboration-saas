"""Workspace-scoped display labels for employee positions."""
from .models import OrganizationMember


def display_designation(member):
    if member is None:
        return ''
    title = str(member.job_title or '').strip()
    if '@' in title:
        title = ''
    return title or ('Admin' if member.role == OrganizationMember.Role.ADMIN else '')


def member_designation(organization_id, user_id):
    member = OrganizationMember.objects.filter(
        organization_id=organization_id, user_id=user_id,
    ).only('job_title', 'role').first()
    return display_designation(member)


def hod_department_name(member):
    """Display the verified, current HOD appointment without changing job_title."""
    if member is None:
        return ''
    from .department_hod import head_department
    department = head_department(member)
    return department.name if department else ''
