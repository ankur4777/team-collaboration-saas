import {downloadBlob} from './androidFiles';
export interface Presence { user_id:string; online:boolean; status?:'online'|'active'|'offline'; last_seen_at:string|null }
export type PresenceMap = Record<string,Presence>;
export interface Person { workspace_role?:string; id: string; email: string; full_name: string; job_title?:string; department?:string; hod_department?:string; email_verified: boolean; is_platform_admin?: boolean; avatar_url?:string|null }
export interface NotificationPreferences { direct_chats: boolean; group_chats: boolean; team_channels: boolean; task_notifications:boolean; meeting_notifications:boolean; sound_enabled:boolean; desktop_notifications:boolean }
export interface OrganizationTheme { primary_color:string }
export interface AccountDeviceSession {
  id:string; user_agent:string; ip_address:string|null;
  created_at:string; last_seen_at:string; current:boolean;
}
export interface SubscriptionTiming {server_now?:string;expires_at?:string|null;remaining_seconds?:number|null;subscription_timezone?:string}
export interface SubscriptionAccess extends SubscriptionTiming {status:string;allowed:boolean;plan:string;starts_on:string|null;ends_on:string|null;starts_time?:string|null;ends_time?:string|null;time_zone?:string;billing_cycle?:'monthly'|'yearly';modules?:string[];enforce_modules?:boolean;seat_limit?:number|null;seats_used?:number;seats_remaining?:number|null}
export type HodModule='employees'|'tasks'|'reports'|'meetings'|'calendar'|'files'|'invitations'|'chats';
export interface HodGroup {id:string;title:string;member_ids:string[]}
export interface HodFile {id:string;name:string;size:number;created_at:string;uploaded_by:Pick<Person,'full_name'|'avatar_url'|'job_title'|'workspace_role'|'hod_department'>}
export interface HodMeeting {id:string;title:string;agenda:string;starts_at:string;ends_at:string;time_zone:string;cancelled:boolean;revision:number;organizer_id:string;attendee_ids:string[]}
export type HodMeetingInput=Pick<HodMeeting,'title'|'agenda'|'starts_at'|'ends_at'|'time_zone'|'attendee_ids'>;
export interface HodMeetingAdmin {person?:Person;id:string;user_id:string;name:string;email:string}
export interface HodInfo {department_id:string;department_name:string;modules:HodModule[];stats?:Partial<Record<'employees'|'open_tasks'|'completed_tasks'|'upcoming_meetings',number>>}
export interface HodEmployee {person?:Person;module_overrides?:Partial<Record<HodModule,boolean>>;id:string;user_id:string;name:string;email:string;job_title:string;position_rank:number;suspended_until:string|null;suspension_reason:string}
export interface HodTask {id:string;title:string;description:string;assignee_id:string;assignee_name:string;priority:'low'|'normal'|'high';status:'todo'|'in_progress'|'done';due_date:string|null}
export interface HodAccess {department_id:string;member_id:string|null;modules:HodModule[];effective_modules:HodModule[];available_modules:HodModule[];employees:HodEmployee[]}
export interface CompanyBranding {name:string;logo_url:string|null;name_color:string}
export interface Org { hod?:HodInfo|null; subscription?:SubscriptionAccess; name_color?:string; logo_url?:string|null; id: string; name: string; slug: string; role: 'admin' | 'member' }
export interface Session { user: Person; organizations: Org[]; active_organization_id: string | null }
export interface Team { id: string; name: string; description: string; created_at: string; archived_at?: string|null }
export interface Channel { id: string; name: string; description: string; created_at: string; archived_at?: string|null; is_private?:boolean }
export interface ConversationPreferences {is_muted:boolean;is_pinned:boolean}
export interface ChannelNotice {
  is_muted?:boolean;is_pinned?:boolean;
  channel_id: string; channel_name: string; team_id: string; team_name: string;
  joined_at: string; unread_count: number; last_read_at: string|null;
}
export interface MentionNotification {
  id:string;
  kind:'chat'|'channel';
  chat_kind:'direct'|'group'|null;
  source_id:string;
  source_name:string;
  team_id:string|null;
  sender_name:string;
  created_at:string;
  read_at:string|null;
}
export interface PrivateAttachment {
  id:string; name:string; size:number; content_type:string;
  created_at:string; uploaded_by:Pick<Person,'id'|'full_name'|'email'|'job_title'|'avatar_url'|'workspace_role'|'hod_department'>;
}
export interface WorkspaceFile {
  id:string; name:string; size:number; content_type:string;
  can_delete:boolean;
  can_share?:boolean; share_scope?:'workspace'|'selected'; member_ids?:string[]; department_ids?:string[];
  created_at:string; uploaded_by:Pick<Person,'id'|'full_name'|'email'|'job_title'|'avatar_url'|'workspace_role'|'hod_department'>;
}
export interface FileSharingInput {
  scope:'workspace'|'selected'; member_ids:string[]; department_ids:string[];
}
export interface FileRecipients {
  members:{id:string;name:string;email:string;department:string;person?:Person}[];
  departments:{id:string;name:string}[];
}
export interface Message { id: string; body: string; created_at: string; edited_at: string|null; deleted_at: string|null; sender: Person; reply_to_id?: string|null; is_forwarded?: boolean; pinned_at?: string|null; attachment?:PrivateAttachment|null }
export type ForwardDestination = {kind:'chat'|'channel';id:string;label:string};
export type ForwardResult = {kind:'chat'|'channel';destination_id:string;message:Message|ChatMessage};
export interface ChannelMessageCursor { before:string; before_id:string }
export interface ChannelMessagePage { items:Message[]; has_more:boolean; next_cursor:ChannelMessageCursor|null }
export interface ChatThread {
  can_delete?:boolean;
  can_manage_group?:boolean;
  is_muted?:boolean;is_pinned?:boolean;
  archived_at?: string|null;
  id: string; kind: 'direct'|'group'; title: string; department_id?:string|null;
  created_at: string; updated_at: string; created_by: Person; unread_count: number;
  latest_incoming?: {id:string;created_at:string}|null;
  participants: Array<{user: Person; joined_at: string; last_read_at: string|null; is_workspace_admin?:boolean}>;
}
export interface ReactionSummary {emoji:string; count:number; user_ids:string[]}
export type ChatCard =
  | {kind:'activity';heading:string;module?:'tasks'|'meetings'|'files';record_id?:string}
  | {kind:'poll';title:string;items:string[];votes:Record<string,number>;revision:number}
  | {kind:'checklist';title:string;items:string[];checked:number[];revision:number}
  | {kind:'note';title:string;text:string;revision:number}
  | {kind:'approval';title:string;text:string;approver_id:string;status:'pending'|'approved'|'declined';revision:number};
export type ChatCardInput={kind:'poll'|'checklist'|'note'|'approval';title:string;items?:string[];text?:string;recipient_id?:string};
export type ChatMessage = Message & { edited_at: string|null; deleted_at: string|null; reactions:ReactionSummary[];card?:ChatCard|null };
export interface DeletedGroupMessage {id?:string;sender:string;sender_email:string;body:string;created_at:string;edited_at:string|null;deleted_at:string|null;attachment:{name:string;size:number;content_type:string;created_at:string}|null}
export interface DeletedGroupRecord {id:string;kind:'group'|'direct';workspace_id:string;workspace:string;group_title:string;group_created_at:string;deleted_at:string;deleted_by:string;deleted_by_email:string;deleted_by_role:'admin'|'member';participants:Array<{name:string;email:string;joined_at:string}>;messages:DeletedGroupMessage[]}
export interface ChatMessagePage { items:ChatMessage[]; has_more:boolean; next_cursor:ChannelMessageCursor|null }
export type SearchScope = 'all'|'department'|'active_chats'|'deleted_chats'|'chats'|'channels';
export interface MessageSearchResult {
  id:string;
  source:'chat'|'channel'|'deleted_chat';
  source_id:string;
  source_name:string;
  chat_kind:'direct'|'group'|null;
  team_id:string|null;
  team_name?:string;
  sender_name:string;
  sender_person?:Person;
  created_at:string;
  excerpt:string;
}
export interface MessageSearchResponse {results:MessageSearchResult[];limit:number;has_more?:boolean;next_cursor?:string|null}
export interface MessageSearchFilters {sender?:string;start?:string;end?:string;cursor?:string}


