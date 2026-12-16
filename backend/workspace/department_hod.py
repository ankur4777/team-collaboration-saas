"""Delegated management is separate from ordinary workspace roles.

A HOD never becomes a company administrator. Every delegated request resolves
the current membership and department again; no client-supplied scope is trusted.
"""
from django.db import transaction
from django.db.models import Q
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.response import Response
from rest_framework.views import APIView

from .models import Department, EmployeeTask, Organization, OrganizationMember
from .permissions import get_active_membership
from .license_access import enabled_modules, workspace_license, access_allowed
from .directory import uuid_value
from .employee_tasks import TaskInput

MODULES = {'employees': 'chats', 'tasks': 'chats', 'reports': 'reports'}


def head_department(member):
    if member.role != OrganizationMember.Role.MEMBER or not member.department_id or not member.user.is_active:
        return None
    if member.suspended_until and member.suspended_until > timezone.now():
        return None
    return Department.objects.filter(pk=member.department_id, organization_id=member.organization_id, head_member=member).first()


def effective_modules(department):
    company = enabled_modules(workspace_license(department.organization_id))
    return sorted(key for key, parent in MODULES.items() if key in department.hod_modules and parent in company)


def hod_info(member):
    department = head_department(member)
    if not department:
        return None
    return {'department_id': str(department.pk), 'department_name': department.name, 'modules': effective_modules(department)}


def scope(request, module=None, *, lock=False):
    actor = get_active_membership(request)
    if lock:
        Organization.objects.select_for_update().get(pk=actor.organization_id)
        actor = get_active_membership(request)
    department = head_department(actor)
    if not department or not access_allowed(actor.organization_id):
        raise PermissionDenied('You do not have active HOD access.')
    modules = effective_modules(department)
    if module and module not in modules:
        raise PermissionDenied('This HOD feature has been disabled.', code='module_disabled')
    return actor, department, modules


def employees(department):
    return OrganizationMember.objects.filter(organization_id=department.organization_id, department=department,
        role=OrganizationMember.Role.MEMBER, user__is_active=True)


def employee_row(row):
    return {'id': str(row.pk), 'user_id': str(row.user_id), 'name': row.user.full_name,
            'email': row.user.email, 'job_title': row.job_title, 'position_rank': row.position_rank}


def task_rows(department):
    return EmployeeTask.objects.filter(organization_id=department.organization_id,
        assignee_id__in=employees(department).values('user_id'))


def task_row(row):
    return {'id':str(row.pk), 'title':row.title, 'description':row.description,
            'assignee_id':str(row.assignee_id), 'assignee_name':row.assignee.full_name,
            'priority':row.priority, 'status':row.status, 'due_date':row.due_date}


class DepartmentHeadAccessView(APIView):
    def get(self,request,department_id):
        actor=get_active_membership(request)
        if actor.role != OrganizationMember.Role.ADMIN:
            raise PermissionDenied('Only company admins can configure HOD access.')
        department=get_object_or_404(Department,pk=department_id,organization_id=actor.organization_id)
        return self.payload(department)

    @transaction.atomic
    def patch(self,request,department_id):
        actor=get_active_membership(request)
        if actor.role != OrganizationMember.Role.ADMIN:
            raise PermissionDenied('Only company admins can configure HOD access.')
        Organization.objects.select_for_update().get(pk=actor.organization_id)
        department=get_object_or_404(Department.objects.select_for_update(),pk=department_id,organization_id=actor.organization_id)
        if set(request.data) != {'member_id','modules'}:
            raise ValidationError('Provide a head employee and the allowed modules.')
        modules=request.data['modules']
        if not isinstance(modules,list) or any(not isinstance(m,str) or m not in MODULES for m in modules):
            raise ValidationError({'modules':'Choose supported HOD modules.'})
        member_id=request.data['member_id']
        member=None
        if member_id is not None:
            member=get_object_or_404(employees(department).select_for_update(),pk=uuid_value(member_id,'member_id'))
            if member.suspended_until and member.suspended_until>timezone.now():
                raise ValidationError({'member_id':'Choose an active employee.'})
            if Department.objects.filter(head_member=member).exclude(pk=department.pk).exists():
                raise ValidationError({'member_id':'This employee already heads another department.'})
        department.head_member=member
        department.hod_modules=sorted(set(modules)) if member else []
        if member:
            department.head_name=member.user.full_name
        else:
            department.head_name=''
        department.save(update_fields=['head_member','hod_modules','head_name'])
        return self.payload(department)

    @staticmethod
    def payload(department):
        head=department.head_member
        valid=bool(head and head_department(head))
        company=enabled_modules(workspace_license(department.organization_id))
        return Response({'department_id':str(department.pk), 'member_id':str(head.pk) if valid else None,
            'modules':department.hod_modules if valid else [], 'effective_modules':effective_modules(department) if valid else [],
            'available_modules':sorted(key for key,parent in MODULES.items() if parent in company),
            'employees':[employee_row(row) for row in employees(department).select_related('user').order_by('user__full_name')]},
            headers={'Cache-Control':'private, no-store'})


