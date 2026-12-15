"""Provider directory; membership role changes do not alter global user privileges."""
import hashlib
import logging
from urllib.parse import quote
from django.conf import settings
from django.core.mail import send_mail
from django.db import transaction
from django.db.models import Q, Count
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import serializers
from rest_framework.exceptions import ValidationError
from rest_framework.response import Response
from .models import Organization, OrganizationMember, Invitation, TeamMember, ChatConversation, ChatParticipant, User
from .platform_admin import PlatformView, audit
from .seat_limits import seat_available, SEAT_LIMIT_MESSAGE
from .chat_views import publish_chat_participants
from .notification_events import publish_notification_refresh
from .license_access import access_allowed

logger = logging.getLogger(__name__)


def member_data(row):
    return {'id':str(row.pk),'user_id':str(row.user_id),'company_id':str(row.organization_id),
            'company':row.organization.name,'full_name':row.user.full_name,'email':row.user.email,
            'role':row.role,'contact_phone':row.contact_phone,'editable':not row.user.is_staff and not row.user.is_superuser,'active':row.user.is_active,'email_verified':bool(row.user.email_verified_at),
            'joined_at':row.joined_at.isoformat(),'last_seen_at':row.last_seen_at.isoformat() if row.last_seen_at else None}


class UserDirectoryView(PlatformView):
    def get(self,request):
        q=request.query_params.get('q','').strip()
        role=request.query_params.get('role','')
        company=request.query_params.get('company','')
        account=request.query_params.get('account','')
        verified=request.query_params.get('verified','')
        if account not in ('','active','inactive') or verified not in ('','yes','no'):
            raise ValidationError({'detail':'Invalid account filters'})
        if company:
            company=serializers.UUIDField().run_validation(company)
            get_object_or_404(Organization,pk=company)
        try:
            page=int(request.query_params.get('page','1'))
            size=int(request.query_params.get('page_size','10'))
        except ValueError:
            raise ValidationError({'page':'Invalid pagination'})
        if len(q)>150 or role not in ('','admin','member') or not 1<=page<=100000 or size not in (10,25,50,100):
            raise ValidationError({'detail':'Invalid directory filters'})
        rows=OrganizationMember.objects.select_related('organization','user')
        if company:
            rows=rows.filter(organization_id=company)
        stats=rows.aggregate(memberships=Count('pk'), admins=Count('pk',filter=Q(role='admin')), members=Count('pk',filter=Q(role='member')), active=Count('pk',filter=Q(user__is_active=True)), unverified=Count('pk',filter=Q(user__email_verified_at__isnull=True)))
        if q:
            rows=rows.filter(Q(organization__name__icontains=q)|Q(user__full_name__icontains=q)|Q(user__email__icontains=q)|Q(contact_phone__icontains=q))
        if account:
            rows=rows.filter(user__is_active=account=='active')
        if verified:
            rows=rows.filter(user__email_verified_at__isnull=verified=='no')
        if role:
            rows=rows.filter(role=role)
        offset=(page-1)*size
        return Response({'items':[member_data(r) for r in rows.order_by('organization__name','user__full_name','pk')[offset:offset+size]],
                         'total':rows.count(),'page':page,'page_size':size,'stats':stats})


class MembershipUpdateInput(serializers.Serializer):
    role=serializers.ChoiceField(choices=('member','admin'),required=False)
    contact_phone=serializers.RegexField(r'^\+[1-9][0-9]{3,14}$',required=False,allow_blank=True,max_length=16)
    email=serializers.EmailField(required=False,max_length=254)

    def validate_email(self,value):
        return value.strip().lower()


