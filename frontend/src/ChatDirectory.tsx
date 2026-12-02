import {useEffect,useRef,useState,type FormEvent} from 'react';
import {Building2,ChevronRight,MessageCircle,Plus,RefreshCw,UserPlus,Settings2,Trash2,Users} from 'lucide-react';
import {api,type ChatDirectoryData,type DirectoryMember} from './api';
import WorkspaceDialog from './WorkspaceDialog';
import './OrganizationWork.css';

function EmployeePosition({member,busy,onSave}:{member:DirectoryMember;busy:boolean;onSave:(values:{job_title:string;position_rank:number;role:'admin'|'member';is_senior:boolean})=>void}) {
  const [title,setTitle]=useState(member.job_title),[rank,setRank]=useState(member.position_rank),[role,setRole]=useState<'admin'|'senior'|'employee'>(member.role==='admin'?'admin':member.is_senior?'senior':'employee');
  return <form className="org-work-form" onSubmit={e=>{e.preventDefault();onSave({job_title:title,position_rank:rank,role:role==='admin'?'admin':'member',is_senior:role==='senior'});}}>
    <label>Position title<input value={title} maxLength={100} placeholder="e.g. Project Manager" onChange={e=>setTitle(e.target.value)}/></label>
    <label>Position order (1 is highest)<input type="number" min={1} max={10000} required value={rank} onChange={e=>setRank(Number(e.target.value))}/></label>
    <label>Employee role<select value={role} onChange={e=>setRole(e.target.value as 'admin'|'senior'|'employee')}><option value="employee">Employee</option><option value="senior">Senior</option><option value="admin">Admin</option></select></label>
    <p className="org-work-hint">{role==='admin'?'Admins can manage workspace settings, members, teams, and departments.':role==='senior'?'Seniors can create project groups and assign tasks.':'Employees have standard workspace access.'}</p>
    <button className="primary-button" disabled={busy}>Save employee position</button>
  </form>;
}

