import {Fragment,useCallback,useEffect,useState,type FormEvent} from 'react';
import {Building2,ChevronDown,MessageCircle,Plus,RefreshCw,Trash2,UserPlus,UserRound,Users} from 'lucide-react';
import {api,type ChatDirectoryData,type DirectoryTeam,type Person} from './api';
import WorkspaceDialog from './WorkspaceDialog';
import './DepartmentDirectoryPanel.css';

export default function DepartmentDirectoryPanel({workspaceId,onOpenChat}:{workspaceId:string|null;currentUser:Person;onOpenChat:(chatId:string)=>void}) {
  const [data,setData]=useState<ChatDirectoryData|null>(null);
  const [loading,setLoading]=useState(true);
  const [working,setWorking]=useState(false);
  const [error,setError]=useState('');
  const [dialog,setDialog]=useState<null|'create'>(null);
  const [departmentName,setDepartmentName]=useState('');
  const [departmentMemberIds,setDepartmentMemberIds]=useState<string[]>([]);
  const [departmentMemberPickerId,setDepartmentMemberPickerId]=useState('');
  const [expanded,setExpanded]=useState<string|null>(null);
  const [addingTeamId,setAddingTeamId]=useState<string|null>(null);
  const [addEmployeeId,setAddEmployeeId]=useState('');
  const load=useCallback(async()=>{
    if(!workspaceId){setData(null);setLoading(false);return;}
    setLoading(true);setError('');
    try{setData(await api.chatDirectory());}
    catch(e){setError(e instanceof Error?e.message:'Could not load departments.');}
    finally{setLoading(false);}
  },[workspaceId]);
  useEffect(()=>{void load();},[load]);
  const rows=(data?.departments||[]).map(department=>{
    const teams=(data?.teams||[]).filter(team=>team.department_id===department.id);
    const employees=data?.members.filter(member=>member.department_id===department.id)||[];
    const employeeIds=new Set([...teams.flatMap(team=>team.members.map(member=>member.user.id)),...employees.map(member=>member.user.id)]);
    return {department,teams,employees,employeeCount:employeeIds.size};
  });
  const unassignedTeams=(data?.teams||[]).filter(team=>!team.department_id);
  const addingTeam=data?.teams.find(team=>team.id===addingTeamId);
  const membersInDepartmentTeams=new Set((data?.teams||[]).filter(team=>team.department_id).flatMap(team=>team.members.map(member=>member.user.id)));
  const unassignedMembers=data?.members.filter(member=>!member.department_id&&!membersInDepartmentTeams.has(member.user.id))||[];
  const availableEmployees=unassignedMembers.filter(member=>!addingTeam?.members.some(existing=>existing.user.id===member.user.id));
  async function openEmployeeChat(email:string){
    if(working)return;
    setWorking(true);setError('');
    try{const thread=await api.startDirectChat(email);onOpenChat(thread.id);}
    catch(e){setError(e instanceof Error?e.message:'Could not open this chat.');}
    finally{setWorking(false);}
  }
  async function addEmployeeToTeam(e:FormEvent){
    e.preventDefault();if(!addingTeamId||!addEmployeeId||working)return;
    setWorking(true);setError('');
    try{await api.addDirectoryTeamMember(addingTeamId,addEmployeeId);setAddingTeamId(null);setAddEmployeeId('');await load();}
    catch(e){setError(e instanceof Error?e.message:'Could not add employee to team.');}
    finally{setWorking(false);}
  }
  const renderTeamCard=(team:DirectoryTeam)=><article className="department-team-card" key={team.id}><div className="department-team-card-heading"><div className="department-team-title"><Users size={15}/><strong>{team.name}</strong><span>{team.members.length} {team.members.length===1?'member':'members'}</span></div>{data?.can_manage&&<button type="button" className="department-add-team-member" title={'Add employee to '+team.name} aria-label={'Add employee to '+team.name} onClick={()=>{setAddingTeamId(team.id);setAddEmployeeId('');setError('');}}><UserPlus size={14}/><span>Add employee</span></button>}</div>{team.members.length>0?<div className="department-team-members">{[...team.members].sort((a,b)=>a.position_rank-b.position_rank||a.user.full_name.localeCompare(b.user.full_name)).map(member=><div className="department-team-member-row" key={member.id}><button type="button" className="department-team-member" aria-label={`Open chat with ${member.user.full_name}`} disabled={working} onClick={()=>void openEmployeeChat(member.user.email)}><span className="department-member-avatar"><UserRound size={14}/></span><span className="department-member-name"><strong>{member.user.full_name}</strong><small>{member.job_title||'Position not set'}</small></span>{member.role==='admin'?<span className="department-member-role admin">Admin</span>:member.is_senior?<span className="department-member-role senior">Senior</span>:null}</button><button type="button" className="department-message-button" aria-label={`Message ${member.user.full_name}`} title={`Message ${member.user.full_name}`} disabled={working} onClick={()=>void openEmployeeChat(member.user.email)}><MessageCircle size={15}/></button></div>)}</div>:<p className="department-no-team-members">No employees are assigned to this team yet.</p>}</article>;
  async function createDepartment(e:FormEvent){
    e.preventDefault();if(!departmentName.trim()||working)return;
    setWorking(true);setError('');
    try{await api.createDepartment(departmentName.trim(),departmentMemberIds);setDepartmentName('');setDepartmentMemberIds([]);setDepartmentMemberPickerId('');setDialog(null);await load();}
    catch(e){setError(e instanceof Error?e.message:'Could not create department.');}
    finally{setWorking(false);}
  }
  async function deleteDepartment(id:string){
    if(working)return;
    setWorking(true);setError('');
    try{await api.deleteDepartment(id);setExpanded(null);await load();}
    catch(e){setError(e instanceof Error?e.message:'Could not delete department.');}
    finally{setWorking(false);}
  }
  return <section className="department-directory-page">
    <header className="department-page-heading">
      <div><div className="eyebrow">YOUR WORKSPACE / ORGANIZATION</div><h1>Departments</h1><p>Organize departments and view their teams and employees.</p></div>
      <div className="department-heading-actions">
        <button type="button" className="outline-button department-refresh" onClick={()=>void load()} disabled={loading}><RefreshCw size={15}/>Refresh</button>
        {data?.can_manage&&<button type="button" className="primary-button" onClick={()=>{setDepartmentName('');setDepartmentMemberIds([]);setDepartmentMemberPickerId('');setError('');setDialog('create');}}><Plus size={16}/>Add department</button>}
      </div>
    </header>
    {error&&<div className="department-page-error" role="alert">{error}</div>}
    <div className="department-stat-grid">
      <article className="department-stat-card"><span className="department-stat-icon red"><Building2 size={19}/></span><div><small>Total departments</small><strong>{loading?'—':rows.length}</strong><span>Registered in this workspace</span></div></article>
      <article className="department-stat-card"><span className="department-stat-icon blue"><Users size={19}/></span><div><small>Total teams</small><strong>{loading?'—':data?.teams.length||0}</strong><span>{unassignedTeams.length} unassigned</span></div></article>
      <article className="department-stat-card"><span className="department-stat-icon green"><Users size={19}/></span><div><small>Workspace employees</small><strong>{loading?'—':data?.members.length||0}</strong><span>Active directory members</span></div></article>
    </div>
    <section className="department-directory-card">
      <div className="department-card-heading"><div><h2>All departments</h2><p>View departments, team assignments, and team members.</p></div><span>{rows.length} {rows.length===1?'department':'departments'}</span></div>
      {loading&&!data?<div className="department-empty-state">Loading departments…</div>:!data?<div className="department-empty-state">Department information is unavailable. Refresh to try again.</div>:rows.length===0?<div className="department-empty-state"><span className="department-empty-icon"><Building2 size={23}/></span><strong>No departments yet</strong><p>Create a department to organize your workspace teams.</p>{data.can_manage&&<button type="button" className="primary-button" onClick={()=>setDialog('create')}><Plus size={16}/>Add department</button>}</div>:<div className="department-table-wrap"><table className="department-table"><thead><tr><th>Department</th><th>Teams</th><th>Employees</th><th>Actions</th></tr></thead><tbody>
        {rows.map(({department,teams,employees,employeeCount})=><Fragment key={department.id}><tr className="department-clickable-row" tabIndex={0} aria-label={`Toggle ${department.name} department details`} aria-expanded={expanded===department.id} onClick={()=>setExpanded(expanded===department.id?null:department.id)} onKeyDown={e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();setExpanded(expanded===department.id?null:department.id);}}}><td><div className="department-name-cell"><span className="department-row-icon"><Building2 size={16}/></span><div><strong>{department.name}</strong><small>Department directory</small></div></div></td><td><span className="department-count-pill">{teams.length} {teams.length===1?'team':'teams'}</span></td><td><span className="department-count-pill muted">{employeeCount} {employeeCount===1?'employee':'employees'}</span></td><td><div className="department-row-actions"><button type="button" className="department-expand-button" aria-expanded={expanded===department.id} onClick={e=>{e.stopPropagation();setExpanded(expanded===department.id?null:department.id);}}><ChevronDown size={15}/><span>{expanded===department.id?'Hide':'View'}</span></button>{data.can_manage&&<button type="button" className="department-delete-button" title={'Delete '+department.name} aria-label={'Delete '+department.name} disabled={working} onClick={e=>{e.stopPropagation();void deleteDepartment(department.id);}}><Trash2 size={15}/></button>}</div></td></tr>
          {expanded===department.id&&<tr className="department-expanded-row" key={department.id+'-details'}><td colSpan={4}><div className="department-expanded-content">{employees.map(member=><article className="department-team-card" key={member.id}><div className="department-team-card-heading"><div className="department-team-title"><UserRound size={15}/><strong>{member.user.full_name}</strong><span>{member.job_title||'Employee'}</span></div><button type="button" className="department-message-button" aria-label={`Message ${member.user.full_name}`} onClick={()=>void openEmployeeChat(member.user.email)}><MessageCircle size={15}/></button></div></article>)}{teams.map(renderTeamCard)}{!employees.length&&!teams.length&&<p className="department-no-teams">No employees or teams are assigned to this department yet.</p>}</div></td></tr>}
        </Fragment>)}
      </tbody></table></div>}
      {data&&unassignedTeams.length>0&&<div className="department-unassigned"><div className="department-unassigned-heading"><div><h3><Users size={16}/>Unassigned teams</h3><p>These teams are not linked to a department.</p></div><span>{unassignedTeams.length}</span></div><div className="department-unassigned-list">{unassignedTeams.map(renderTeamCard)}</div></div>}
    </section>
    {addingTeam&&<WorkspaceDialog title={'Add employee to '+addingTeam.name} busy={working} onClose={()=>setAddingTeamId(null)}>{error&&<p className="department-dialog-error" role="alert">{error}</p>}{availableEmployees.length?<form className="department-dialog-form" onSubmit={addEmployeeToTeam}><label>Employee<select autoFocus required value={addEmployeeId} onChange={e=>setAddEmployeeId(e.target.value)}><option value="">Select employee</option>{availableEmployees.slice().sort((a,b)=>a.position_rank-b.position_rank||a.user.full_name.localeCompare(b.user.full_name)).map(member=><option value={member.user.id} key={member.id}>{member.user.full_name} — {member.job_title||'Position not set'}</option>)}</select></label><p className="department-add-member-hint">Only employees who are not assigned to a department are listed.</p><div className="department-dialog-actions"><button type="button" className="outline-button" onClick={()=>setAddingTeamId(null)}>Cancel</button><button type="submit" className="primary-button" disabled={working||!addEmployeeId}><UserPlus size={15}/>Add employee</button></div></form>:<div className="department-empty-state"><p>No unassigned employees are available to add.</p><button type="button" className="outline-button" onClick={()=>setAddingTeamId(null)}>Close</button></div>}</WorkspaceDialog>}
    {dialog==='create'&&<WorkspaceDialog title="Add department" busy={working} onClose={()=>setDialog(null)}>{error&&<p className="department-dialog-error" role="alert">{error}</p>}<form className="department-dialog-form" onSubmit={createDepartment}><label>Department name<input autoFocus required maxLength={120} value={departmentName} onChange={e=>setDepartmentName(e.target.value)} placeholder="e.g. Engineering"/></label><label>Members without a department{unassignedMembers.length?<select className="department-member-select" value={departmentMemberPickerId} onChange={e=>{const id=e.target.value;if(id&&!departmentMemberIds.includes(id))setDepartmentMemberIds(current=>[...current,id]);setDepartmentMemberPickerId('');}}><option value="">Select employee</option>{unassignedMembers.filter(member=>!departmentMemberIds.includes(member.user.id)).map(member=><option key={member.id} value={member.user.id}>{member.user.full_name} — {member.job_title||'Position not set'}</option>)}</select>:<span className="department-no-unassigned-members">All workspace members are already assigned to a department.</span>}</label>{departmentMemberIds.length>0&&<div className="department-selected-members" aria-label="Selected department members">{departmentMemberIds.map(id=>{const member=unassignedMembers.find(row=>row.user.id===id);return member?<div className="department-selected-member" key={id}><span>{member.user.full_name}</span><button type="button" aria-label={'Remove '+member.user.full_name} onClick={()=>setDepartmentMemberIds(current=>current.filter(selected=>selected!==id))}>Remove</button></div>:null})}</div>}<div className="department-dialog-actions"><button type="button" className="outline-button" onClick={()=>setDialog(null)}>Cancel</button><button type="submit" className="primary-button" disabled={working||!departmentName.trim()}><Plus size={15}/>Create department</button></div></form></WorkspaceDialog>}
  </section>;
}