class UserMembershipView(PlatformView):
    @transaction.atomic
    def patch(self,request,member_id):
        form=MembershipUpdateInput(data=request.data,partial=True)
        form.is_valid(raise_exception=True)
        if not form.validated_data:
            raise ValidationError({'detail':'No membership changes supplied'})
        initial=get_object_or_404(OrganizationMember,pk=member_id)
        org=get_object_or_404(Organization.objects.select_for_update(),pk=initial.organization_id)
        row=get_object_or_404(OrganizationMember.objects.select_for_update().select_related('organization','user'),pk=member_id,organization=org)
        if row.user.is_superuser or row.user.is_staff:
            raise ValidationError({'role':'Protected platform account'})
        if row.role=='admin' and form.validated_data.get('role')=='member' and not org.members.filter(role='admin',user__is_active=True).exclude(pk=row.pk).exists():
            raise ValidationError({'role':'The company must retain at least one active administrator'})
        changes={}
        new_email=form.validated_data.pop('email',None)
        for key,value in form.validated_data.items():
            old=getattr(row,key)
            if old!=value:
                setattr(row,key,value)
                changes[key]={'from':old,'to':value}
        if changes:
            row.save(update_fields=list(changes))
        if new_email is not None:
            user=User.objects.select_for_update().get(pk=row.user_id)
            if User.objects.filter(email__iexact=new_email).exclude(pk=user.pk).exists():
                raise ValidationError({'email':'This email address is already in use.'})
            if user.email!=new_email:
                old_email=user.email
                was_verified=bool(user.email_verified_at)
                user.email=new_email
                user.email_verified_at=None
                user.session_generation+=1
                user.save(update_fields=['email','email_verified_at','session_generation'])
                row.user=user
                changes['email']={'from':old_email,'to':new_email}
                changes['email_verification']={'from':'verified' if was_verified else 'unverified','to':'unverified'}
                changes['sessions']='Existing sessions were invalidated.'
        if changes:
            audit(org,request.user,'membership_updated',{'member_id':str(row.pk),**changes})
        return Response(member_data(row))



    @transaction.atomic
    def delete(self, request, member_id):
        initial = get_object_or_404(OrganizationMember, pk=member_id)
        organization = get_object_or_404(
            Organization.objects.select_for_update(), pk=initial.organization_id,
        )
        row = get_object_or_404(
            OrganizationMember.objects.select_for_update().select_related('user'),
            pk=member_id, organization=organization,
        )
        if row.user.is_superuser or row.user.is_staff:
            raise ValidationError({'detail': 'Protected platform accounts cannot be removed here.'})
        if row.role == OrganizationMember.Role.ADMIN and not OrganizationMember.objects.filter(
            organization=organization, role=OrganizationMember.Role.ADMIN,
            user__is_active=True,
        ).exclude(pk=row.pk).exists():
            return Response(
                {'detail': 'The company must retain at least one active administrator.'},
                status=409,
            )
        if TeamMember.objects.filter(
            team__organization=organization, user_id=row.user_id, role=TeamMember.Role.OWNER,
        ).exists():
            return Response(
                {'detail': 'Transfer this employee’s team ownership before removing them.'},
                status=409,
            )

        group_ids = list(ChatParticipant.objects.filter(
            conversation__organization=organization,
            conversation__kind=ChatConversation.Kind.GROUP,
            user_id=row.user_id,
        ).values_list('conversation_id', flat=True))
        groups = list(ChatConversation.objects.select_for_update().filter(
            organization=organization, pk__in=group_ids,
        ).order_by('pk'))
        if any(group.created_by_id == row.user_id for group in groups):
            return Response(
                {'detail': 'Transfer this employee’s group chat ownership before removing them.'},
                status=409,
            )

        affected_chats = list(ChatParticipant.objects.filter(
            conversation__organization=organization, user_id=row.user_id,
        ).values_list('conversation_id', flat=True))
        user_id = row.user_id
        email = row.user.email
        TeamMember.objects.filter(team__organization=organization, user_id=user_id).delete()
        ChatConversation.objects.filter(
            organization=organization, kind=ChatConversation.Kind.DIRECT,
            participants__user_id=user_id,
        ).update(direct_key=None)
        ChatParticipant.objects.filter(
            conversation__organization=organization, user_id=user_id,
        ).delete()
        row.delete()
        account_deactivated = not OrganizationMember.objects.filter(user_id=user_id).exists()
        if account_deactivated and row.user.is_active:
            row.user.is_active = False
            row.user.session_generation += 1
            row.user.save(update_fields=['is_active', 'session_generation'])
        audit(organization, request.user, 'user_membership_removed', {
            'member_id': str(member_id), 'user_id': str(user_id), 'email': email,
            'account_deactivated': account_deactivated,
        })
        for chat_id in affected_chats:
            transaction.on_commit(lambda chat_id=chat_id: publish_chat_participants(chat_id))
        transaction.on_commit(lambda: publish_notification_refresh(organization.pk, [user_id]))
        return Response(status=204)