export default function ChatDirectory({data,loading,onReload,onStartChat,busy=false,currentUserId,workspaceId}:{data:ChatDirectoryData|null;loading:boolean;onReload:()=>void;onStartChat:(email:string)=>void;busy?:boolean;currentUserId:string;workspaceId?:string|null}) {
  const [department,setDepartment]=useState<string|null>(null),[team,setTeam]=useState<string|null>(null),[editing,setEditing]=useState(false),[createDialog,setCreateDialog]=useState<null|'department'|'team'|'delete-department'|'delete-team'>(null),[createMenuOpen,setCreateMenuOpen]=useState(false),[addEmployeeTeamId,setAddEmployeeTeamId]=useState<string|null>(null),[addEmployeeId,setAddEmployeeId]=useState(''),[addPositionTitle,setAddPositionTitle]=useState(''),[addPositionRank,setAddPositionRank]=useState(100),[addEmployeeRole,setAddEmployeeRole]=useState<'admin'|'senior'|'employee'>('employee');
  const createMenuRef=useRef<HTMLDivElement>(null);
  const [name,setName]=useState(''),[teamId,setTeamId]=useState(''),[departmentId,setDepartmentId]=useState(''),[departmentDeleteId,setDepartmentDeleteId]=useState(''),[deleteConfirmName,setDeleteConfirmName]=useState(''),[memberId,setMemberId]=useState('');
  const [teamName,setTeamName]=useState(''),[personId,setPersonId]=useState(''),[saving,setSaving]=useState(false),[error,setError]=useState('');
  async function save(action:()=>Promise<unknown>) {setSaving(true);setError('');try{await action();onReload();}catch(e){setError(e instanceof Error?e.message:'Could not save directory');}finally{setSaving(false);}}
  useEffect(()=>{
    if(!createMenuOpen)return;
    function outside(event:PointerEvent){if(!createMenuRef.current?.contains(event.target as Node))setCreateMenuOpen(false);}
    function escape(event:KeyboardEvent){if(event.key==='Escape')setCreateMenuOpen(false);}
    document.addEventListener('pointerdown',outside);document.addEventListener('keydown',escape);
    return()=>{document.removeEventListener('pointerdown',outside);document.removeEventListener('keydown',escape);};
  },[createMenuOpen]);
  const departments=[...(data?.departments||[]),{id:'unassigned',name:'Teams'}];
  const employee=data?.members.find(row=>row.id===memberId);
  return <div className="org-directory">
    <div className="org-directory-heading">
      <p>Choose a department or team to find a colleague.</p>
      <button type="button" className="icon-button" aria-label="Refresh departments" title="Refresh departments" onClick={onReload}>
        <RefreshCw size={15}/>
      </button>
      {data?.can_manage&&<div className="org-directory-create-control" ref={createMenuRef}>
        <button className="icon-button" type="button" aria-label="Create department or team" title="Create department or team" aria-expanded={createMenuOpen} onClick={()=>setCreateMenuOpen(value=>!value)}><Plus size={17}/></button>
        {createMenuOpen&&<div className="org-directory-create-menu" role="menu">
          <button type="button" role="menuitem" onClick={()=>{setName('');setError('');setCreateMenuOpen(false);setCreateDialog('department');}}><Building2 size={15}/>Create department</button>
          <button type="button" role="menuitem" onClick={()=>{setTeamName('');setDepartmentId('');setError('');setCreateMenuOpen(false);setCreateDialog('team');}}><Users size={15}/>Create team</button>
          <div className="org-directory-create-divider"/>
          <button type="button" role="menuitem" onClick={()=>{setDepartmentDeleteId('');setDeleteConfirmName('');setError('');setCreateMenuOpen(false);setCreateDialog('delete-department');}}><Trash2 size={15}/>Delete department</button>
          <button type="button" role="menuitem" onClick={()=>{setTeamId('');setDeleteConfirmName('');setError('');setCreateMenuOpen(false);setCreateDialog('delete-team');}}><Trash2 size={15}/>Delete team</button>
          <div className="org-directory-create-divider"/>
          <button type="button" role="menuitem" onClick={()=>{setCreateMenuOpen(false);setEditing(true);}}><Settings2 size={15}/>Manage directory</button>
        </div>}
      </div>}
    </div>
    {loading&&!data?<p className="org-work-hint" role="status">Loading departments…</p>:!data?<p className="org-work-hint">Department directory is unavailable. Refresh to try again.</p>:<>
      {departments.filter(row=>row.id!=='unassigned'||data.teams.some(item=>!item.department_id)).map(row=>{
        const teams=data.teams.filter(item=>(item.department_id||'unassigned')===row.id),open=department===row.id;
        return <div key={row.id}><button className="org-directory-department" type="button" aria-expanded={open} onClick={()=>{setDepartment(open?null:row.id);setTeam(null);}}><Building2 size={16}/><span>{row.name}</span><small>{teams.length}</small><ChevronRight size={15} className={open?'expanded':''}/></button>
          {open&&<div className="org-directory-teams">{teams.length===0&&<p className="org-work-hint">No teams in this department yet.</p>}{teams.map(item=><div key={item.id}>
            <div className="org-directory-team-row"><button className="org-directory-team" type="button" aria-expanded={team===item.id} onClick={()=>setTeam(team===item.id?null:item.id)}><Users size={15}/><span>{item.name}</span><small>{item.members.length}</small></button>{data.can_manage&&<button type="button" className="org-directory-add-employee" title={`Add employee to ${item.name}`} aria-label={`Add employee to ${item.name}`} onClick={()=>{setAddEmployeeTeamId(item.id);setAddEmployeeId('');setAddPositionTitle('');setAddPositionRank(100);setAddEmployeeRole('employee');setError('');}}><UserPlus size={15}/></button>}</div>
            {team===item.id&&<div className="org-directory-members">{item.members.map(member=><button className="org-directory-member" key={member.id} type="button" disabled={busy||member.user.id===currentUserId} aria-label={`Chat with ${member.user.full_name}`} onClick={()=>onStartChat(member.user.email)}>
              <span className="org-directory-avatar">{member.user.full_name.slice(0,1).toUpperCase()}</span><span><strong>{member.user.full_name}{member.user.id===currentUserId?' (You)':''}</strong><small>{member.job_title||'Position not set'}{member.role==='admin'?' · Admin':member.is_senior?' · Senior':''}</small></span><MessageCircle size={14}/></button>)}{item.members.length===0&&<p className="org-work-hint">No employees in this team yet.</p>}</div>}
          </div>)}</div>}
        </div>;
      })}
      {data.departments.length===0&&data.teams.length===0&&<p className="org-work-hint">No departments or teams yet.{data.can_manage?' Use Manage to create the directory.':''}</p>}
    </>}
    {editing&&data&&<WorkspaceDialog title="Manage departments and employee positions" busy={saving} onClose={()=>setEditing(false)}>
      {error&&<p className="org-work-error" role="alert">{error}</p>}

      <section><h3>Delete department</h3><p className="org-work-hint">Teams in the department will remain and move to Teams (Unassigned).</p><form className="org-work-form" onSubmit={e=>{e.preventDefault();const selected=data.departments.find(row=>row.id===departmentDeleteId);if(!selected)return;const typed=window.prompt('Permanently delete department '+selected.name+'? Type its name to confirm.');if(typed!==selected.name)return;void save(async()=>{await api.deleteDepartment(selected.id);setDepartmentDeleteId('');});}}><label>Department<select required value={departmentDeleteId} onChange={e=>setDepartmentDeleteId(e.target.value)}><option value="">Select department</option>{data.departments.map(row=><option key={row.id} value={row.id}>{row.name}</option>)}</select></label><button className="primary-button" disabled={saving||!departmentDeleteId}>Delete department</button></form></section>

      <section><h3>Organize existing teams</h3><form className="org-work-form" onSubmit={e=>{e.preventDefault();void save(()=>api.moveDirectoryTeam(teamId,departmentId||null));}}>
        <label>Team<select required value={teamId} onChange={e=>{setTeamId(e.target.value);setDepartmentId(data.teams.find(t=>t.id===e.target.value)?.department_id||'');}}><option value="">Select team</option>{data.teams.map(row=><option key={row.id} value={row.id}>{row.name}</option>)}</select></label>
        <label>Move to department<select value={departmentId} onChange={e=>setDepartmentId(e.target.value)}><option value="">Unassigned</option>{data.departments.map(row=><option key={row.id} value={row.id}>{row.name}</option>)}</select></label><button className="primary-button" disabled={saving||!teamId}>Save team department</button>
      </form>
      <form className="org-work-form" onSubmit={e=>{e.preventDefault();const selected=data.teams.find(row=>row.id===teamId);if(!selected)return;const typed=window.prompt('Permanently delete team '+selected.name+' and its channels, messages, and files? Type its name to confirm.');if(typed!==selected.name)return;void save(async()=>{await api.deleteTeam(selected.id,selected.name);setTeamId('');setDepartmentId('');});}}><button className="primary-button" disabled={saving||!teamId}>Delete selected team</button><p className="org-work-hint">Deleting a team permanently removes its channels, messages, and uploaded files.</p></form>
      <form className="org-work-form" onSubmit={e=>{e.preventDefault();void save(()=>api.addDirectoryTeamMember(teamId,personId));}}><label>Add employee to selected team<select required value={personId} onChange={e=>setPersonId(e.target.value)}><option value="">Select employee</option>{data.members.map(row=><option value={row.user.id} key={row.id}>{row.user.full_name}</option>)}</select></label><button className="outline-button" disabled={saving||!teamId||!personId}>Add team employee</button></form></section>
      <section><h3>Employee positions and workspace role</h3><label className="org-work-label">Employee<select value={memberId} onChange={e=>setMemberId(e.target.value)}><option value="">Select employee</option>{data.members.map(row=><option key={row.id} value={row.id}>{row.user.full_name}</option>)}</select></label>
        {employee&&<EmployeePosition key={employee.id+employee.job_title+employee.position_rank+employee.is_senior+employee.role} member={employee} busy={saving} onSave={values=>void save(async()=>{await api.updateDirectoryMember(employee.id,{job_title:values.job_title,position_rank:values.position_rank,is_senior:values.is_senior});if(values.role!==employee.role){if(!workspaceId)throw new Error('Workspace information is unavailable.');await api.updateMemberRole(workspaceId,employee.id,values.role);}})}/>}</section>
    </WorkspaceDialog>}
    {addEmployeeTeamId&&data&&<WorkspaceDialog title={`Add employee to ${data.teams.find(item=>item.id===addEmployeeTeamId)?.name||'team'}`} busy={saving} onClose={()=>setAddEmployeeTeamId(null)}>
      {error&&<p className="org-work-error" role="alert">{error}</p>}
      {(()=>{const selectedTeam=data.teams.find(item=>item.id===addEmployeeTeamId);const available=data.members.filter(member=>!selectedTeam?.members.some(existing=>existing.user.id===member.user.id));const picked=data.members.find(member=>member.user.id===addEmployeeId);return <form className="org-work-form" onSubmit={e=>{e.preventDefault();if(!addEmployeeTeamId||!picked)return;void save(async()=>{await api.addDirectoryTeamMember(addEmployeeTeamId,picked.user.id);await api.updateDirectoryMember(picked.id,{job_title:addPositionTitle,position_rank:addPositionRank,is_senior:addEmployeeRole==='senior'});const nextRole=addEmployeeRole==='admin'?'admin':'member';if(picked.role!==nextRole){if(!workspaceId)throw new Error('Workspace information is unavailable.');await api.updateMemberRole(workspaceId,picked.id,nextRole);}setAddEmployeeTeamId(null);setAddEmployeeId('');});}}>
        {available.length?<><label>Employee<select autoFocus required value={addEmployeeId} onChange={e=>{const value=e.target.value;const member=data.members.find(row=>row.user.id===value);setAddEmployeeId(value);setAddPositionTitle(member?.job_title||'');setAddPositionRank(member?.position_rank||100);setAddEmployeeRole(member?.role==='admin'?'admin':member?.is_senior?'senior':'employee');}}><option value="">Select employee</option>{available.map(member=><option key={member.id} value={member.user.id}>{member.user.full_name}</option>)}</select></label><label>Position title<input maxLength={100} placeholder="e.g. Product Designer" value={addPositionTitle} onChange={e=>setAddPositionTitle(e.target.value)}/></label><label>Position order (1 is highest)<input type="number" min={1} max={10000} required value={addPositionRank} onChange={e=>setAddPositionRank(Number(e.target.value))}/></label><label>Employee role<select value={addEmployeeRole} onChange={e=>setAddEmployeeRole(e.target.value as 'admin'|'senior'|'employee')}><option value="employee">Employee</option><option value="senior">Senior</option><option value="admin">Admin</option></select></label><div className="org-work-actions"><button type="button" className="outline-button" onClick={()=>setAddEmployeeTeamId(null)}>Cancel</button><button className="primary-button" disabled={saving||!addEmployeeId}>Add employee</button></div></>:<><p className="org-work-hint">All workspace employees are already in this team.</p><div className="org-work-actions"><button type="button" className="outline-button" onClick={()=>setAddEmployeeTeamId(null)}>Close</button></div></>}
      </form>;})()}
    </WorkspaceDialog>}
    {createDialog==='delete-department'&&data&&<WorkspaceDialog title="Delete department" busy={saving} onClose={()=>setCreateDialog(null)}>
      {error&&<p className="org-work-error" role="alert">{error}</p>}
      {data.departments.length?<form className="org-work-form" onSubmit={e=>{e.preventDefault();const selected=data.departments.find(row=>row.id===departmentDeleteId);if(!selected||deleteConfirmName!==selected.name)return;void save(async()=>{await api.deleteDepartment(selected.id);setDepartmentDeleteId('');setDeleteConfirmName('');setCreateDialog(null);});}}>
        <p className="org-work-hint">Teams in this department will remain and move to Teams (Unassigned).</p>
        <label>Department<select required value={departmentDeleteId} onChange={e=>{setDepartmentDeleteId(e.target.value);setDeleteConfirmName('');}}><option value="">Select department</option>{data.departments.map(row=><option key={row.id} value={row.id}>{row.name}</option>)}</select></label>
        {departmentDeleteId&&<label>Type <strong>{data.departments.find(row=>row.id===departmentDeleteId)?.name}</strong> to confirm<input autoFocus value={deleteConfirmName} onChange={e=>setDeleteConfirmName(e.target.value)}/></label>}
        <div className="org-work-actions"><button type="button" className="outline-button" onClick={()=>setCreateDialog(null)}>Cancel</button><button className="primary-button" disabled={saving||!departmentDeleteId||deleteConfirmName!==data.departments.find(row=>row.id===departmentDeleteId)?.name}>Delete department</button></div>
      </form>:<><p className="org-work-hint">There are no departments to delete.</p><div className="org-work-actions"><button type="button" className="outline-button" onClick={()=>setCreateDialog(null)}>Close</button></div></>}
    </WorkspaceDialog>}
    {createDialog==='delete-team'&&data&&<WorkspaceDialog title="Delete team" busy={saving} onClose={()=>setCreateDialog(null)}>
      {error&&<p className="org-work-error" role="alert">{error}</p>}
      {data.teams.length?<form className="org-work-form" onSubmit={e=>{e.preventDefault();const selected=data.teams.find(row=>row.id===teamId);if(!selected||deleteConfirmName!==selected.name)return;void save(async()=>{await api.deleteTeam(selected.id,selected.name);setTeamId('');setDeleteConfirmName('');setCreateDialog(null);});}}>
        <p className="org-work-hint">Deleting a team permanently removes its channels, messages, and uploaded files.</p>
        <label>Team<select required value={teamId} onChange={e=>{setTeamId(e.target.value);setDeleteConfirmName('');}}><option value="">Select team</option>{data.teams.map(row=><option key={row.id} value={row.id}>{row.name}</option>)}</select></label>
        {teamId&&<label>Type <strong>{data.teams.find(row=>row.id===teamId)?.name}</strong> to confirm<input autoFocus value={deleteConfirmName} onChange={e=>setDeleteConfirmName(e.target.value)}/></label>}
        <div className="org-work-actions"><button type="button" className="outline-button" onClick={()=>setCreateDialog(null)}>Cancel</button><button className="primary-button" disabled={saving||!teamId||deleteConfirmName!==data.teams.find(row=>row.id===teamId)?.name}>Delete team</button></div>
      </form>:<><p className="org-work-hint">There are no teams to delete.</p><div className="org-work-actions"><button type="button" className="outline-button" onClick={()=>setCreateDialog(null)}>Close</button></div></>}
    </WorkspaceDialog>}
    {createDialog==='department'&&data&&<WorkspaceDialog title="Create department" busy={saving} onClose={()=>setCreateDialog(null)}>
      {error&&<p className="org-work-error" role="alert">{error}</p>}
      <form className="org-work-form" onSubmit={(e:FormEvent)=>{e.preventDefault();void save(async()=>{await api.createDepartment(name);setName('');setCreateDialog(null);});}}>
        <label>Department name<input autoFocus aria-label="Department name" placeholder="e.g. Engineering" required maxLength={120} value={name} onChange={e=>setName(e.target.value)}/></label>
        <div className="org-work-actions"><button type="button" className="outline-button" onClick={()=>setCreateDialog(null)}>Cancel</button><button className="primary-button" disabled={saving||!name.trim()}>Create department</button></div>
      </form>
    </WorkspaceDialog>}
    {createDialog==='team'&&data&&<WorkspaceDialog title="Create team" busy={saving} onClose={()=>setCreateDialog(null)}>
      {error&&<p className="org-work-error" role="alert">{error}</p>}
      <form className="org-work-form" onSubmit={(e:FormEvent)=>{e.preventDefault();void save(async()=>{const created=await api.createTeam(teamName);if(departmentId)await api.moveDirectoryTeam(created.id,departmentId);setTeamName('');setDepartmentId('');setCreateDialog(null);});}}>
        <label>Team name<input autoFocus required maxLength={120} value={teamName} onChange={e=>setTeamName(e.target.value)} placeholder="e.g. Development team"/></label>
        <label>Department<select value={departmentId} onChange={e=>setDepartmentId(e.target.value)}><option value="">Unassigned</option>{data.departments.map(row=><option key={row.id} value={row.id}>{row.name}</option>)}</select></label>
        <div className="org-work-actions"><button type="button" className="outline-button" onClick={()=>setCreateDialog(null)}>Cancel</button><button className="primary-button" disabled={saving||!teamName.trim()}>Create team</button></div>
      </form>
    </WorkspaceDialog>}
  </div>;
}
