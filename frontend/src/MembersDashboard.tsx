import {EmployeePhoto,EmployeeMeta} from './EmployeeIdentity';
import {useWorkspaceLiveRefresh} from './useWorkspaceLiveRefresh';
import {useCallback,useEffect,useMemo,useRef,useState,type FormEvent} from 'react';
import {Building2,Eye,KeyRound,Mail,Pause,Play,Plus,RefreshCw,Search,ShieldCheck,Trash2,Users,Pencil,X} from 'lucide-react';
import {api,type ChatDirectoryData,type Member} from './api';
import './MembersDashboard.css';
import HodTitle from './HodTitle';

interface UpdateInput {job_title?:string;department_id?:string|null;suspended_until?:string|null;suspension_reason?:string}
interface Props {
  workspaceId:string|null;
  members:Member[];
  currentUserId:string;
  canManage:boolean;
  busyMemberId:string|null;
  onInvite:()=>void;
  onChangeRole:(member:Member,role:'admin'|'member')=>Promise<void>;
  onUpdate:(member:Member,data:UpdateInput)=>Promise<void>;
  onResetPassword:(member:Member)=>Promise<void>;
  onRemove:(member:Member)=>Promise<void>;
}
type EmployeeModal={kind:'edit'|'details'|'suspend';member:Member}|null;
type AccessFilter='all'|'admin'|'member'|'hod';

function isSuspended(member:Member){return Boolean(member.suspended_until&&new Date(member.suspended_until).getTime()>Date.now());}
function dateTime(value?:string|null){return value?new Date(value).toLocaleString([], {dateStyle:'medium',timeStyle:'short'}):'—';}