class InviteInput(serializers.Serializer):
    email=serializers.EmailField(max_length=254)
    role=serializers.ChoiceField(choices=('admin','member'),default='member')


class InviteUserView(PlatformView):
    def post(self,request,company_id):
        form=InviteInput(data=request.data)
        form.is_valid(raise_exception=True)
        email=form.validated_data['email'].lower()
        role=form.validated_data['role']
        with transaction.atomic():
            org=get_object_or_404(Organization.objects.select_for_update(),pk=company_id)
            if not access_allowed(org.pk):
                raise ValidationError({'detail':'Reactivate the company before inviting new employees'})
            if not org.members.filter(role='admin',user__is_active=True).exists():
                raise ValidationError({'detail':'A company administrator must accept their invitation first'})
            if org.members.filter(user__email__iexact=email).exists():
                raise ValidationError({'email':'This person is already a member'})
            if not seat_available(org.pk):
                return Response({'detail':SEAT_LIMIT_MESSAGE},status=409)
            prior=list(Invitation.objects.select_for_update().filter(organization=org,email__iexact=email,accepted_at__isnull=True))
            Invitation.objects.filter(pk__in=[r.pk for r in prior]).update(expires_at=timezone.now())
            token=Invitation.generate_token()
            inv=Invitation.objects.create(organization=org,email=email,role=role,token_hash=hashlib.sha256(token.encode()).hexdigest(),invited_by=request.user)
            audit(org,request.user,'employee_invited',{'email':email,'role':role})
        try:
            delivered=bool(send_mail(subject=f'Invitation to join {org.name}',message=f'You have been invited to {org.name}. Accept within 7 days:\n{settings.FRONTEND_ORIGIN}/invite?token={quote(token,safe="")}',
                  from_email=settings.DEFAULT_FROM_EMAIL,recipient_list=[email],fail_silently=False))
        except Exception:
            logger.exception('Employee invitation delivery failed for company %s',org.pk)
            delivered=False
        return Response({'id':str(inv.pk),'invitation_sent':delivered},status=201)

class PendingUserInvitationsView(PlatformView):
    def get(self,request):
        q=request.query_params.get('q','').strip()
        role=request.query_params.get('role','')
        company=request.query_params.get('company','')
        try:
            page=int(request.query_params.get('page','1'))
            size=int(request.query_params.get('page_size','10'))
        except ValueError:
            raise ValidationError({'page':'Invalid pagination'})
        if len(q)>150 or role not in ('','admin','member') or not 1<=page<=100000 or size not in (10,25,50,100):
            raise ValidationError({'detail':'Invalid invitation filters'})
        rows=Invitation.objects.filter(accepted_at__isnull=True,expires_at__gt=timezone.now()).select_related('organization')
        if company:
            company=serializers.UUIDField().run_validation(company)
            get_object_or_404(Organization,pk=company)
            rows=rows.filter(organization_id=company)
        if role:
            rows=rows.filter(role=role)
        if q:
            rows=rows.filter(Q(email__icontains=q)|Q(organization__name__icontains=q))
        offset=(page-1)*size
        return Response({'items':[{'id':str(row.pk),'company_id':str(row.organization_id),'company':row.organization.name,
                                  'email':row.email,'role':row.role,'created_at':row.created_at.isoformat(),
                                  'expires_at':row.expires_at.isoformat()}
                                  for row in rows.order_by('-created_at','-pk')[offset:offset+size]],
                         'total':rows.count(),'page':page,'page_size':size})


class PendingUserInvitationDetailView(PlatformView):
    @transaction.atomic
    def delete(self,request,invitation_id):
        initial=get_object_or_404(Invitation,pk=invitation_id)
        org=get_object_or_404(Organization.objects.select_for_update(),pk=initial.organization_id)
        row=get_object_or_404(Invitation.objects.select_for_update(),pk=invitation_id,organization=org,
                              accepted_at__isnull=True,expires_at__gt=timezone.now())
        row.expires_at=timezone.now()
        row.save(update_fields=['expires_at'])
        audit(org,request.user,'employee_invitation_revoked',{'email':row.email,'role':row.role})
        return Response(status=204)
