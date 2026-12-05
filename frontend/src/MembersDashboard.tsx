import {useCallback,useEffect,useMemo,useState} from 'react';
import {Building2,Mail,Plus,RefreshCw,Search,ShieldCheck,Trash2,Users} from 'lucide-react';
import {api,type ChatDirectoryData,type Member} from './api';
import RolePicker from './RolePicker';
import './MembersDashboard.css';

interface Props {
  workspaceId:string|null;
  members:Member[];
  currentUserId:string;
  canManage:boolean;
  busyMemberId:string|null;
  onInvite:()=>void;
  onChangeRole:(member:Member,role:'admin'|'member')=>Promise<void>;
  onRemove:(member:Member)=>Promise<void>;
}

function initials(name:string){return name.trim().split(/\s+/).filter(Boolean).slice(0,2).map(part=>part[0]?.toUpperCase()).join('')||'U';}

export default function MembersDashboard({workspaceId,members,currentUserId,canManage,busyMemberId,onInvite,onChangeRole,onRemove}:Props){
  const [directory,setDirectory]=useState<ChatDirectoryData|null>(null);
  const [loading,setLoading]=useState(true);
  const [error,setError]=useState('');
  const [query,setQuery]=useState('');
  const [roleFilter,setRoleFilter]=useState('all');
  const load=useCallback(async()=>{
    if(!workspaceId){setDirectory(null);setLoading(false);return;}
    setLoading(true);setError('');
    try{setDirectory(await api.chatDirectory());}
    catch(e){setError(e instanceof Error?e.message:'Could not load workspace members.');}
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
  const rows=useMemo(()=>members.filter(member=>{
    const text=`${member.user.full_name} ${member.user.email}`.toLowerCase();
    return (!query.trim()||text.includes(query.trim().toLowerCase()))&&(roleFilter==='all'||member.role===roleFilter);
  }).sort((a,b)=>a.user.full_name.localeCompare(b.user.full_name)),[members,query,roleFilter]);
  const adminCount=members.filter(member=>member.role==='admin').length;
  const teamAssignments=(directory?.teams||[]).reduce((total,team)=>total+team.members.length,0);
  return <section className="members-dashboard">
    <header className="members-dashboard-heading">
      <div><div className="members-dashboard-eyebrow">WORKSPACE / TEAM MANAGEMENT</div><h1>Employees</h1><p>Manage employee access, designations, departments, and team assignments.</p></div>
      <div className="members-dashboard-actions"><button type="button" className="members-refresh-button" onClick={()=>void load()} disabled={loading}><RefreshCw size={15}/>Refresh</button>{canManage&&<button type="button" className="members-invite-button" onClick={onInvite}><Plus size={16}/>Invite new employee</button>}</div>
    </header>
    {error&&<div className="members-dashboard-error" role="alert">{error}</div>}
    <div className="members-stat-grid">
      <article className="members-stat-card"><span className="members-stat-icon rose"><Users size={20}/></span><div><small>Total employees</small><strong>{loading?'—':members.length}</strong><span>Registered in this workspace</span></div></article>
      <article className="members-stat-card"><span className="members-stat-icon blue"><ShieldCheck size={20}/></span><div><small>Workspace admins</small><strong>{loading?'—':adminCount}</strong><span>Members with admin access</span></div></article>
      <article className="members-stat-card"><span className="members-stat-icon green"><Building2 size={20}/></span><div><small>Team assignments</small><strong>{loading?'—':teamAssignments}</strong><span>Member to team assignments</span></div></article>
    </div>
    <section className="members-directory-card">
      <div className="members-directory-heading"><div><h2>All employees</h2><p>View and manage employees, their designations, departments, and team assignments.</p></div><span>{rows.length} {rows.length===1?'employee':'employees'}</span></div>
      <div className="members-directory-toolbar"><label className="members-search"><Search size={16}/><input aria-label="Search members" placeholder="Search name or email" value={query} onChange={e=>setQuery(e.target.value)}/></label><label className="members-role-filter">Access<select value={roleFilter} onChange={e=>setRoleFilter(e.target.value)}><option value="all">All access</option><option value="admin">Admin</option><option value="member">Employee</option></select></label></div>
      {loading&&!directory?<div className="members-empty">Loading employees…</div>:!directory?<div className="members-empty">Employee information is unavailable. Refresh to try again.</div>:rows.length===0?<div className="members-empty">No employees match your search.</div>:<div className="members-table-wrap"><table className="members-table"><thead><tr><th>Employee</th><th>Workspace access</th><th>Department</th><th>Teams</th><th>Actions</th></tr></thead><tbody>{rows.map(member=>{
        const linked=assignments.get(member.user.id);
        const departments=[...(linked?.departments||[])].map(id=>departmentNames.get(id)).filter((name):name is string=>Boolean(name));
        const teams=[...(linked?.teams||[])].sort((a,b)=>a.localeCompare(b));
        const editable=canManage&&member.user.id!==currentUserId;
        const designation=linked?.jobTitle.trim()||'Designation not set';
        return <tr key={member.id}><td><div className="members-person"><span className="members-avatar">{initials(member.user.full_name)}</span><span><strong>{member.user.full_name}</strong><small><Mail size={12}/>{member.user.email}</small></span></div></td><td><div className="members-role-cell">{editable&&member.role!=='admin'?<RolePicker label={`Access for ${member.user.full_name}`} value="member" disabled={busyMemberId!==null} allowAdmin={false} memberLabel="Employee" onChange={role=>void onChangeRole(member,role)}/>:<span className={'members-role-badge '+(member.role==='admin'?'admin':'member')}>{member.role==='admin'?'Admin':'Employee'}</span>}<small className="members-designation">{designation}</small></div></td><td>{departments.length?<div className="members-tag-list">{departments.map(name=><span className="members-tag department" key={name}>{name}</span>)}</div>:<span className="members-muted">Unassigned</span>}</td><td>{teams.length?<div className="members-tag-list">{teams.map(name=><span className="members-tag" key={name}>{name}</span>)}</div>:<span className="members-muted">No team</span>}</td><td>{editable?<button type="button" className="members-remove-button" disabled={busyMemberId!==null} onClick={()=>void onRemove(member)}><Trash2 size={14}/>{busyMemberId===member.id?'Working…':'Remove'}</button>:<span className="members-muted">—</span>}</td></tr>;
      })}</tbody></table></div>}
    </section>
  </section>;
}