class HodOverviewView(APIView):
    def get(self,request):
        actor,department,modules=scope(request)
        return Response({'department_id':str(department.pk),'department_name':department.name,'modules':modules},
            headers={'Cache-Control':'private, no-store'})


class HodEmployeesView(APIView):
    def get(self,request):
        actor,department,_=scope(request,'employees')
        return Response({'results':[employee_row(row) for row in employees(department).select_related('user').order_by('user__full_name')]},
            headers={'Cache-Control':'private, no-store'})


class HodEmployeeDetailView(APIView):
    @transaction.atomic
    def patch(self,request,member_id):
        actor,department,_=scope(request,'employees',lock=True)
        # No roles, account passwords, department transfers or company admins.
        if not request.data or set(request.data)-{'job_title','position_rank'}:
            raise ValidationError('Only designation and position order can be changed here.')
        changes={}
        if 'job_title' in request.data:
            value=request.data['job_title']
            if not isinstance(value,str) or len(value.strip())>100:
                raise ValidationError({'job_title':'Use a title up to 100 characters.'})
            changes['job_title']=value.strip()
        if 'position_rank' in request.data:
            rank=request.data['position_rank']
            if type(rank) is not int or not 1<=rank<=10000:
                raise ValidationError({'position_rank':'Choose an order from 1 to 10000.'})
            changes['position_rank']=rank
        row=get_object_or_404(employees(department).select_for_update(),pk=member_id)
        if row.pk==actor.pk:
            raise PermissionDenied('You cannot modify your own designation.')
        for field,value in changes.items():
            setattr(row,field,value)
        row.save(update_fields=list(changes))
        return Response(employee_row(row))


class HodTasksView(APIView):
    def get(self,request):
        actor,department,_=scope(request,'tasks')
        rows=task_rows(department).select_related('assignee')[:200]
        candidates=employees(department).filter(Q(suspended_until__isnull=True)|Q(suspended_until__lte=timezone.now())).select_related('user')
        return Response({'results':[task_row(row) for row in rows], 'employees':[employee_row(row) for row in candidates]},
            headers={'Cache-Control':'private, no-store'})

    @transaction.atomic
    def post(self,request):
        actor,department,_=scope(request,'tasks',lock=True)
        data=task_data(request,department)
        if 'assignee_id' not in data:
            raise ValidationError({'assignee_id':'Choose a department employee.'})
        row=EmployeeTask.objects.create(organization_id=department.organization_id,assigned_by=request.user,
            assignment_type='employee', **data)
        return Response(task_row(row),status=201)


def task_data(request,department,partial=False):
    allowed={'title','description','assignee_id','status','priority','due_date'}
    if not request.data or set(request.data)-allowed:
        raise ValidationError('Unsupported task change.')
    form=TaskInput(data=request.data,partial=partial)
    form.is_valid(raise_exception=True)
    data={key:value for key,value in form.validated_data.items() if key in allowed}
    if 'assignee_id' in data and not employees(department).filter(user_id=data['assignee_id']).filter(
        Q(suspended_until__isnull=True)|Q(suspended_until__lte=timezone.now())).exists():
        raise ValidationError({'assignee_id':'Choose an active employee in your department.'})
    return data


class HodTaskDetailView(APIView):
    @transaction.atomic
    def patch(self,request,task_id):
        actor,department,_=scope(request,'tasks',lock=True)
        row=get_object_or_404(task_rows(department).select_for_update(),pk=task_id)
        data=task_data(request,department,partial=True)
        if row.assignment_type!='employee' and set(data)!={'status'}:
            raise PermissionDenied('Only status changes are allowed for shared assignments.')
        for key,value in data.items():
            setattr(row,key,value)
        row.save()
        return Response(task_row(row))

    @transaction.atomic
    def delete(self,request,task_id):
        actor,department,_=scope(request,'tasks',lock=True)
        row=get_object_or_404(task_rows(department).select_for_update(),pk=task_id)
        if row.assignment_type!='employee':
            raise PermissionDenied('Shared assignments must be removed by the company admin.')
        row.delete()
        return Response(status=204)


class HodReportsView(APIView):
    def get(self,request):
        actor,department,_=scope(request,'reports')
        rows=task_rows(department)
        return Response({'employees':employees(department).count(),'tasks':rows.count(),
            'completed':rows.filter(status='done').count(),'in_progress':rows.filter(status='in_progress').count(),
            'to_do':rows.filter(status='todo').count()},headers={'Cache-Control':'private, no-store'})
