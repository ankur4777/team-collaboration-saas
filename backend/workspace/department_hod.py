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

from .models import Department, EmployeeTask, Meeting, MeetingAttendee, Organization, OrganizationMember, WorkspaceFile
from .permissions import get_active_membership
from .license_access import enabled_modules, workspace_license, access_allowed
from .directory import uuid_value
from .employee_tasks import TaskInput, task_update, task_snapshot, task_change_summary, notify_task_change
from .meetings import MeetingInput, broadcast, department_meeting_invitees
from .activity_chat import task_activity, meeting_activity

MODULES = {'employees': 'chats', 'tasks': 'chats', 'reports': 'reports', 'meetings': 'meetings', 'calendar': 'calendar', 'files': 'files', 'invitations': 'chats', 'chats': 'chats'}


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


def record_hod_action(actor, department, action, target_id=None, **details):
    from .models import PlatformAuditEntry
    PlatformAuditEntry.objects.create(organization_id=department.organization_id, actor_id=actor.user_id,
        action='hod.'+action, changes={'department_id':str(department.pk),'target_id':str(target_id) if target_id else None,**details})


def employees(department):
    return OrganizationMember.objects.filter(organization_id=department.organization_id, department=department,
        role=OrganizationMember.Role.MEMBER, user__is_active=True)