export default function MembersDashboard({workspaceId,members,currentUserId,canManage,busyMemberId,onInvite,onUpdate,onResetPassword,onRemove}:Props){
  const [directory,setDirectory]=useState<ChatDirectoryData|null>(null);
  const [loading,setLoading]=useState(true);
  const [error,setError]=useState('');
  const [query,setQuery]=useState('');
  const [roleFilter,setRoleFilter]=useState<AccessFilter>('all');
  const [modal,setModal]=useState<EmployeeModal>(null);
  const [jobTitle,setJobTitle]=useState('');
  const [departmentId,setDepartmentId]=useState('');
  const [suspensionDays,setSuspensionDays]=useState('7');
  const [suspensionReason,setSuspensionReason]=useState('');
  const liveScope=useRef(workspaceId);liveScope.current=workspaceId;
  useWorkspaceLiveRefresh(async()=>{
    if(!workspaceId)return;
    const rows=await api.chatDirectory();
    if(liveScope.current===workspaceId)setDirectory(old=>JSON.stringify(old)===JSON.stringify(rows)?old:rows);
  },Boolean(workspaceId));
  const load=useCallback(async()=>{
    if(!workspaceId){setDirectory(null);setLoading(false);return;}
    setLoading(true);setError('');
    try{setDirectory(await api.chatDirectory());}
    catch(e){setError(e instanceof Error?e.message:'Could not load workspace employees.');}
    finally{setLoading(false);}
  },[workspaceId]);
  useEffect(()=>{void load();},[load,members]);
  const departmentNames=new Map((directory?.departments||[]).map(row=>[row.id,row.name]));
  const assignments=useMemo(()=>{
    const map=new Map<string,{teams:Set<string>;departments:Set<string>;jobTitle:string}>();
    for(const member of directory?.members||[])map.set(member.user.id,{teams:new Set(),departments:new Set(member.department_id?[member.department_id]:[]),jobTitle:member.job_title||''});
    for(const team of directory?.teams||[])for(const member of team.members){
      const row=map.get(member.user.id);if(!row)continue;
      row.teams.add(team.name);if(team.department_id)row.departments.add(team.department_id);
    }
    return map;
  },[directory]);
  const hodDepartments=useMemo(()=>new Map((directory?.members||[]).map(member=>[member.id,member.user.hod_department])),[directory]);
  const hodDepartmentFor=(member:Member)=>(hodDepartments.get(member.id)??member.user.hod_department??'').trim();
  const accessFor=(member:Member)=>member.role==='admin'?'admin':hodDepartmentFor(member)?'hod':'member';
  const rows=members.filter(member=>{
    const text=`${member.user.full_name} ${member.user.email}`.toLowerCase();
    return (!query.trim()||text.includes(query.trim().toLowerCase()))&&(roleFilter==='all'||accessFor(member)===roleFilter);
  }).sort((a,b)=>a.user.full_name.localeCompare(b.user.full_name));
  const adminCount=members.filter(member=>member.role==='admin').length;
  const teamAssignments=(directory?.teams||[]).reduce((total,team)=>total+team.members.length,0);
  function openEdit(member:Member){setJobTitle(member.job_title||'');setDepartmentId(member.department_id||'');setModal({kind:'edit',member});setError('');}
  async function saveEdit(event:FormEvent<HTMLFormElement>){
    event.preventDefault();if(!modal||modal.kind!=='edit')return;
    try{await onUpdate(modal.member,{job_title:jobTitle.trim(),department_id:departmentId||null});setModal(null);setError('');}
    catch(e){setError(e instanceof Error?e.message:'Could not update employee details.');}
  }
  async function suspendEmployee(event:FormEvent<HTMLFormElement>){
    event.preventDefault();if(!modal||modal.kind!=='suspend')return;
    const until=new Date(Date.now()+Number(suspensionDays)*24*60*60*1000).toISOString();
    try{await onUpdate(modal.member,{suspended_until:until,suspension_reason:suspensionReason.trim()});setModal(null);setError('');}
    catch(e){setError(e instanceof Error?e.message:'Could not deactivate employee.');}
  }
  async function reactivate(member:Member){
    if(!window.confirm(`Reactivate ${member.user.full_name} now?`))return;
    try{await onUpdate(member,{suspended_until:null,suspension_reason:''});setError('');}
    catch(e){setError(e instanceof Error?e.message:'Could not reactivate employee.');}
  }
  return <section className="members-dashboard">
    <header className="members-dashboard-heading">
      <div><div className="members-dashboard-eyebrow">WORKSPACE / TEAM MANAGEMENT</div><h1>Employees</h1><p>Manage employee access, designations, departments, and team assignments.</p></div>
      <div className="members-dashboard-actions"><button type="button" className="members-refresh-button" onClick={()=>void load()} disabled={loading}><RefreshCw size={15}/>Refresh</button>{canManage&&<button type="button" className="members-invite-button" onClick={onInvite}><Plus size={16}/>Invite new employee</button>}</div>
    </header>
    {error&&<div className="members-dashboard-error" role="alert">{error}<button type="button" aria-label="Dismiss error" onClick={()=>setError('')}><X size={14}/></button></div>}
    <div className="members-stat-grid">
      <article className="members-stat-card"><span className="members-stat-icon rose"><Users size={20}/></span><div><small>Total employees</small><strong>{loading?'—':members.length}</strong><span>Registered in this workspace</span></div></article>
      <article className="members-stat-card"><span className="members-stat-icon blue"><ShieldCheck size={20}/></span><div><small>Workspace admins</small><strong>{loading?'—':adminCount}</strong><span>Employees with admin access</span></div></article>
      <article className="members-stat-card"><span className="members-stat-icon green"><Building2 size={20}/></span><div><small>Team assignments</small><strong>{loading?'—':teamAssignments}</strong><span>Employee to team assignments</span></div></article>
    </div>
    <section className="members-directory-card">
      <div className="members-directory-heading"><div><h2>All employees</h2><p>View and manage employees, their designations, departments, and team assignments.</p></div><span>{rows.length} {rows.length===1?'employee':'employees'}</span></div>
      <div className="members-directory-toolbar"><label className="members-search"><Search size={16}/><input aria-label="Search employees" placeholder="Search name or email" value={query} onChange={e=>setQuery(e.target.value)}/></label><label className="members-role-filter">Access<select aria-label="Filter employees by access" value={roleFilter} onChange={e=>setRoleFilter(e.target.value as AccessFilter)}><option value="all">All access</option><option value="admin">Admin</option><option value="hod">HOD</option><option value="member">Employee</option></select></label></div>
      {loading&&!directory?<div className="members-empty">Loading employees…</div>:!directory?<div className="members-empty">Employee information is unavailable. Refresh to try again.</div>:rows.length===0?<div className="members-empty">No employees match your search.</div>:<div className="members-table-wrap"><table className="members-table" role="table" aria-label="Workspace employees"><thead role="rowgroup"><tr role="row"><th scope="col">Employee</th><th scope="col">Workspace access</th><th scope="col">Department</th><th scope="col">Teams</th><th scope="col">Actions</th></tr></thead><tbody role="rowgroup">{rows.map(member=>{
        const linked=assignments.get(member.user.id);
        const departments=[...(linked?.departments||[])].map(id=>departmentNames.get(id)).filter((name):name is string=>Boolean(name));
        const teams=[...(linked?.teams||[])].sort((a,b)=>a.localeCompare(b));
        const editable=canManage&&member.user.id!==currentUserId;
        const suspended=isSuspended(member);
        const hodDepartment=hodDepartmentFor(member);
        const designation=linked?.jobTitle.trim()||member.job_title?.trim()||(member.role==='admin'?'Admin':'Designation not set');
        return <tr role="row" key={member.id} className={suspended?'member-suspended-row':''}><td role="cell" className="members-identity-cell"><div className="members-person"><EmployeePhoto className="members-avatar" person={member.user}/><span><span className="members-person-name-line"><strong>{member.user.full_name}</strong><HodTitle person={{hod_department:hodDepartment}}/><small className="members-designation-inline">{designation}</small></span><small><Mail size={12}/>{member.user.email}</small>{suspended&&<span className="members-status-badge suspended">Temporarily inactive</span>}</span></div></td><td role="cell" data-label="Access"><span className="members-cell-label" aria-hidden="true">Access</span><span className={'members-role-badge '+(member.role==='admin'?'admin':hodDepartment?'hod':'member')}>{member.role==='admin'?'Admin':hodDepartment?'HOD':'Employee'}</span></td><td role="cell" data-label="Department"><span className="members-cell-label" aria-hidden="true">Department</span>{departments.length?<div className="members-tag-list">{departments.map(name=><span className="members-tag department" key={name}>{name}</span>)}</div>:<span className="members-muted">Unassigned</span>}</td><td role="cell" data-label="Teams"><span className="members-cell-label" aria-hidden="true">Teams</span>{teams.length?<div className="members-tag-list">{teams.map(name=><span className="members-tag" key={name}>{name}</span>)}</div>:<span className="members-muted">No team</span>}</td><td role="cell" data-label="Actions"><span className="members-cell-label" aria-hidden="true">Actions</span><div className="members-action-group">{editable&&<><button type="button" className="members-icon-action" aria-label={`Edit ${member.user.full_name}`} title="Edit employee" disabled={busyMemberId!==null} onClick={()=>openEdit(member)}><Pencil size={14}/></button><button type="button" className="members-icon-action" aria-label={`View ${member.user.full_name} details`} title="View details" onClick={()=>setModal({kind:'details',member})}><Eye size={15}/></button>{member.role==='member'&&(suspended?<button type="button" className="members-icon-action reactivate" aria-label={`Reactivate ${member.user.full_name}`} title="Reactivate employee" disabled={busyMemberId!==null} onClick={()=>void reactivate(member)}><Play size={14}/></button>:<button type="button" className="members-icon-action deactivate" aria-label={`Temporarily deactivate ${member.user.full_name}`} title="Temporarily deactivate" disabled={busyMemberId!==null} onClick={()=>{setSuspensionDays('7');setSuspensionReason('');setModal({kind:'suspend',member});}}><Pause size={14}/></button>)}<button type="button" className="members-remove-button" disabled={busyMemberId!==null} onClick={()=>void onRemove(member)}><Trash2 size={14}/>{busyMemberId===member.id?'Working…':'Remove'}</button></>}</div></td></tr>;
      })}</tbody></table></div>}
    </section>
    {modal&&<div className="members-modal-backdrop" onMouseDown={event=>{if(event.target===event.currentTarget)setModal(null);}}>
      <section className="members-modal" role="dialog" aria-modal="true" aria-labelledby="members-modal-title">
        <header className="members-modal-heading"><div><div className="members-dashboard-eyebrow">EMPLOYEE MANAGEMENT</div><h2 id="members-modal-title">{modal.kind==='edit'?'Edit employee':modal.kind==='details'?'Employee details':'Temporarily deactivate employee'}</h2></div><button type="button" className="members-modal-close" aria-label="Close dialog" onClick={()=>setModal(null)}><X size={18}/></button></header>
        {modal.kind==='edit'&&<form className="members-modal-body" onSubmit={event=>void saveEdit(event)}><label>Employee<input value={modal.member.user.full_name} readOnly/></label><label>Work email<input value={modal.member.user.email} readOnly/></label><label>Designation<input maxLength={100} placeholder="e.g. Analyst" value={jobTitle} onChange={event=>setJobTitle(event.target.value)}/></label><label>Department<select value={departmentId} onChange={event=>setDepartmentId(event.target.value)}><option value="">Unassigned</option>{(directory?.departments||[]).map(department=><option key={department.id} value={department.id}>{department.name}</option>)}</select></label><div className="members-modal-actions"><button type="button" className="members-modal-cancel" onClick={()=>setModal(null)}>Cancel</button><button type="submit" className="members-modal-save" disabled={busyMemberId!==null}>{busyMemberId===modal.member.id?'Saving…':'Save changes'}</button></div></form>}
        {modal.kind==='details'&&(()=>{const employee=modal.member;const linked=assignments.get(employee.user.id);const departments=[...(linked?.departments||[])].map(id=>departmentNames.get(id)).filter((name):name is string=>Boolean(name));const teams=[...(linked?.teams||[])].sort((a,b)=>a.localeCompare(b));const suspended=isSuspended(employee);return <div className="members-modal-body members-details-body"><div className="members-details-person"><EmployeePhoto className="members-avatar" person={employee.user}/><div><strong>{employee.user.full_name}<HodTitle person={{hod_department:hodDepartmentFor(employee)}}/></strong><EmployeeMeta person={{...employee.user,job_title:linked?.jobTitle||employee.job_title||employee.user.job_title}} role={employee.user.workspace_role||employee.role}/><small>{employee.user.email}</small></div></div><dl><div><dt>Workspace access</dt><dd>{accessFor(employee)==='admin'?'Admin':accessFor(employee)==='hod'?'HOD':'Employee'}</dd></div><div><dt>Designation</dt><dd>{linked?.jobTitle||employee.job_title||'Not set'}</dd></div><div><dt>Department</dt><dd>{departments.join(', ')||'Unassigned'}</dd></div><div><dt>Teams</dt><dd>{teams.join(', ')||'No team assigned'}</dd></div><div><dt>Joined workspace</dt><dd>{dateTime(employee.joined_at)}</dd></div><div><dt>Status</dt><dd><span className={'members-status-badge '+(suspended?'suspended':'active')}>{suspended?'Temporarily inactive':'Active'}</span></dd></div>{suspended&&<><div><dt>Reactivates</dt><dd>{dateTime(employee.suspended_until)}</dd></div><div><dt>Reason</dt><dd>{employee.suspension_reason||'Not provided'}</dd></div></>}</dl><div className="members-modal-actions"><button type="button" className="members-modal-save" onClick={()=>openEdit(employee)}>Edit employee</button>{employee.role==='member'&&<button type="button" className="members-modal-save" onClick={()=>void onResetPassword(employee)}><KeyRound size={14}/>Send password reset</button>}</div></div>;})()}
        {modal.kind==='suspend'&&<form className="members-modal-body" onSubmit={event=>void suspendEmployee(event)}><div className="members-suspension-notice">{modal.member.user.full_name} will lose access to this workspace for the selected period. Their account and data will remain intact.</div><label>Deactivate for<select value={suspensionDays} onChange={event=>setSuspensionDays(event.target.value)}><option value="1">1 day</option><option value="3">3 days</option><option value="7">7 days</option><option value="14">14 days</option><option value="30">30 days</option></select></label><label>Reason (optional)<textarea rows={3} maxLength={500} value={suspensionReason} onChange={event=>setSuspensionReason(event.target.value)} placeholder="Add a note for the workspace record"/></label><p className="members-suspension-note">Access will restore automatically after {suspensionDays} {Number(suspensionDays)===1?'day':'days'}. You can also reactivate the employee earlier.</p><div className="members-modal-actions"><button type="button" className="members-modal-cancel" onClick={()=>setModal(null)}>Cancel</button><button type="submit" className="members-modal-save warning" disabled={busyMemberId!==null}>{busyMemberId===modal.member.id?'Saving…':'Deactivate employee'}</button></div></form>}
      </section>
    </div>}
  </section>;
}