export interface Member { id: string; role: string; joined_at: string; job_title?:string; department_id?:string|null; suspended_until?:string|null; suspension_reason?:string; user: Person }
export interface DirectoryMember {id:string;role:string;job_title:string;position_rank:number;is_senior:boolean;department_id?:string|null;suspended_until?:string|null;user:Pick<Person,'id'|'email'|'full_name'|'job_title'|'hod_department'|'avatar_url'|'workspace_role'>}
export type ChatSearchPerson = DirectoryMember['user'] & {department?:string};
export interface DirectoryTeam {id:string;name:string;department_id:string|null;members:DirectoryMember[]}
export interface ChatDirectoryData {departments:{id:string;name:string;head_name?:string;head_member_id?:string|null}[];teams:DirectoryTeam[];members:DirectoryMember[];can_manage:boolean;can_create_groups:boolean;can_assign_tasks:boolean}
export type TaskStatus='todo'|'in_progress'|'done';
export interface TaskDiscussionEntry {id:string;task_id:string;task_title:string;assignee:Person;author:Person|null;kind:'comment'|'update';body:string;parent_id:string|null;parent_body:string|null;created_at:string}
export interface TaskDiscussionPage {results:TaskDiscussionEntry[];has_more:boolean}
export interface EmployeeTask {id:string;title:string;description:string;assignment_batch_id:string;assignment_type:'employee'|'team'|'department';assignment_target_name:string;assignee:Person;assigned_by:Person;status:TaskStatus;priority:'low'|'normal'|'high';due_date:string|null;created_at:string;updated_at:string;seen_at:string|null;assignment_dismissed_at:string|null;seen_notification_dismissed_at:string|null;can_manage:boolean;can_update_status:boolean}
export interface WorkspaceOverviewData {
  open_tasks:number;tasks:EmployeeTask[];active_employees?:number;
  task_stats?:{total:number;completed:number;pending:number;overdue:number;undated_completed:number};
  weekly_completed?:{date:string;count:number}[];
  deadline_tasks?:{id:string;title:string;due_date:string}[];
  recent_assignments?:{id:string;title:string;created_at:string}[];
  shared_file_count?:number;
  recent_files?:{id:string;name:string;created_at:string;uploaded_by:string;uploader?:Person}[];
  departments?:{id:string;name:string;employees:number;open_tasks:number;total_tasks:number}[];
}
export interface TaskInput {title:string;description:string;assignee_id?:string;assignee_ids?:string[];assignment_type?:'employee'|'team'|'department';target_id?:string;priority:EmployeeTask['priority'];due_date:string|null}
export interface InvitePreview { email: string; organization_name: string; role: string; full_name?: string; job_title?:string }

let csrfToken = '';
export class ApiError extends Error {
  constructor(public status: number, public payload: unknown, message: string) {
    super(message);
  }
}
export async function csrf(): Promise<void> {
  const response = await fetch('/api/auth/csrf/', { credentials: 'same-origin' });
  if (!response.ok) throw new Error('Could not initialize browser security');
  csrfToken = (await response.json() as { csrf_token: string }).csrf_token;
}
async function request<T>(path: string, method = 'GET', data?: unknown, cache?: RequestCache): Promise<T> {
  if (method !== 'GET' && !csrfToken) await csrf();
  const multipart = data instanceof FormData;
  const response = await fetch(`/api/${path}`, {
    method,
    ...(method === 'POST' && /^organizations\/[^/]+\/presence\/$/.test(path) ? {keepalive:true} : {}),
    ...(method === 'GET' ? {cache:cache??'no-store'} : cache ? {cache} : {}),
    credentials: 'same-origin',
    headers: { ...(data === undefined || multipart ? {} : { 'Content-Type': 'application/json' }),
      ...(method === 'GET' ? {} : { 'X-CSRFToken': csrfToken }) },
    body: data === undefined ? undefined : multipart ? data : JSON.stringify(data),
  });
  let payload: any;
  try { payload = await response.json(); } catch { payload = {}; }
  if (!response.ok) {
    const detail = typeof payload.detail === 'string' ? payload.detail :
      typeof payload === 'object' ? Object.entries(payload).map(([key,val]) => `${key}: ${String(val)}`).join(', ') : 'Request failed';
    throw new ApiError(response.status, payload, detail || `Request failed (${response.status})`);
  }
  return payload as T;
}
const post = <T,>(path: string, body: unknown) => request<T>(path, 'POST', body);
async function secureLogin(path: string, body: unknown) {
  const session = await post<Session>(path, body);
  await csrf(); // Django rotates CSRF secret after login.
  return session;
}
async function uploadPrivateFile<T=PrivateAttachment>(path:string,file:File,caption?:string,replyTo?:string|null,sharing?:FileSharingInput): Promise<T> {
  // A long-lived tab may have a stale token after a session change in another tab.
  await csrf();
  const body=new FormData();
  body.append('file',file);
  if(caption)body.append('caption',caption);
  if(replyTo)body.append('reply_to_id',replyTo);
  if(sharing)body.append('sharing',JSON.stringify(sharing));
  let response: Response;
  try {
    response=await fetch(`/api/${path}`,{
      method:'POST',credentials:'same-origin',
      headers:{'X-CSRFToken':csrfToken},body,
    });
  } catch {
    throw new Error('Upload connection interrupted. Check the file list before trying again.');
  }
  if(!response.ok){
    const details=await response.json().catch(()=>null);
    const fallback=response.status===413
      ? 'The server rejected the upload size (HTTP 413). Ask your administrator to check the proxy upload limit.'
      : response.status===401||response.status===403
      ? 'Upload access denied. Sign in again or check your file permissions.'
      : response.status>=500
      ? `The file server could not complete the upload (HTTP ${response.status}). Check the file list before retrying or contact your administrator.`
      : `Could not upload attachment (HTTP ${response.status}).`;
    const message=typeof details?.detail==='string'?details.detail:details&&typeof details==='object'?Object.values(details).map(value=>Array.isArray(value)?value.join(', '):String(value)).join('; '):fallback;
    throw new ApiError(response.status,details,message||fallback);
  }
  return response.json() as Promise<T>;
}

async function downloadPrivateFile(row:PrivateAttachment): Promise<void> {
  const response=await fetch(`/api/attachments/${encodeURIComponent(row.id)}/download/`,{
    credentials:'same-origin',cache:'no-store',
  });
  if(!response.ok)throw new Error('File unavailable or access denied');
  const blob=await response.blob();
  downloadBlob(blob,row.name,row.content_type);
}

async function workspaceFileContent(row:WorkspaceFile, signal?:AbortSignal): Promise<Blob> {
  const response=await fetch(`/api/files/${encodeURIComponent(row.id)}/download/`,{credentials:'same-origin',cache:'no-store',signal});
  if(!response.ok)throw new Error('File unavailable or access denied');
  const blob=await response.blob();
  // A file is read only after its content has been retrieved successfully.
  void api.markWorkspaceFileRead(row.id).then(()=>window.dispatchEvent(new Event('workspace-read-state-changed'))).catch(()=>{});
  return blob;
}

async function downloadWorkspaceFile(row:WorkspaceFile): Promise<void> {
  const blob=await workspaceFileContent(row);
  downloadBlob(blob,row.name,row.content_type);
}

export type LicenseStatus='unassigned'|'trial'|'active'|'suspended'|'cancelled';
export interface BackupRecord {id:string;created_at:string;engine:string;status:'complete'|'failed';size_bytes:number;verified_at:string|null;format_version?:number;company_names?:string[]|null;company_count?:number|null;offsite?:{status:string;uploaded_at:string;encrypted:boolean}|null;recovery_test?:{status:string;tested_at:string;tables_checked:number;rows_checked:number;uploads_checked:number}|null}
export interface BackupPolicy {enabled:boolean;frequency:'daily'|'weekly'|'monthly';time:string;timezone:string;weekday:number;monthday?:number;retention_days:number;keep_count:number}
export type BackupOperation='create'|'verify'|'drill'|'restore'|'upload'|'fetch'|'delete'|'delete_many'|'company_create'|'company_verify'|'company_delete'|'company_drill'|'company_restore'|'company_delete_many';
export interface BackupJob {id:string;kind:BackupOperation;backup_id:string|null;backup_ids?:string[];actor:string;status:'queued'|'running'|'complete'|'failed';created_at:string;started_at:string|null;finished_at:string|null;message:string;result:Record<string,unknown>|null}
export interface BackupControl {policy:BackupPolicy;worker:{online:boolean;heartbeat?:string;blocked?:boolean};next_run:string|null;jobs:BackupJob[];offsite:{configured:boolean;ready:boolean;encryption_ready:boolean;provider:string;destination:string;configuration_error?:boolean}}