def employee_row(row):
    from .serializers import UserSerializer
    return {'person': UserSerializer(row.user, context={'organization_id': row.organization_id}).data, 'id': str(row.pk), 'user_id': str(row.user_id), 'name': row.user.full_name,
            'email': row.user.email, 'job_title': row.job_title, 'position_rank': row.position_rank, 'suspended_until': row.suspended_until, 'suspension_reason': row.suspension_reason, 'module_overrides': row.department_module_overrides}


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
        record_hod_action(actor,department,'access.updated',department.head_member_id,modules=department.hod_modules)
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
        stats = {}
        if 'employees' in modules:
            stats['employees'] = employees(department).count()
        if 'tasks' in modules:
            tasks = task_rows(department)
            stats['open_tasks'] = tasks.exclude(status='done').count()
            stats['completed_tasks'] = tasks.filter(status='done').count()
        if 'meetings' in modules or 'calendar' in modules:
            stats['upcoming_meetings'] = department_meetings(department).filter(cancelled=False, starts_at__gte=timezone.now()).count()
        return Response({'department_id':str(department.pk),'department_name':department.name,'modules':modules,'stats':stats},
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
        if not request.data or set(request.data)-{'job_title','position_rank','suspended_until','suspension_reason'}:
            raise ValidationError('Only designation, position order and temporary suspension can be changed here.')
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
        if 'suspended_until' in request.data or 'suspension_reason' in request.data:
            from .member_views import MemberAdminUpdateInput
            if 'suspended_until' not in request.data:
                raise ValidationError({'suspended_until':'Choose a suspension end time or reactivate.'})
            form=MemberAdminUpdateInput(data={k:v for k,v in request.data.items() if k in {'suspended_until','suspension_reason'}},partial=True)
            form.is_valid(raise_exception=True)
            changes.update(form.validated_data)
        row=get_object_or_404(employees(department).select_for_update(),pk=member_id)
        if row.pk==actor.pk:
            raise PermissionDenied('You cannot modify your own designation.')
        for field,value in changes.items():
            setattr(row,field,value)
        row.save(update_fields=list(changes))
        record_hod_action(actor,department,'employee.updated',row.pk,fields=sorted(changes))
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
        if data.get('status') == EmployeeTask.Status.DONE:
            data['completed_at'] = timezone.now()
        row=EmployeeTask.objects.create(organization_id=department.organization_id,assigned_by=request.user,
            assignment_type='employee', **data)
        task_update(row,actor.user_id,'Task assigned')
        task_activity(row, actor.user_id)
        notify_task_change(actor.organization_id,[actor.user_id,row.assignee_id])
        record_hod_action(actor,department,'task.created',row.pk)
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
        before=task_snapshot(row)
        data=task_data(request,department,partial=True)
        if row.assignment_type!='employee' and set(data)!={'status'}:
            raise PermissionDenied('Only status changes are allowed for shared assignments.')
        if 'status' in data and data['status'] != row.status:
            row.completed_at = timezone.now() if data['status'] == EmployeeTask.Status.DONE else None
        for key,value in data.items():
            setattr(row,key,value)
        row.save()
        summary=task_change_summary(before,row)
        if summary:
            task_update(row,actor.user_id,summary)
        task_activity(row, actor.user_id, 'Task updated')
        notify_task_change(actor.organization_id,[actor.user_id,row.assigned_by_id,row.assignee_id,before['assignee_id']])
        record_hod_action(actor,department,'task.updated',row.pk)
        return Response(task_row(row))

    @transaction.atomic
    def delete(self,request,task_id):
        actor,department,_=scope(request,'tasks',lock=True)
        row=get_object_or_404(task_rows(department).select_for_update(),pk=task_id)
        if row.assignment_type!='employee':
            raise PermissionDenied('Shared assignments must be removed by the company admin.')
        task_activity(row, actor.user_id, 'Task removed')
        record_hod_action(actor,department,'task.deleted',row.pk)
        row.delete()
        return Response(status=204)


class HodReportsView(APIView):
    def get(self,request):
        actor,department,_=scope(request,'reports')
        rows=task_rows(department)
        return Response({'employees':employees(department).count(),'tasks':rows.count(),
            'completed':rows.filter(status='done').count(),'in_progress':rows.filter(status='in_progress').count(),
            'to_do':rows.filter(status='todo').count()},headers={'Cache-Control':'private, no-store'})


def department_meetings(department):
    # Explicitly tagged scheduled records only; legacy meetings have no reliable department owner.
    return Meeting.objects.filter(organization_id=department.organization_id, department=department,
        is_chat_call=False, channel__isnull=True)


def meeting_row(row):
    return {'id':str(row.pk), 'title':row.title, 'agenda':row.agenda,
            'starts_at':row.starts_at.isoformat(), 'ends_at':row.ends_at.isoformat(),
            'time_zone':row.time_zone,'cancelled':row.cancelled,'revision':row.revision,
            'organizer_id':str(row.organizer_id),
            'attendee_ids':[str(uid) for uid in row.attendees.values_list('user_id',flat=True)]}


def meeting_data(request,department,row=None):
    if set(request.data)-{'title','agenda','starts_at','ends_at','time_zone','attendee_ids','revision'}:
        raise ValidationError('Unsupported meeting field.')
    form=MeetingInput(data=request.data,context={'request':request,'meeting':row})
    form.is_valid(raise_exception=True)
    data=form.validated_data
    ids=set(data.pop('_ids'))
    if row:
        ids.add(row.organizer_id)
    allowed=set(department_meeting_invitees(department).values_list('user_id',flat=True))
    if not ids.issubset(allowed):
        raise ValidationError({'attendee_ids':'Invite active employees from your department or workspace admins only.'})
    return {k:v for k,v in data.items() if k in {'title','agenda','starts_at','ends_at','time_zone'}},ids


def update_attendees(row,ids,actor):
    row.attendees.exclude(user_id__in=ids).delete()
    row.action_items.exclude(assignee_id__in=ids).update(assignee=None)
    for uid in ids:
        attendee,created=MeetingAttendee.objects.get_or_create(meeting=row,user_id=uid)
        attendee.invited_at=timezone.now()
        attendee.notice_kind='invited' if created else 'updated'
        attendee.notice_read=uid==actor.user_id
        attendee.response='accepted' if uid==row.organizer_id else 'pending'
        attendee.save()
    broadcast(row)


class HodMeetingsView(APIView):
    def get(self,request):
        actor,department,_=scope(request,'meetings')
        invitees=department_meeting_invitees(department)
        admins=[employee_row(row) for row in invitees.filter(role=OrganizationMember.Role.ADMIN).select_related('user').order_by('user__full_name','pk')]
        if request.query_params.get('invitees_only') == '1':
            return Response({'admins':admins},headers={'Cache-Control':'private, no-store'})
        rows=department_meetings(department).order_by('-starts_at')[:200]
        return Response({'results':[meeting_row(row) for row in rows],
            'employees':[employee_row(row) for row in invitees.filter(role=OrganizationMember.Role.MEMBER).select_related('user')],
            'admins':admins},headers={'Cache-Control':'private, no-store'})

    @transaction.atomic
    def post(self,request):
        actor,department,_=scope(request,'meetings',lock=True)
        data,ids=meeting_data(request,department)
        row=Meeting.objects.create(organization_id=department.organization_id,department=department,organizer=request.user,**data)
        update_attendees(row,ids,actor)
        meeting_activity(row, actor.user_id, recipients=ids)
        record_hod_action(actor,department,'meeting.created',row.pk)
        return Response(meeting_row(row),status=201)


class HodCalendarView(APIView):
    def get(self,request):
        actor,department,_=scope(request,'calendar')
        rows=department_meetings(department).order_by('-starts_at')[:200]
        return Response({'results':[meeting_row(row) for row in rows]},headers={'Cache-Control':'private, no-store'})


class HodMeetingDetailView(APIView):
    @transaction.atomic
    def patch(self,request,meeting_id):
        actor,department,_=scope(request,'meetings',lock=True)
        row=get_object_or_404(department_meetings(department).select_for_update(),pk=meeting_id)
        if request.data.get('revision')!=row.revision:
            return Response({'detail':'Meeting changed. Refresh before editing.'},status=409)
        if row.cancelled or row.call_ended_at or row.ends_at<=timezone.now():
            raise ValidationError('Ended or cancelled meetings cannot be edited.')
        if set(request.data)=={'cancelled','revision'} and request.data['cancelled'] is True:
            row.cancelled=True
            row.revision+=1
            row.save(update_fields=['cancelled','revision','updated_at'])
            row.attendees.exclude(user=request.user).update(notice_kind='cancelled',notice_read=False)
            broadcast(row)
        else:
            data,ids=meeting_data(request,department,row)
            for key,value in data.items():
                setattr(row,key,value)
            row.revision+=1
            row.save()
            update_attendees(row,ids,actor)
        meeting_activity(row, actor.user_id, 'Meeting cancelled' if row.cancelled else 'Meeting updated')
        record_hod_action(actor,department,'meeting.cancelled' if row.cancelled else 'meeting.updated',row.pk)
        return Response(meeting_row(row))

    @transaction.atomic
    def delete(self,request,meeting_id):
        actor,department,_=scope(request,'meetings',lock=True)
        row=get_object_or_404(department_meetings(department).select_for_update(),pk=meeting_id)
        if not (row.cancelled or row.call_ended_at or row.ends_at<=timezone.now()):
            raise ValidationError('Cancel an upcoming meeting before deleting it.')
        broadcast(row)
        record_hod_action(actor,department,'meeting.deleted',row.pk)
        row.delete()
        return Response(status=204)


class HodFilesView(APIView):
    def get(self,request):
        actor,department,_=scope(request,'files')
        from .shared_files import file_row
        rows=WorkspaceFile.objects.filter(organization_id=department.organization_id,department=department).select_related('uploaded_by')[:100]
        return Response({'results':[dict(file_row(row,actor),can_delete=True) for row in rows]},headers={'Cache-Control':'private, no-store'})

    @transaction.atomic
    def post(self,request):
        actor,department,_=scope(request,'files',lock=True)
        from .private_attachments import validate_upload
        from .shared_files import file_row, notify_file_recipients, notify_file_chat
        upload=request.FILES.get('file')
        name,content_type=validate_upload(upload, allow_any=True)
        row=WorkspaceFile.objects.create(organization_id=department.organization_id,department=department,
            uploaded_by=request.user,file=upload,original_name=name,content_type=content_type,size=upload.size)
        notify_file_recipients(row)
        notify_file_chat(row, actor.user_id)
        record_hod_action(actor,department,'file.uploaded',row.pk)
        return Response(dict(file_row(row,actor),can_delete=True),status=201)


class HodFileDetailView(APIView):
    @transaction.atomic
    def delete(self,request,file_id):
        actor,department,_=scope(request,'files',lock=True)
        row=get_object_or_404(WorkspaceFile.objects.select_for_update(),organization_id=department.organization_id,department=department,pk=file_id)
        storage,name=row.file.storage,row.file.name
        record_hod_action(actor,department,'file.deleted',row.pk)
        row.delete()
        if name:
            transaction.on_commit(lambda:storage.delete(name),robust=True)
        return Response(status=204)


class HodFileDownloadView(APIView):
    def get(self,request,file_id):
        actor,department,_=scope(request,'files')
        from django.http import FileResponse
        from rest_framework.exceptions import NotFound
        row=get_object_or_404(WorkspaceFile,organization_id=department.organization_id,department=department,pk=file_id)
        try:
            stream=row.file.open('rb')
        except (FileNotFoundError,OSError):
            raise NotFound('File is no longer stored')
        response=FileResponse(stream,as_attachment=True,filename=row.original_name,content_type='application/octet-stream')
        response['Cache-Control']='private, no-store'
        response['X-Content-Type-Options']='nosniff'
        return response


def department_groups(department):
    from .models import ChatConversation
    return ChatConversation.objects.filter(organization_id=department.organization_id,department=department,kind='group')


def group_row(row,department):
    return {'id':str(row.pk),'title':row.title,'member_ids':[str(uid) for uid in row.participants.filter(
        user_id__in=employees(department).values('user_id')).values_list('user_id',flat=True)]}


def group_input(request,department,actor):
    title=request.data.get('title')
    values=request.data.get('member_ids')
    if set(request.data)!={'title','member_ids'} or not isinstance(title,str) or not 2<=len(title.strip())<=100 or not isinstance(values,list):
        raise ValidationError('Enter a group name and department employees.')
    ids={uuid_value(value,'member_ids') for value in values}|{actor.user_id}
    allowed=set(employees(department).filter(Q(suspended_until__isnull=True)|Q(suspended_until__lte=timezone.now())).values_list('user_id',flat=True))
    if not ids.issubset(allowed) or len(ids)<2:
        raise ValidationError('Select at least one other active employee in your department.')
    return title.strip(),ids


def sync_group(row,ids,actor):
    from .models import ChatParticipant
    from .chat_views import publish_chat_participants
    from .notification_events import publish_notification_refresh
    old=set(row.participants.values_list('user_id',flat=True))
    row.participants.exclude(user_id__in=ids).delete()
    ChatParticipant.objects.bulk_create([ChatParticipant(conversation=row,user_id=uid) for uid in ids-old])
    transaction.on_commit(lambda:publish_chat_participants(row.pk))
    transaction.on_commit(lambda:publish_notification_refresh(row.organization_id,ids|old))


class HodGroupsView(APIView):
    def get(self,request):
        actor,department,_=scope(request,'chats')
        rows=department_groups(department)
        return Response({'results':[group_row(row,department) for row in rows[:200]],
            'employees':[employee_row(row) for row in employees(department).filter(Q(suspended_until__isnull=True)|Q(suspended_until__lte=timezone.now())).select_related('user')]},
            headers={'Cache-Control':'private, no-store'})

    @transaction.atomic
    def post(self,request):
        actor,department,_=scope(request,'chats',lock=True)
        from .models import ChatConversation
        title,ids=group_input(request,department,actor)
        row=ChatConversation.objects.create(organization_id=department.organization_id,department=department,kind='group',title=title,created_by=request.user)
        sync_group(row,ids,actor)
        record_hod_action(actor,department,'group.created',row.pk)
        return Response(group_row(row,department),status=201)


class HodGroupDetailView(APIView):
    @transaction.atomic
    def patch(self,request,group_id):
        actor,department,_=scope(request,'chats',lock=True)
        row=get_object_or_404(department_groups(department).select_for_update(),pk=group_id)
        title,ids=group_input(request,department,actor)
        row.title=title
        row.created_by=request.user
        row.save(update_fields=['title','created_by','updated_at'])
        sync_group(row,ids,actor)
        record_hod_action(actor,department,'group.updated',row.pk)
        return Response(group_row(row,department))

    @transaction.atomic
    def delete(self,request,group_id):
        actor,department,_=scope(request,'chats',lock=True)
        row=get_object_or_404(department_groups(department).select_for_update(),pk=group_id)
        from .chat_views import delete_group_with_history
        record_hod_action(actor,department,'group.deleted',row.pk)
        return delete_group_with_history(request,row,actor)


# A department head can toggle operational features for employees in their
# department. These switches never grant company or administrator privileges.
EMPLOYEE_MODULES = {'tasks', 'chats', 'meetings', 'calendar', 'files', 'reports'}


class HodEmployeeModulesView(APIView):
    @transaction.atomic
    def patch(self, request, member_id):
        actor, department, modules = scope(request, 'employees', lock=True)
        target = get_object_or_404(employees(department).select_for_update().exclude(pk=actor.pk), pk=member_id)
        values = request.data.get('modules')
        allowed = set(modules) & EMPLOYEE_MODULES
        if set(request.data) != {'modules'} or not isinstance(values, dict):
            raise ValidationError('Provide module switches.')
        if any(key not in allowed or type(value) is not bool for key, value in values.items()):
            raise ValidationError({'modules': 'Choose only modules delegated to your department.'})
        overrides = dict(target.department_module_overrides or {})
        overrides.update(values)
        target.department_module_overrides = overrides
        target.save(update_fields=['department_module_overrides'])
        record_hod_action(actor, department, 'employee.modules', target.pk, modules=values)
        return Response(employee_row(target), headers={'Cache-Control': 'private, no-store'})