export interface CompanyBackupRecord {id:string;company_id:string;company_name:string;created_at:string;size_bytes:number;verified_at:string|null;restorable:boolean;backup_type?:'manual'|'scheduled'|'safety';restore_source_id?:string|null;recovery_test?:{status:string;tested_at:string;eligible?:number;tasks?:number;messages?:number;skipped?:number}}
export interface CompanySchedule {enabled:boolean;frequency:'daily'|'weekly'|'monthly';time:string;timezone:string;weekday:number;monthday?:number;retention_days:number;keep_count:number}
export interface CompanyScheduleDirectory {[id:string]:{policy:CompanySchedule;next_run:string|null;retention_configured?:boolean}}
export interface CompanyBackupDirectory {companies:{id:string;name:string}[];items:CompanyBackupRecord[];schedules:CompanyScheduleDirectory}
export interface BackupDirectory {items:BackupRecord[];total:number;page:number;page_size:number}
export interface PlatformAuditRow extends PlatformAudit {id:string;company_id:string|null;company:string}
export interface PlatformAuditPage {items:PlatformAuditRow[];total:number;page:number;page_size:number;actions:string[]}
export interface PlatformAuditFilters {q:string;company:string;scope:'all'|'company'|'platform';action:string;days:number}
export interface PlatformSecurityPage {items:{id:string;outcome:'success'|'failed';ip_address:string|null;user_agent:string;created_at:string}[];counts:{success:number;failed:number};failed_24h:number;total:number;page:number;page_size:number;days:number}
export interface PlatformAlerts {as_of:string;counts:{expiring:number;expired:number;overdue:number;pending_support:number;high_priority_support:number};expiring:{company_id:string;company:string;ends_on:string}[];expired:{company_id:string;company:string;ends_on:string}[];overdue:{company_id:string;company:string;number:string;currency:string;amount:string;due_on:string}[];support:{id:string;company:string;subject:string;priority:string;status:string}[]}
export interface AnnouncementInput {organization_id:string|null;title:string;body:string;severity:'info'|'important'}
export interface WorkspaceAnnouncement {id:string;title:string;body:string;severity:'info'|'important';created_at:string}
export interface PlatformAnnouncement extends WorkspaceAnnouncement {organization_id:string|null;company:string;is_active:boolean}
export interface AnnouncementPage {items:PlatformAnnouncement[];total:number;page:number;page_size:number}
export interface PlatformConfigurationInput {platform_name:string;issuer_name:string;support_email:string;business_website:string;default_currency:string}
export interface PlatformConfiguration extends PlatformConfigurationInput {effective_issuer_name:string;server_timezone:string;updated_at:string|null}
export interface SubscriptionPlanInput {name:string;description:string;currency:string;monthly_price:string;yearly_price:string;seat_limit:number|null;storage_limit_mib:number|null;modules:string[];enforce_modules:boolean;is_active:boolean}
export interface SubscriptionPlan extends SubscriptionPlanInput {id:string;created_at:string;updated_at:string}
export interface CompanyLicense {contact_email:string;country?:string;country_code?:string;phone?:string;website?:string;tax_number?:string;address?:string;plan:string;status:LicenseStatus;seat_limit:number|null;starts_on:string|null;ends_on:string|null;starts_time?:string|null;ends_time?:string|null;time_zone?:string;billing_cycle?:'monthly'|'yearly';modules:string[];enforce_modules?:boolean}
export interface PlatformCompany extends CompanyLicense, SubscriptionTiming {id:string;name:string;slug:string;created_at:string;employee_count:number;seats_remaining?:number|null;team_count:number;owner_emails:string[];owner_names?:string[];pending_owner_email:string|null;effective_status:string;active_admin_count?:number;onboarding_status?:'ready'|'invited'|'needs_admin'}
export interface PlatformOverview {as_of:string;today:string;renewal_window_days:number;stats:{companies:number;active:number;trial:number;expired:number;scheduled:number;suspended:number;cancelled:number;unassigned:number;expiring:number;memberships:number;online_memberships:number;pending_tickets:number};recent_companies:PlatformCompany[];upcoming_renewals:{id:string;name:string;ends_on:string;days_remaining:number}[]}
export interface PlatformCompanies {items:PlatformCompany[];total:number;page:number;page_size:number;stats:{companies:number;active:number;trial:number;expired:number;suspended:number;memberships:number;expiring?:number;scheduled?:number}}
export interface ProviderMember {id:string;user_id:string;company_id:string;company:string;full_name:string;email:string;role:'admin'|'member';contact_phone?:string;editable?:boolean;active:boolean;email_verified:boolean;joined_at:string;last_seen_at:string|null}
export interface ProviderMemberPage {items:ProviderMember[];total:number;page:number;page_size:number;stats?:{memberships:number;admins:number;members:number;active:number;unverified:number}}
export interface ProviderInvitation {id:string;company_id:string;company:string;email:string;role:'admin'|'member';created_at:string;expires_at:string}
export interface ProviderInvitationPage {items:ProviderInvitation[];total:number;page:number;page_size:number}
export interface WorkspaceReportDaily {date:string;chat_messages:number;channel_messages:number;tasks_created:number;meetings_scheduled:number;files_shared:number}
export interface WorkspaceReportDepartment {department:string;employees:number;messages_sent:number;files_shared:number;tasks_completed:number;tasks_overdue:number}
export interface WorkspaceReportEmployee {
  user_id:string;name:string;email:string;job_title:string;department:string;last_active_at:string|null;
  messages_sent:number;files_shared:number;tasks_assigned:number;tasks_completed:number;tasks_in_progress:number;
  tasks_overdue:number;meetings_invited:number;meetings_accepted:number;
}
export interface WorkspaceReportTask {id:string;title:string;assignee:string;assignee_email:string;department:string;status:string;priority:string;due_date:string|null;created_at:string;updated_at:string}
export interface WorkspaceReportFile {id:string;name:string;kind:string;uploaded_by:string;department:string;uploaded_at:string;size:number;content_type:string}
export interface WorkspaceReportMeeting {id:string;title:string;starts_at:string;ends_at:string;organizer:string;attendees:number;accepted:number;tentative:number;declined:number;pending:number;attendee_responses:{name:string;email:string;response:string}[]}
export interface WorkspaceReportConversation {id:string;kind:'direct'|'group';title:string;created_at:string;updated_at:string;participants:number}
export interface WorkspaceAdminChatTranscript {conversation:{id:string;kind:'direct'|'group';title:string;created_at:string;updated_at:string;participants:{name:string;email:string}[]};items:ChatMessage[];has_more:boolean}
export interface WorkspaceDeletedReportRow {id:string;kind:'direct'|'group';title:string;deleted_at:string;deleted_by:string;deleted_by_email:string;participants:number;messages:number}
export interface WorkspaceReports {
  workspace_id:string;workspace:string;as_of:string;start:string;end:string;timezone:string;selected_department:string;
  departments:{id:string;name:string}[];
  people:{employees:number;active:number;inactive:number;recently_active:number;online:number};
  structure:{departments:number;teams:number;channels:number};
  conversations:{total:number;direct:number;groups:number;group_members:number;messages:number;created_in_period:number;created_groups_in_period:number;deleted:number;deleted_groups:number;deleted_direct:number;items:WorkspaceReportConversation[]};
  tasks:{total:number;to_do:number;in_progress:number;done:number;overdue:number;assigned_in_period:number;completed_in_period:number};
  meetings:{scheduled:number;upcoming:number;accepted_attendance:number};
  files:{shared_files:number;attachments:number;shared_in_period:number;storage_bytes:number};
  employee_activity:WorkspaceReportEmployee[];department_activity:WorkspaceReportDepartment[];
  task_report:WorkspaceReportTask[];task_report_truncated:boolean;
  file_report:WorkspaceReportFile[];file_report_truncated:boolean;
  meeting_report:WorkspaceReportMeeting[];meeting_report_truncated:boolean;
  deleted_history:WorkspaceDeletedReportRow[];deleted_history_truncated:boolean;daily:WorkspaceReportDaily[];
}
export interface PlatformWorkspaceReportRow {
  id:string;name:string;created_at:string;plan:string;license_status:string;departments:number;
  employees:number;active_employees:number;recently_active:number;teams:number;channels:number;
  direct_chats:number;groups:number;conversations_created_in_period:number;group_members:number;groups_created_in_period:number;deleted_conversations:number;deleted_groups:number;
  chat_messages:number;channel_messages:number;messages_in_period:number;
  meetings_scheduled:number;upcoming_meetings:number;meeting_invites:number;meeting_acceptances:number;meeting_declines:number;
  shared_files:number;attachments:number;files_shared_in_period:number;storage_bytes:number;
  tasks_total:number;tasks_done:number;tasks_in_progress:number;tasks_overdue:number;tasks_completed_in_period:number;tasks_created_in_period:number;
  tickets:number;tickets_open:number;tickets_in_progress:number;tickets_resolved:number;tickets_closed:number;
  average_first_response_minutes:number|null;responded_tickets:number;
}
export interface PlatformWorkspaceReports {
  as_of:string;start:string;end:string;workspaces:PlatformWorkspaceReportRow[];
  totals:{workspaces:number;employees:number;active_employees:number;recently_active:number;messages_in_period:number;tasks_completed:number;deleted_conversations:number;files:number;meetings_scheduled:number;tickets:number;open_tickets:number;average_first_response_minutes:number|null};
}
export interface CompanyUsage {company_id:string;as_of:string;window_days:number;members:number;recent_members:number;online_members:number;teams:number;channels:number;conversations:number;channel_messages:number;chat_messages:number;recent_messages:number;meetings:number;recent_meetings:number;shared_files:number;attachments:number;storage_bytes:number;window_start?:string;timezone?:string;active_accounts?:number;inactive_accounts?:number;recent_files?:number;daily?:{date:string;channel_messages:number;chat_messages:number;meetings:number;shared_files:number;attachments:number}[]}
export interface CompanyAdminDashboardPreview {
  company:{id:string;name:string;plan:string;status:string};as_of:string;read_only:true;
  administrators:{name:string;email:string;last_seen_at:string|null}[];
  departments:{id:string;name:string;employee_count:number;team_count:number}[];
  stats:{employees:number;active_employees:number;administrators:number;departments:number;teams:number;channels:number;direct_chats:number;group_chats:number;messages:number;tasks:number;tasks_completed:number;tasks_in_progress:number;tasks_to_do:number;upcoming_meetings:number;shared_files:number};
}
export interface RevenueReport {start:string;end:string;as_of:string;totals:{currency:string;billed:string;received:string;outstanding:string;overdue:string}[];monthly:{month:string;currency:string;received:string}[];customers:{company_id:string;company:string;currency:string;received:string}[];customers_limit:number;company_name?:string|null;currency?:string|null;billed_monthly?:{month:string;currency:string;billed:string}[];company_balances?:{company_id:string;company:string;currency:string;billed:string;received:string;outstanding:string;overdue:string}[];balances_truncated?:boolean}
export type TicketStatus='open'|'in_progress'|'resolved'|'closed';
export interface SupportTicket {id:string;company_id:string;company:string;subject:string;priority:'normal'|'high';status:TicketStatus;requester:string;created_at:string;updated_at:string}
export interface SupportDetail extends SupportTicket {replies:{id:string;author:string;from_provider:boolean;body:string;created_at:string}[]}
export interface SupportPage {items:SupportTicket[];total:number;page:number;page_size:number;counts?:{all:number;open:number;in_progress:number;resolved:number;closed:number;high_pending:number}}
export interface InvoiceLineInput {description:string;quantity:number;unit_price:string}
export interface InvoiceLine extends InvoiceLineInput {amount:string}
export interface InvoiceBillingDetails {customer_contact_name?:string;customer_country?:string;customer_website?:string;issuer_contact_name?:string;issuer_email?:string;issuer_phone?:string;issuer_website?:string;issuer_country?:string;payment_terms?:string;customer_address:string;customer_tax_id:string;issuer_address:string;issuer_tax_id:string;tax_label:string;tax_rate:string;discount_type:'none'|'fixed'|'percent';discount_value:string;subtotal?:string;discount_amount?:string;taxable_amount?:string;tax_amount?:string}
export interface BillingContact {contact_email:string;phone:string;address:string;tax_number:string}
export type SubscriptionRequestKind='renewal'|'upgrade'|'downgrade'|'seats';
export interface SubscriptionChange {id:string;kind:SubscriptionRequestKind;status:'pending'|'approved'|'rejected';details:{current_plan?:string;current_expiry?:string|null;current_seat_limit?:number|null;plan_name?:string;billing_cycle?:string;additional_seats?:number|null;currency?:string;quoted_price?:string;target_seat_limit?:number|null};note:string;decision_reason:string;created_at:string;decided_at:string|null}
export interface SubscriptionRequestPage {items:SubscriptionChange[];total:number;page:number;page_size:number}
export interface BillingAlerts {items:{id:string;number:string;due_on:string;currency:string;balance_due:string;status:'overdue'|'due_soon'}[];total:number;email_reminders_enabled:boolean;reminder_days:number}
export interface BillingEntry {id:string;number:string;kind:'payment'|'credit'|'refund';status:'pending'|'approved'|'rejected';amount:string;occurred_on:string;method:string;reference:string;note:string;decision_reason?:string;workspace_submitted?:boolean;has_proof?:boolean}
export interface BillingEntryInput {request_id:string;kind:BillingEntry['kind'];amount:string;occurred_on:string;method?:string;reference?:string;note?:string}
export interface BillingSchedule {enabled:boolean;source_invoice:string|null;cycle:'monthly'|'yearly';next_on:string|null;next_time?:string;time_zone?:string;local_today?:string;due_days:number;reminders_enabled:boolean;reminder_days:number;last_invoice?:string|null;source_number?:string|null}
export interface InvoiceInput {request_id:string;description:string;currency:string;amount:string;line_items?:InvoiceLineInput[];billing_details?:InvoiceBillingDetails;due_on:string|null;contact_email?:string;contact_phone?:string;transaction_id?:string}
export interface PaymentInput {paid_on:string;method:string;reference:string;note:string}
export interface BillingInvoice {id:string;number:string;receipt_number?:string|null;company_name:string;issuer_name:string;contact_email:string;contact_phone?:string;transaction_id?:string;description:string;line_items?:InvoiceLine[];billing_details?:Partial<InvoiceBillingDetails>;received_amount?:string;credit_amount?:string;refund_amount?:string;balance_due?:string;refundable_amount?:string;display_status?:string;entries?:BillingEntry[];reminders?:{stage:string;status:string;sent_at:string|null}[];amount:string;currency:string;issued_on:string;due_on:string|null;status:'unpaid'|'paid'|'void';overdue:boolean;created_at:string;payment:PaymentInput|null}
export interface InvoicePage {items:BillingInvoice[];total:number;page:number;page_size:number;totals:{currency:string;paid:string;unpaid:string}[];counts?:{all:number;unpaid:number;paid:number;void:number;overdue:number};today?:string;time_zone?:string}
export interface SubscriptionRenewal {id:string;days:number;previous_start:string|null;previous_end:string|null;previous_status:string;new_start:string;new_end:string;new_status:string;reactivate:boolean;note:string;actor:string;created_at:string}
export interface RenewalInput {request_id:string;days:number;reactivate:boolean;note:string}
export interface RenewalPage {items:SubscriptionRenewal[];total:number;page:number;page_size:number}
export interface PlatformAudit {action:string;actor:string;created_at:string;changes:Record<string,unknown>}
export const api = {
  requestProfilePasswordChange:(new_password:string,confirm_password:string)=>post<{detail:string}>('auth/profile/password-change/request/',{new_password,confirm_password}),
  confirmProfilePasswordChange:(token:string)=>post<{detail:string}>('auth/profile/password-change/confirm/',{token}),
  updateProfile:async(full_name:string,avatar:File|null,removeAvatar=false)=>{
    const data=new FormData();data.append('full_name',full_name);
    if(avatar)data.append('avatar',avatar);
    if(removeAvatar)data.append('remove_avatar','true');
    try{return await request<Person>('auth/profile/',avatar?'POST':'PATCH',data);}
    catch(error){
      if(error instanceof ApiError){
        if(error.status===413)throw new Error('Photo upload exceeds the server upload limit. Choose a smaller photo.');
        if(error.status===401||error.status===403)throw new Error('Profile update was denied. Sign in again and retry.');
        if(error.status>=500)throw new Error('The server could not save your profile (HTTP '+error.status+'). Please retry or contact support.');
      }
      if(error instanceof TypeError)throw new Error('Could not send the profile update. Check your connection and select the photo again.');
      throw error;
    }
  },
  chatDirectory:()=>request<ChatDirectoryData>('chat-directory/','GET',undefined,'no-store'),
  searchChatPeople:(q:string)=>request<{people:ChatSearchPerson[]}>(`chat-directory/?${new URLSearchParams({purpose:'direct_chat',q})}`,'GET',undefined,'no-store'),
  workspaceReports:(start:string,end:string,department='')=>request<WorkspaceReports>(`reports/workspace/?${new URLSearchParams({start,end,...(department?{department}:{})})}`),
  workspaceChatTranscript:(id:string)=>request<WorkspaceAdminChatTranscript>(`reports/workspace/conversations/${encodeURIComponent(id)}/`),
  downloadWorkspaceChat:async(id:string):Promise<void>=>{
    const response=await fetch(`/api/reports/workspace/conversations/${encodeURIComponent(id)}/download/`,{credentials:'same-origin',cache:'no-store'});
    if(!response.ok){const payload=await response.json().catch(()=>null);throw new Error(typeof payload?.detail==='string'?payload.detail:'Could not download chat transcript');}
    const blob=await response.blob();
    downloadBlob(blob,response.headers.get('Content-Disposition')?.match(/filename=\"?([^\";]+)\"?/i)?.[1]||'workspace-chat.pdf','application/pdf');
  },
  platformWorkspaceReports:(start:string,end:string)=>request<PlatformWorkspaceReports>(`platform/reports/workspaces/?${new URLSearchParams({start,end})}`),
  createDepartment:async(name:string,member_ids:string[]=[],head_name='')=>{
    const row=await post<{id:string;name:string;head_name:string;member_ids:string[]}>('departments/',{name,member_ids,head_name:head_name.trim()});
    if(head_name.trim() && row.head_name!==head_name.trim())throw new Error('The department may have been created, but its HOD was not confirmed. Refresh the department list and use Edit HOD; check that the backend is updated.');
    return row;
  },
  updateDepartmentHead:async(id:string,head_name:string)=>{
    const row=await request<{id:string;name:string;head_name:string}>(`departments/${id}/`,'PATCH',{head_name:head_name.trim()});
    if(row.head_name!==head_name.trim())throw new Error('The server did not confirm the HOD update. Check the backend version and try again.');
    return row;
  },
  addDepartmentEmployees:(id:string,member_ids:string[])=>post<{department_id:string;member_ids:string[]}>(`departments/${id}/employees/`,{member_ids}),
  deleteDepartment:(id:string)=>request<{status:string;teams_unassigned:number}>('departments/'+id+'/','DELETE'),
  moveDirectoryTeam:(id:string,department_id:string|null)=>request(`chat-directory/teams/${id}/`,'PATCH',{department_id}),
  updateDirectoryMember:(id:string,data:{job_title:string;position_rank:number;is_senior:boolean})=>request<DirectoryMember>(`chat-directory/members/${id}/`,'PATCH',data),
  addDirectoryTeamMember:(id:string,user_id:string)=>post(`chat-directory/teams/${id}/members/`,{user_id}),
  deleteTeam:(id:string,confirm_name:string)=>request<void>('teams/'+id+'/','DELETE',{confirm_name}),
  workspaceOverview:()=>request<WorkspaceOverviewData>('overview/?'+new URLSearchParams({tz:Intl.DateTimeFormat().resolvedOptions().timeZone||'UTC'})),
  employeeTaskDetail:(id:string)=>request<EmployeeTask>(`tasks/${encodeURIComponent(id)}/`,'GET',undefined,'no-store'),
  employeeTasks:(status='',scope='all',options?:{assignee?:string;page?:number;people?:boolean})=>request<{results:EmployeeTask[];can_assign:boolean;assignment_department_id?:string|null;limit:number;has_more?:boolean;people?:Person[]}>(`tasks/?${new URLSearchParams({status,scope,...(options?{assignee:options.assignee||'',page:String(options.page||1),include_people:options.people?'1':'0'}:{})})}`,'GET',undefined,'no-store'),
  taskUpdates:(assignee='',page=1)=>request<TaskDiscussionPage>(`tasks/updates/?${new URLSearchParams({assignee,page:String(page)})}`,'GET',undefined,'no-store'),
  taskDiscussion:(id:string,page=1)=>request<TaskDiscussionPage>(`tasks/${encodeURIComponent(id)}/discussion/?page=${page}`,'GET',undefined,'no-store'),
  addTaskComment:(id:string,body:string,parent_id?:string)=>post<TaskDiscussionEntry>(`tasks/${encodeURIComponent(id)}/discussion/`,{body,...(parent_id?{parent_id}:{})}),
  createEmployeeTask:(data:TaskInput)=>post<{created_count:number}>('tasks/',data),
  markEmployeeTaskSeen:(id:string)=>post<{task_id:string;seen_at:string}>(`tasks/${id}/seen/`,{}),
  dismissEmployeeTaskNotification:(id:string,kind:'assigned'|'viewed')=>post<{task_id:string;kind:string;dismissed_at:string}>(`tasks/${id}/notifications/dismiss/`,{kind}),
  updateEmployeeTask:(id:string,data:Partial<TaskInput>&{status?:TaskStatus})=>request<EmployeeTask>(`tasks/${id}/`,'PATCH',data),
  deleteEmployeeTask:(id:string)=>request<void>(`tasks/${id}/`,'DELETE'),
  deleteProjectGroup:(id:string)=>request<void>(`chats/${id}/`,'DELETE'),
  deletedGroups:()=>request<{items:DeletedGroupRecord[]}>('deleted-groups/'),
  deleteDeletedGroup:(id:string)=>request<void>(`deleted-groups/${encodeURIComponent(id)}/`,'DELETE'),
  platformDeletedGroups:()=>request<{items:DeletedGroupRecord[]}>('platform/deleted-groups/'),
  deletePlatformDeletedGroup:(id:string)=>request<void>(`platform/deleted-groups/${encodeURIComponent(id)}/`,'DELETE'),
  companyUsage:(id:string,days=30)=>request<CompanyUsage>(`platform/companies/${id}/usage/?days=${days}`),
  companyAdminDashboardPreview:(id:string)=>request<CompanyAdminDashboardPreview>(`platform/companies/${id}/admin-dashboard/`),
  platformOverview:()=>request<PlatformOverview>('platform/overview/'),
  revenueReport:(start:string,end:string,company='',currency='')=>request<RevenueReport>(`platform/revenue/?${new URLSearchParams({start,end,...(company?{company}:{}),...(currency?{currency}:{})})}`),
  supportTickets:(provider:boolean,status:string,page:number,filters:{q?:string;priority?:string;sort?:string}={})=>request<SupportPage>(`${provider?'platform/':''}support/?${new URLSearchParams({status,page:String(page),q:filters.q||'',priority:filters.priority||'',sort:filters.sort||'updated'})}`),
  supportDetail:(provider:boolean,id:string)=>request<SupportDetail>(`${provider?'platform/':''}support/${id}/`),
  createSupportTicket:(data:{subject:string;priority:string;body:string})=>post<SupportDetail>('support/',data),
  updateSupportTicket:(provider:boolean,id:string,data:{body?:string;status?:TicketStatus;priority?:'normal'|'high'})=>post<SupportDetail>(`${provider?'platform/':''}support/${id}/`,data),
  platformInvoices: (id:string,page=1,filters:{status?:string;currency?:string;q?:string}={}) => request<InvoicePage>(`platform/companies/${id}/invoices/?${new URLSearchParams({page:String(page),status:filters.status||'',currency:filters.currency||'',q:filters.q||''})}`),
  createPlatformInvoice: (id:string,data:InvoiceInput) => post<BillingInvoice>(`platform/companies/${id}/invoices/`,data),
  recordPlatformPayment: (id:string,invoice:string,data:PaymentInput) => post<BillingInvoice>(`platform/companies/${id}/invoices/${invoice}/payment/`,data),
  sendPlatformInvoice:(id:string,invoice:string,document?:'invoice'|'receipt')=>post<{sent:boolean;recipient:string;document:string;number:string}>(`platform/companies/${id}/invoices/${invoice}/send/`,document?{document}:{}),
  billingSchedule:(id:string)=>request<BillingSchedule>(`platform/companies/${id}/billing-schedule/`),
  saveBillingSchedule:(id:string,data:BillingSchedule)=>post<BillingSchedule>(`platform/companies/${id}/billing-schedule/`,data),
  addBillingEntry:(id:string,invoice:string,data:BillingEntryInput)=>post<BillingInvoice>(`platform/companies/${id}/invoices/${invoice}/entries/`,data),
  reviewBillingEntry:(id:string,invoice:string,entry:string,decision:'approve'|'reject',reason:string)=>post<BillingInvoice>(`platform/companies/${id}/invoices/${invoice}/entries/${entry}/decision/`,{decision,reason}),
  voidPlatformInvoice: (id:string,invoice:string) => post<BillingInvoice>(`platform/companies/${id}/invoices/${invoice}/void/`,{}),
  workspaceInvoices:(page=1,status='',filters:{q?:string;start?:string;end?:string}={})=>request<InvoicePage>(`workspace/invoices/?${new URLSearchParams({page:String(page),status,q:filters.q||'',start:filters.start||'',end:filters.end||''})}`),
  workspaceBillingContact:()=>request<BillingContact>('workspace/billing/contact/'),
  saveWorkspaceBillingContact:(data:BillingContact)=>post<BillingContact>('workspace/billing/contact/',data),
  workspaceBillingPlans:()=>request<{items:SubscriptionPlan[]}>('workspace/billing/plans/'),
  workspaceSubscriptionRequests:(page=1)=>request<SubscriptionRequestPage>(`workspace/billing/requests/?page=${page}`),
  createWorkspaceSubscriptionRequest:(data:{request_id:string;kind:SubscriptionRequestKind;plan_id?:string|null;billing_cycle:'monthly'|'yearly';additional_seats?:number|null;note:string})=>post<SubscriptionChange>('workspace/billing/requests/',data),
  platformSubscriptionRequests:(id:string,page=1,status='')=>request<SubscriptionRequestPage>(`platform/companies/${id}/subscription-requests/?${new URLSearchParams({page:String(page),status})}`),
  reviewSubscriptionRequest:(id:string,requestId:string,decision:'approve'|'reject',reason:string)=>post<SubscriptionChange>(`platform/companies/${id}/subscription-requests/${requestId}/decision/`,{decision,reason}),
  submitWorkspacePaymentProof:(invoiceId:string,data:FormData)=>post<BillingInvoice>(`workspace/invoices/${invoiceId}/payment-proof/`,data),
  workspaceBillingAlerts:()=>request<BillingAlerts>('workspace/billing/alerts/'),
  platformRenewals: (id:string,page=1) => request<RenewalPage>(`platform/companies/${id}/renewals/?page=${page}`),
  renewPlatformCompany: (id:string,data:RenewalInput) => post<{company:PlatformCompany;renewal:SubscriptionRenewal;replayed:boolean}>(`platform/companies/${id}/renewals/`,data),
  platformCompanies: (q='',status='',page=1,pageSize=25,sort='newest',onboarding='') => request<PlatformCompanies>(`platform/companies/?${new URLSearchParams({q,status,page:String(page),page_size:String(pageSize),sort,onboarding})}`),
  platformUsers:(q='',role='',page=1,pageSize=10,company='',account='',verified='')=>request<ProviderMemberPage>(`platform/users/?${new URLSearchParams({q,role,page:String(page),page_size:String(pageSize),company,account,verified})}`),
  platformUserInvitations:(q='',role='',page=1,pageSize=10,company='')=>request<ProviderInvitationPage>(`platform/user-invitations/?${new URLSearchParams({q,role,page:String(page),page_size:String(pageSize),company})}`),
  revokePlatformUserInvitation:(id:string)=>request<void>(`platform/user-invitations/${id}/`,'DELETE'),
  platformUserRole:(id:string,role:'admin'|'member',contact_phone:string,email:string)=>request<ProviderMember>(`platform/users/${id}/`,'PATCH',{role,contact_phone,email}),
  deletePlatformUser:(id:string)=>request<void>(`platform/users/${id}/`,'DELETE'),
  invitePlatformUser:(id:string,email:string,role:'admin'|'member')=>post<{id:string;invitation_sent:boolean}>(`platform/companies/${id}/invite-user/`,{email,role}),
  companyBackups:()=>request<CompanyBackupDirectory>('platform/company-backups/'),
  requestCompanyBackup:(kind:'company_create'|'company_verify'|'company_delete'|'company_drill'|'company_restore',id:string,password?:string,confirmation?:string)=>post<BackupJob>('platform/company-backups/',{kind,...(kind==='company_create'?{company_id:id}:{backup_id:id}),...(kind==='company_delete'?{confirmation:'DELETE '+id}:{}),...(password?{password}:{}),...(confirmation?{confirmation}:{})}),
  requestCompanyBulkDelete:(ids:string[])=>post<BackupJob>('platform/company-backups/',{kind:'company_delete_many',backup_ids:ids,confirmation:'DELETE '+ids.length+' BACKUPS'}),
  saveCompanySchedule:(company_id:string,policy:CompanySchedule)=>request<CompanyScheduleDirectory>('platform/company-backups/schedule/','PATCH',{company_id,...policy}),
  platformBackups:(page=1)=>request<BackupDirectory>(`platform/backups/?page=${page}`),
  backupControl:()=>request<BackupControl>('platform/backups/control/'),
  saveBackupPolicy:(policy:BackupPolicy)=>request<BackupPolicy>('platform/backups/control/','PATCH',policy),
  requestBulkBackupDelete:(backup_ids:string[])=>post<BackupJob>('platform/backups/requests/',{kind:'delete_many',backup_ids,confirmation:`DELETE ${backup_ids.length} BACKUPS`}),
  requestBackup:(kind:BackupOperation,backup_id?:string,password?:string,confirmation?:string)=>post<BackupJob>('platform/backups/requests/',{kind,...(backup_id?{backup_id}:{}),...(password?{password}:{}),...(confirmation?{confirmation}:{})}),
  platformAudit:(filters:PlatformAuditFilters,page=1)=>request<PlatformAuditPage>(`platform/audit/?${new URLSearchParams({q:filters.q,scope:filters.scope,action:filters.action,days:String(filters.days),page:String(page),...(filters.company?{company:filters.company}:{})})}`),
  exportPlatformAudit:(filters:PlatformAuditFilters)=>request<{items:PlatformAuditRow[];total:number;limit:number}>(`platform/audit/?${new URLSearchParams({q:filters.q,scope:filters.scope,action:filters.action,days:String(filters.days),export:'true',...(filters.company?{company:filters.company}:{})})}`),
  platformSecurity:(days=30,outcome='',page=1)=>request<PlatformSecurityPage>(`platform/security/?${new URLSearchParams({days:String(days),outcome,page:String(page)})}`),
  platformAlerts:()=>request<PlatformAlerts>('platform/alerts/'),
  platformAnnouncements:(page=1)=>request<AnnouncementPage>(`platform/announcements/?page=${page}`),
  publishAnnouncement:(data:AnnouncementInput)=>post<PlatformAnnouncement>('platform/announcements/',data),
  setAnnouncementActive:(id:string,is_active:boolean)=>request<PlatformAnnouncement>(`platform/announcements/${id}/`,'PATCH',{is_active}),
  workspaceAnnouncements:(companyId:string)=>request<{items:WorkspaceAnnouncement[];total:number}>(`workspace-announcements/${companyId}/`),
  workspaceAnnouncementHistory:(companyId:string,page=1)=>request<{items:WorkspaceAnnouncement[];total:number;page:number;page_size:number}>(`workspace-announcements/${companyId}/?history=1&page=${page}`),
  workspaceFileNotificationHistory:()=>request<{results:WorkspaceFileNotice[]}>('files/?notification_history=1'),
  platformSettings:()=>request<PlatformConfiguration>('platform/settings/'),
  updatePlatformSettings:(data:PlatformConfigurationInput)=>request<PlatformConfiguration>('platform/settings/','PATCH',data),
  subscriptionPlans:()=>request<{items:SubscriptionPlan[]}>('platform/plans/'),
  createSubscriptionPlan:(data:SubscriptionPlanInput)=>post<SubscriptionPlan>('platform/plans/',data),
  updateSubscriptionPlan:(id:string,data:Partial<SubscriptionPlanInput>)=>request<SubscriptionPlan>(`platform/plans/${id}/`,'PATCH',data),
  applySubscriptionPlan:(companyId:string,planId:string,billingCycle:'monthly'|'yearly')=>post<PlatformCompany>(`platform/companies/${companyId}/apply-plan/`,{plan_id:planId,billing_cycle:billingCycle}),
  platformCompany: (id:string) => request<{company:PlatformCompany;audit:PlatformAudit[]}>(`platform/companies/${id}/`),
  createPlatformCompany: (data:CompanyLicense&{name:string;owner_email:string}) => post<{company:PlatformCompany;invitation_sent:boolean}>('platform/companies/',data),
  updatePlatformCompany: (id:string,data:Partial<CompanyLicense>&{name?:string}) => request<PlatformCompany>(`platform/companies/${id}/`,'PATCH',data),
  deletePlatformCompany: (id:string) => request<void>(`platform/companies/${id}/`,'DELETE'),
  companyAdminInvitations:(id:string)=>request<{items:{id:string;email:string;created_at:string;expires_at:string}[];total:number}>(`platform/companies/${id}/admin-invitations/`),
  revokeCompanyAdminInvitation:(id:string,invitationId:string)=>request<void>(`platform/companies/${id}/admin-invitations/${invitationId}/`,'DELETE'),
  invitePlatformOwner: (id:string,email:string) => post<{invitation_sent:boolean}>(`platform/companies/${id}/invite-owner/`,{email}),
  chatPreferences: (id:string,values:Partial<ConversationPreferences>) => post<ConversationPreferences>(`chats/${id}/preferences/`,values),
  channelPreferences: (id:string,values:Partial<ConversationPreferences>) => post<ConversationPreferences>(`channels/${id}/preferences/`,values),
  messageContext: (kind:'chat'|'channel',id:string,messageId:string) => request<{items:Message[]}>(`${kind==='chat'?'chats':'channels'}/${id}/messages/${messageId}/context/`),
  workspacePresence: (id:string, foreground=true, tabId?:string, disconnect=false) => post<{workspace_id:string;members:Presence[]}>(`organizations/${id}/presence/`,{foreground,tab_id:tabId,disconnect}),
  chatAttachments: (chatId:string) => request<PrivateAttachment[]>(`chats/${chatId}/attachments/`),
  chatMedia:(chatId:string,cursor?:ChannelMessageCursor|null)=>request<{items:PrivateAttachment[];next_cursor:ChannelMessageCursor|null}>(`chats/${chatId}/attachments/?${new URLSearchParams({page:'1',...(cursor||{})}).toString()}`),
  searchChatMessages:(chatId:string,q:string,cursor?:ChannelMessageCursor|null)=>request<ChatMessagePage>(`chats/${chatId}/messages/?${new URLSearchParams({page:'1',q,...(cursor||{})}).toString()}`),
  channelAttachments: (channelId:string) => request<PrivateAttachment[]>(`channels/${channelId}/attachments/`),
  uploadChatAttachment: (chatId:string,file:File,caption?:string,replyTo?:string|null) => uploadPrivateFile<PrivateAttachment & {message:ChatMessage}>(`chats/${chatId}/attachments/`,file,caption,replyTo),
  privateAttachmentPreviewUrl:(row:PrivateAttachment)=>`/api/attachments/${encodeURIComponent(row.id)}/download/?preview=1`,
  uploadChannelAttachment: (channelId:string,file:File) => uploadPrivateFile(`channels/${channelId}/attachments/`,file),
  downloadPrivateAttachment: (row:PrivateAttachment) => downloadPrivateFile(row),
  workspaceFileDetail:(id:string)=>request<WorkspaceFile>(`files/${encodeURIComponent(id)}/`,'GET',undefined,'no-store'),
  workspaceFiles: (query='',category:'all'|'images'|'documents'='all',page=1) => request<{results:WorkspaceFile[];total?:number;page?:number;page_size?:number;limit?:number;unread_count?:number}>(`files/?${new URLSearchParams({q:query,category,page:String(page)}).toString()}`),
  markWorkspaceFileRead:(id:string)=>post<{file_id:string;read:boolean}>(`files/${encodeURIComponent(id)}/read/`,{}),
  uploadWorkspaceFile: (file:File,sharing?:FileSharingInput) => uploadPrivateFile<WorkspaceFile>('files/',file,undefined,undefined,sharing),
  workspaceFileRecipients: () => request<FileRecipients>('files/recipients/'),
  updateWorkspaceFileSharing: (id:string,sharing:FileSharingInput) => request<WorkspaceFile>(`files/${encodeURIComponent(id)}/`,'PATCH',sharing),
  deleteWorkspaceFile: (id:string) => request<void>(`files/${encodeURIComponent(id)}/`,'DELETE'),
  downloadWorkspaceFile: (row:WorkspaceFile) => downloadWorkspaceFile(row),
  workspaceFileContent: (row:WorkspaceFile,signal?:AbortSignal) => workspaceFileContent(row,signal),
  me: () => request<Session>('auth/me/'),
  register: (body: {email:string; password:string;full_name:string;organization_name:string}) => secureLogin('auth/register/', body),
  login: (email: string, password: string) => secureLogin('auth/login/', {email, password}),
  resendVerification: () => post<{detail:string}>('auth/verify-email/resend/', {}),
  verifyEmail: (token:string) => post<{detail:string}>('auth/verify-email/', {token}),
  requestPasswordReset: (email:string) => post<{detail:string}>('auth/password-reset/request/', {email}),
  confirmPasswordReset: (uid:string, token:string, password:string) =>
    post<{detail:string}>('auth/password-reset/confirm/', {uid,token,password}),
  activeSessions: () => request<AccountDeviceSession[]>('auth/sessions/'),
  signOutDevice: (id:string) => request<void>(`auth/sessions/${id}/`,'DELETE'),
  signOutOtherDevices: () => post<{detail:string}>('auth/sessions/sign-out-others/', {}),
  changePassword: (current_password:string,new_password:string) =>
    post<{detail:string}>('auth/password-change/',{current_password,new_password}),
  mentionNotifications: () => request<{results:MentionNotification[]}>('mentions/'),
  markMentionRead: (id:string) => post<{read_at:string}>(`mentions/${id}/read/`, {}),
  notificationPreferences: () => request<NotificationPreferences>('notification-preferences/'),
  saveNotificationPreferences: (values:Partial<NotificationPreferences>) =>
    request<NotificationPreferences>('notification-preferences/','PATCH',values),
  organizationTheme: () => request<OrganizationTheme>('organization-theme/','GET',undefined,'no-store'),
  saveOrganizationTheme: (primary_color:string) => request<OrganizationTheme>('organization-theme/','PATCH',{primary_color}),
  companyBranding:(companyId?:string)=>request<CompanyBranding>(companyId?`platform/companies/${companyId}/branding/`:'organization/branding/','GET',undefined,'no-store'),
  companySidebarBranding:()=>request<CompanyBranding & {logo_data:string|null}>('organization/branding/?include_logo=1','GET',undefined,'no-store'),
  saveCompanyBranding:(nameColor:string,logo?:File,companyId?:string)=>{const data=new FormData();data.append('name_color',nameColor);if(logo)data.append('logo',logo);return request<CompanyBranding>(companyId?`platform/companies/${companyId}/branding/`:'organization/branding/','PATCH',data)},
  updateOrganizationLogo:(logo:File)=>{const data=new FormData();data.append('logo',logo);return request<CompanyBranding>('organization/branding/','PATCH',data)},
  logout: async () => { await post('auth/logout/', {}); await csrf(); },
  activate: (id: string) => post<Session>(`organizations/${id}/activate/`, {}),
  members: (id:string) => request<Member[]>(`organizations/${id}/members/`),
  updateMemberRole: (orgId:string, memberId:string, role:'admin'|'member') => request<Member>(`organizations/${orgId}/members/${memberId}/`, 'PATCH', {role}),
  updateMember: (orgId:string, memberId:string, data:{job_title?:string;department_id?:string|null;suspended_until?:string|null;suspension_reason?:string}) => request<Member>(`organizations/${orgId}/members/${memberId}/`, 'PATCH', data),
  resetMemberPassword: (orgId:string, memberId:string) => post<{detail:string}>(`organizations/${orgId}/members/${memberId}/`, {}),
  removeMember: (orgId:string, memberId:string) => request<void>(`organizations/${orgId}/members/${memberId}/`, 'DELETE'),
  invite: (id:string, email:string, role: string, details?:{full_name?:string;job_title?:string;department_id?:string|null;team_id?:string|null}) => post<{detail:string; invitation_sent:boolean; email:string; development_invite_url?:string}>(`organizations/${id}/invitations/`, {email,role,...details}),
  previewInvite: (token:string) => request<InvitePreview>(`invitations/${encodeURIComponent(token)}/`),
  acceptInvite: (token:string, full_name:string, password:string) => secureLogin(`invitations/${encodeURIComponent(token)}/accept/`, {full_name, password}),
  searchMessages: (query:string,scope:SearchScope='all',filters?:MessageSearchFilters) => {
    const params=new URLSearchParams({q:query,scope});
    if(filters){params.set('page','1');for(const [key,value] of Object.entries(filters))if(value)params.set(key,value);}
    return request<MessageSearchResponse>(`search/messages/?${params.toString()}`);
  },
  channelPins: (id:string) => request<{items:Message[];has_more:boolean}>(`channels/${id}/pins/`),
  chatPins: (id:string) => request<{items:ChatMessage[];has_more:boolean}>(`chats/${id}/pins/`),
  pinChannelMessage: (id:string,messageId:string,pinned:boolean) => post<Message>(`channels/${id}/messages/${messageId}/pin/`,{pinned}),
  pinChatMessage: (id:string,messageId:string,pinned:boolean) => post<ChatMessage>(`chats/${id}/messages/${messageId}/pin/`,{pinned}),
  forwardDestinations: () => request<ForwardDestination[]>('messages/forward/destinations/'),
  forwardMessage: (sourceKind:'chat'|'channel',sourceId:string,messageId:string,destination:ForwardDestination) => post<ForwardResult>('messages/forward/',{source_kind:sourceKind,source_id:sourceId,message_id:messageId,destination_kind:destination.kind,destination_id:destination.id}),
  archiveChat: (id:string,archived:boolean) => post<{archived_at:string|null}>(`chats/${id}/archive/`,{archived}),
  deleteDirectChatForMe: (id:string) => post<void>(`chats/${id}/delete-for-me/`,{}),
  leaveTeam: (id:string) => post<void>(`teams/${id}/leave/`,{}),
  archiveTeam: (id:string,archived:boolean) => post<Team>(`teams/${id}/archive/`,{archived}),
  archiveChannel: (teamId:string,id:string,archived:boolean) => post<Channel>(`teams/${teamId}/channels/${id}/archive/`,{archived}),
  chats: () => request<ChatThread[]>('chats/'),
  startDirectChat: (email:string) => post<ChatThread>('chats/', {kind:'direct',email}),
  startGroupChat: (title:string,emails:string[],groupAdminId?:string) => post<ChatThread>('chats/', {kind:'group',title,emails,...(groupAdminId?{group_admin_id:groupAdminId}:{})}),
  chatMessages: (id:string) => request<ChatMessage[]>(`chats/${id}/messages/`),
  chatMessagePage: (id:string, cursor?:ChannelMessageCursor) => {
    const query = new URLSearchParams({page:'1'});
    if(cursor) { query.set('before',cursor.before); query.set('before_id',cursor.before_id); }
    return request<ChatMessagePage>(`chats/${id}/messages/?${query.toString()}`);
  },
  createChatCard:(chatId:string,data:ChatCardInput)=>post<{message?:ChatMessage;delivered?:number}>(`chats/${chatId}/cards/`,data),
  updateChatCard:(chatId:string,messageId:string,data:{index:number}|{text:string;revision:number}|{status:'approved'|'declined'})=>request<ChatMessage>(`chats/${chatId}/cards/${messageId}/`,'PATCH',data),
  sendChatMessage: (id:string, body:string, replyTo?:string|null) => post<ChatMessage>(`chats/${id}/messages/`,{body,...(replyTo?{reply_to_id:replyTo}:{})}),
  toggleChatReaction: (chatId:string,messageId:string,emoji:string) => post<ChatMessage>(`chats/${chatId}/messages/${messageId}/reactions/`,{emoji}),
  markChatRead: (id:string, messageId:string) => post<{last_read_at:string}>(`chats/${id}/read/`,{message_id:messageId}),
  editChatMessage: (chatId:string, messageId:string, body:string) => request<ChatMessage>(`chats/${chatId}/messages/${messageId}/`, 'PATCH', {body}),
  deleteChatMessage: (chatId:string, messageId:string) => request<void>(`chats/${chatId}/messages/${messageId}/`, 'DELETE'),
  addGroupParticipant: (chatId:string,email:string) => post<ChatThread>(`chats/${chatId}/participants/`,{email}),
  transferGroupOwnership: (chatId:string,userId:string) => post<void>(`chats/${chatId}/ownership/`,{user_id:userId}),
  leaveGroup: (chatId:string) => post<void>(`chats/${chatId}/leave/`,{}),
  removeGroupParticipant: (chatId:string,userId:string) => request<void>(`chats/${chatId}/participants/${userId}/`,'DELETE'),
  renameGroup: (chatId:string,title:string) => request<ChatThread>(`chats/${chatId}/`,'PATCH',{title}),
  renameTeam: (teamId:string,name:string) => request<Team>(`teams/${teamId}/`,'PATCH',{name}),
  renameChannel: (teamId:string,channelId:string,name:string) => request<Channel>(`teams/${teamId}/channels/${channelId}/`,'PATCH',{name}),
  transferTeamOwnership: (teamId:string,userId:string) => post<void>(`teams/${teamId}/ownership/`,{user_id:userId}),
  removeTeamMember: (teamId:string,userId:string) => request<void>(`teams/${teamId}/members/${userId}/`,'DELETE'),
  teams: () => request<Team[]>('teams/'),
  createTeam: (name:string) => post<Team>('teams/', {name}),
  channelNotifications: () => request<ChannelNotice[]>('channel-notifications/'),
  markChannelRead: (channelId:string, messageId:string) => post<{last_read_at:string}>(`channels/${channelId}/read/`, {message_id:messageId}),
  channels: (teamId:string) => request<Channel[]>(`teams/${teamId}/channels/`),
  createChannel: (teamId:string, name:string, isPrivate=false) => post<Channel>(`teams/${teamId}/channels/`, {name,is_private:isPrivate}),
  privateChannelMembers: (id:string) => request<Array<Pick<Person,'id'|'email'|'full_name'|'job_title'>>>(`channels/${id}/members/`),
  addPrivateChannelMember: (id:string,email:string) => post<{id:string}>(`channels/${id}/members/`,{email}),
  removePrivateChannelMember: (id:string,userId:string) => request<void>(`channels/${id}/members/${userId}/`,'DELETE'),
  teamMembers: (teamId:string) => request<Array<{user:Person;role:string}>>(`teams/${teamId}/members/`),
  addTeamMember: (teamId:string,email:string) => post(`teams/${teamId}/members/`,{email}),
  messages: (channelId:string) => request<Message[]>(`channels/${channelId}/messages/`),
  channelMessagePage: (channelId:string, cursor?:ChannelMessageCursor|null) => {
    const query = new URLSearchParams({page:'1'});
    if (cursor) {
      query.set('before',cursor.before);
      query.set('before_id',cursor.before_id);
    }
    return request<ChannelMessagePage>(`channels/${channelId}/messages/?${query.toString()}`);
  },
  sendMessage: (channelId:string,body:string,replyTo?:string|null) => post<Message>(`channels/${channelId}/messages/`,{body,...(replyTo?{reply_to_id:replyTo}:{})}),
  editChannelMessage: (channelId:string,messageId:string,body:string) => request<Message>(`channels/${channelId}/messages/${messageId}/`, 'PATCH', {body}),
  deleteChannelMessage: (channelId:string,messageId:string) => request<void>(`channels/${channelId}/messages/${messageId}/`, 'DELETE'),
};


export interface MeetingActionItem {id:string;title:string;assignee_id:string|null;due_date:string|null;done:boolean}
export interface MeetingRecord {
  is_chat_call?:boolean;
  id:string;title:string;agenda:string;starts_at:string;ends_at:string;time_zone:string;meeting_url:string;
  notes:string;call_ended:boolean;organizer_in_call:boolean;cancelled:boolean;revision:number;organizer:Pick<Person,'id'|'full_name'|'email'|'job_title'|'avatar_url'|'workspace_role'|'hod_department'>;
  channel:{id:string;name:string;team_id:string;team_name:string}|null;
  my_response:'pending'|'accepted'|'tentative'|'declined';
  attendees:Array<{user:Pick<Person,'id'|'full_name'|'email'|'job_title'|'avatar_url'|'workspace_role'|'hod_department'>;response:MeetingRecord['my_response'];skip_reason?:string}>;
  attendance?:Array<{user:Pick<Person,'id'|'full_name'|'email'|'job_title'|'avatar_url'|'workspace_role'|'hod_department'>;response:MeetingRecord['my_response'];joined_at:string|null;skip_reason:string}>|null;
  action_items:MeetingActionItem[];
}
export interface MeetingPayload {
  title:string;agenda:string;starts_at:string;ends_at:string;time_zone:string;
  attendee_ids:string[];channel_id:string|null;invite_channel:boolean;notes?:string;revision?:number;
}
export interface MeetingNotice {id:string;title:string;starts_at:string;kind:string;read?:boolean;created_at?:string}
export interface WorkspaceFileNotice {id:string;name:string;uploaded_by:Pick<Person,'full_name'|'avatar_url'|'job_title'|'workspace_role'|'hod_department'>;created_at:string;read:boolean}
export interface ChatVideoCall {
  id:string;chat_id:string;caller:string;caller_id:string;title:string;started_at:string;ended_at:string|null;duration_seconds?:number|null;
  state:'ringing'|'connected'|'completed'|'declined'|'missed';response:'pending'|'accepted'|'declined'|'tentative';
  meeting?:MeetingRecord;
}
export const chatCallsApi = {
  start:(chatId:string)=>post<ChatVideoCall>(`chats/${chatId}/calls/`,{}),
  history:(chatId:string)=>request<{results:ChatVideoCall[]}>(`chats/${chatId}/calls/`),
  incoming:()=>request<{results:ChatVideoCall[]}>('chats/calls/incoming/'),
  detail:(id:string)=>request<ChatVideoCall>(`chats/calls/${id}/`),
  respond:(id:string,action:'accept'|'decline'|'end')=>post<ChatVideoCall>(`chats/calls/${id}/`,{action}),
  inviteCandidates:(id:string)=>request<{people:ChatSearchPerson[]}>(`chats/calls/${id}/participants/`,'GET',undefined,'no-store'),
  invite:(id:string,user_ids:string[])=>post<{invited_ids:string[]}>(`chats/calls/${id}/participants/`,{user_ids}),
};
export const meetingsApi = {
  list:(from:string,to:string,channelId?:string)=>request<{results:MeetingRecord[];limit:number}>(`meetings/?${new URLSearchParams({from,to,...(channelId?{channel_id:channelId}:{})})}`),
  detail:(id:string)=>request<MeetingRecord>(`meetings/${id}/`),
  create:(data:MeetingPayload)=>post<MeetingRecord>('meetings/',data),
  update:(id:string,data:MeetingPayload)=>request<MeetingRecord>(`meetings/${id}/`,'PATCH',data),
  remove:(id:string,revision:number)=>request<{status:string}>(`meetings/${id}/`,'DELETE',{revision}),
  cancel:(id:string,revision:number)=>post<MeetingRecord>(`meetings/${id}/cancel/`,{revision}),
  rsvp:(id:string,response:string,reason='')=>post<MeetingRecord>(`meetings/${id}/rsvp/`,{response,...(reason?{reason}:{})}),
  notifications:()=>request<{results:MeetingNotice[]}>('meetings/notifications/'),
  notificationHistory:()=>request<{results:MeetingNotice[]}>('meetings/notifications/?history=1'),
  read:(id:string)=>post<{status:string}>(`meetings/${id}/read/`,{}),
  addAction:(id:string,data:{title:string;assignee_id:string|null;due_date:string|null})=>post<MeetingRecord>(`meetings/${id}/actions/`,data),
  completeAction:(id:string,item:string,done:boolean)=>request<MeetingRecord>(`meetings/${id}/actions/${item}/`,'PATCH',{done}),
};

export interface CallConfig {rtc:RTCConfiguration;websocket_path:string;max_peers:number|null;relay_configured:boolean;translation_enabled:boolean}
export const callsApi = {
  translate:(id:string,data:{text:string;source:string;target:string})=>post<{text:string}>(`meetings/${id}/call/translate/`,data),
  config:(id:string)=>request<CallConfig>(`meetings/${id}/call/`),
  end:(id:string)=>post<{status:string}>(`meetings/${id}/call/end/`,{}),
};


export const hodApi={
  access:(id:string)=>request<HodAccess>(`departments/${id}/hod/`,'GET',undefined,'no-store'),
  configure:(id:string,member_id:string|null,modules:HodModule[])=>request<HodAccess>(`departments/${id}/hod/`,'PATCH',{member_id,modules}),
  overview:()=>request<HodInfo>('hod/overview/','GET',undefined,'no-store'),
  updateModules:(id:string,modules:Partial<Record<HodModule,boolean>>)=>request<HodEmployee>(`hod/employees/${id}/modules/`,'PATCH',{modules}),
  employees:()=>request<{results:HodEmployee[]}>('hod/employees/','GET',undefined,'no-store'),
  updateEmployee:(id:string,job_title:string,position_rank:number)=>request<HodEmployee>(`hod/employees/${id}/`,'PATCH',{job_title,position_rank}),
  suspendEmployee:(id:string,suspended_until:string|null,suspension_reason='')=>request<HodEmployee>(`hod/employees/${id}/`,'PATCH',{suspended_until,suspension_reason}),
  removeEmployee:(id:string)=>request<void>(`hod/employees/${id}/remove/`,'DELETE'),
  tasks:()=>request<{results:HodTask[];employees:HodEmployee[]}>('hod/tasks/','GET',undefined,'no-store'),
  createTask:(data:{title:string;description?:string;assignee_id:string;priority?:HodTask['priority'];due_date?:string|null})=>post<HodTask>('hod/tasks/',data),
  updateTask:(id:string,data:Partial<Pick<HodTask,'title'|'description'|'assignee_id'|'priority'|'status'|'due_date'>>)=>request<HodTask>(`hod/tasks/${id}/`,'PATCH',data),
  deleteTask:(id:string)=>request<void>(`hod/tasks/${id}/`,'DELETE'),
  reports:()=>request<{employees:number;tasks:number;completed:number;in_progress:number;to_do:number}>('hod/reports/','GET',undefined,'no-store'),
  meetings:()=>request<{results:HodMeeting[];employees:HodEmployee[];admins?:HodMeetingAdmin[]}>('hod/meetings/','GET',undefined,'no-store'),
  meetingAdmins:()=>request<{admins:HodMeetingAdmin[]}>('hod/meetings/?invitees_only=1','GET',undefined,'no-store'),
  calendar:()=>request<{results:HodMeeting[]}>('hod/calendar/','GET',undefined,'no-store'),
  createMeeting:(data:HodMeetingInput)=>post<HodMeeting>('hod/meetings/',data),
  updateMeeting:(id:string,data:HodMeetingInput&{revision:number})=>request<HodMeeting>(`hod/meetings/${id}/`,'PATCH',data),
  cancelMeeting:(id:string,revision:number)=>request<HodMeeting>(`hod/meetings/${id}/`,'PATCH',{revision,cancelled:true}),
  deleteMeeting:(id:string)=>request<void>(`hod/meetings/${id}/`,'DELETE'),
  groups:()=>request<{results:HodGroup[];employees:HodEmployee[]}>('hod/groups/','GET',undefined,'no-store'),
  createGroup:(data:Pick<HodGroup,'title'|'member_ids'>)=>post<HodGroup>('hod/groups/',data),
  updateGroup:(id:string,data:Pick<HodGroup,'title'|'member_ids'>)=>request<HodGroup>(`hod/groups/${id}/`,'PATCH',data),
  deleteGroup:(id:string)=>request<void>(`hod/groups/${id}/`,'DELETE'),
  files:()=>request<{results:HodFile[]}>('hod/files/','GET',undefined,'no-store'),
  uploadFile:(file:File)=>{const data=new FormData();data.append('file',file);return request<HodFile>('hod/files/','POST',data);},
  deleteFile:(id:string)=>request<void>(`hod/files/${id}/`,'DELETE'),
  invite:(data:{email:string;full_name:string;job_title:string})=>post<{invitation_sent:boolean;detail:string}>('hod/invitations/',data),
};

