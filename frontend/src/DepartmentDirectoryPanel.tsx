import {Fragment,useCallback,useEffect,useRef,useState,type FormEvent} from 'react';
import {Building2,ChevronDown,MessageCircle,Plus,RefreshCw,Pencil,Trash2,UserPlus,UserRound,Users} from 'lucide-react';
import {api,type ChatDirectoryData,type Person} from './api';
import WorkspaceDialog from './WorkspaceDialog';
import './DepartmentDirectoryPanel.css';

export default function DepartmentDirectoryPanel({workspaceId,onOpenChat}:{workspaceId:string|null;currentUser:Person;onOpenChat:(chatId:string)=>void}) {
  const [data,setData]=useState<ChatDirectoryData|null>(null);
  const [loading,setLoading]=useState(true);
  const [working,setWorking]=useState(false);
  const [error,setError]=useState('');
  const [dialog,setDialog]=useState<null|'create'|'add-members'|'edit-head'>(null);
  const [departmentName,setDepartmentName]=useState('');
  const [headName,setHeadName]=useState('');
  const [departmentMemberIds,setDepartmentMemberIds]=useState<string[]>([]);
  const [departmentMemberPickerId,setDepartmentMemberPickerId]=useState('');
  const [selectedDepartmentId,setSelectedDepartmentId]=useState<string|null>(null);
  const [expanded,setExpanded]=useState<string|null>(null);
  const loadSequence=useRef(0);
  const load=useCallback(async(silent=false)=>{
    const sequence=++loadSequence.current;
    if(!workspaceId){setData(null);setLoading(false);return;}
    if(!silent){setLoading(true);setError('');}
    try{const next=await api.chatDirectory();if(sequence===loadSequence.current)setData(next);}
    catch(e){if(sequence===loadSequence.current&&!silent)setError(e instanceof Error?e.message:'Could not load departments.');}
    finally{if(sequence===loadSequence.current)setLoading(false);}
  },[workspaceId]);
  useEffect(()=>{void load();return()=>{loadSequence.current++;};},[load]);
  useEffect(()=>{
    if(!workspaceId||working||dialog||loading)return;
    const refresh=()=>{if(!document.hidden)void load(true);};
    const timer=window.setInterval(refresh,15000);
    window.addEventListener('focus',refresh);
    return()=>{window.clearInterval(timer);window.removeEventListener('focus',refresh);};
  },[workspaceId,working,dialog,loading,load]);
  const rows=(data?.departments||[]).map(department=>{
    const teams=(data?.teams||[]).filter(team=>team.department_id===department.id);
    const employeeIds=new Set([...teams.flatMap(team=>team.members.map(member=>member.user.id)),...(data?.members.filter(member=>member.department_id===department.id)||[]).map(member=>member.user.id)]);
    const employees=data?.members.filter(member=>employeeIds.has(member.user.id))||[];
    return {department,employees,employeeCount:employeeIds.size};
  });
  const selectedDepartment=rows.find(row=>row.department.id===selectedDepartmentId)?.department;
  const membersInDepartmentTeams=new Set((data?.teams||[]).filter(team=>team.department_id).flatMap(team=>team.members.map(member=>member.user.id)));
  const unassignedMembers=data?.members.filter(member=>!member.department_id&&!membersInDepartmentTeams.has(member.user.id))||[];
  async function openEmployeeChat(email:string){
    if(working)return;
    setWorking(true);setError('');
    try{const thread=await api.startDirectChat(email);onOpenChat(thread.id);}
    catch(e){setError(e instanceof Error?e.message:'Could not open this chat.');}
    finally{setWorking(false);}
  }
  async function createDepartment(e:FormEvent){
    e.preventDefault();if(!departmentName.trim()||!headName.trim()||working)return;
    setWorking(true);setError('');
    try{await api.createDepartment(departmentName.trim(),departmentMemberIds,headName.trim());setDepartmentName('');setHeadName('');setDepartmentMemberIds([]);setDepartmentMemberPickerId('');setDialog(null);await load();}
    catch(e){setError(e instanceof Error?e.message:'Could not create department.');}
    finally{setWorking(false);}
  }
  async function updateHead(e:FormEvent){
    e.preventDefault();if(!selectedDepartmentId||!headName.trim()||working)return;
    setWorking(true);setError('');
    try{const saved=await api.updateDepartmentHead(selectedDepartmentId,headName.trim());setData(old=>old?{...old,departments:old.departments.map(department=>department.id===saved.id?{...department,head_name:saved.head_name}:department)}:old);setDialog(null);setHeadName('');await load();}
    catch(e){setError(e instanceof Error?e.message:'Could not update the department head.');}
    finally{setWorking(false);}
  }
  function openCreateDepartment(){setDepartmentName('');setHeadName('');setDepartmentMemberIds([]);setDepartmentMemberPickerId('');setError('');setDialog('create');}
  async function addDepartmentEmployees(e:FormEvent){
    e.preventDefault();if(!selectedDepartmentId||!departmentMemberIds.length||working)return;
    setWorking(true);setError('');
    try{await api.addDepartmentEmployees(selectedDepartmentId,departmentMemberIds);setDepartmentMemberIds([]);setDepartmentMemberPickerId('');setSelectedDepartmentId(null);setDialog(null);await load();}
    catch(e){setError(e instanceof Error?e.message:'Could not add employee to department.');}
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
      <div><div className="eyebrow">YOUR WORKSPACE / ORGANIZATION</div><h1>Departments</h1><p>Organize departments and view their employees.</p></div>
      <div className="department-heading-actions">
        <button type="button" className="outline-button department-refresh" onClick={()=>void load()} disabled={loading}><RefreshCw size={15}/>Refresh</button>
        {data?.can_manage&&<button type="button" className="primary-button" onClick={openCreateDepartment}><Plus size={16}/>Add department</button>}
      </div>
    </header>
    {error&&<div className="department-page-error" role="alert">{error}</div>}
    {data?.departments.some(department=>typeof department.head_name!=='string')&&<div className="department-page-error" role="status">Head of Department information is unavailable from the server. Refresh the page after the backend is updated.</div>}
    <div className="department-stat-grid">
      <article className="department-stat-card"><span className="department-stat-icon red"><Building2 size={19}/></span><div><small>Total departments</small><strong>{loading?'—':rows.length}</strong><span>Registered in this workspace</span></div></article>
      <article className="department-stat-card"><span className="department-stat-icon green"><Users size={19}/></span><div><small>Workspace employees</small><strong>{loading?'—':data?.members.length||0}</strong><span>Active directory members</span></div></article>
    </div>
    <section className="department-directory-card">
      <div className="department-card-heading"><div><h2>All departments</h2><p>View departments and their assigned employees.</p></div><span>{rows.length} {rows.length===1?'department':'departments'}</span></div>
      {loading&&!data?<div className="department-empty-state">Loading departments…</div>:!data?<div className="department-empty-state">Department information is unavailable. Refresh to try again.</div>:rows.length===0?<div className="department-empty-state"><span className="department-empty-icon"><Building2 size={23}/></span><strong>No departments yet</strong><p>Create a department to organize your workspace employees.</p>{data.can_manage&&<button type="button" className="primary-button" onClick={openCreateDepartment}><Plus size={16}/>Add department</button>}</div>:<div className="department-table-wrap"><table className="department-table"><thead><tr><th>Department</th><th>Head of Department (HOD)</th><th>Employees</th><th>Actions</th></tr></thead><tbody>
        {rows.map(({department,employees,employeeCount})=><Fragment key={department.id}><tr className="department-clickable-row" tabIndex={0} aria-label={`Toggle ${department.name} department details`} aria-expanded={expanded===department.id} onClick={()=>setExpanded(expanded===department.id?null:department.id)} onKeyDown={e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();setExpanded(expanded===department.id?null:department.id);}}}><td><div className="department-name-cell"><span className="department-row-icon"><Building2 size={16}/></span><div><strong>{department.name}</strong><small>Department directory</small></div></div></td><td>{typeof department.head_name!=='string'?'Unavailable':department.head_name.trim()||'Not assigned'}</td><td><span className="department-count-pill muted">{employeeCount} {employeeCount===1?'employee':'employees'}</span></td><td><div className="department-row-actions">{data.can_manage&&<button type="button" className="department-add-employee-button" title={"Edit HOD for "+department.name} aria-label={"Edit HOD for "+department.name} disabled={working} onClick={e=>{e.stopPropagation();setSelectedDepartmentId(department.id);setHeadName(department.head_name||"");setError("");setDialog("edit-head");}}><Pencil size={14}/><span>Edit HOD</span></button>}{data.can_manage&&<button type="button" className="department-add-employee-button" title={'Add employee to '+department.name} aria-label={'Add employee to '+department.name} disabled={working||!unassignedMembers.length} onClick={e=>{e.stopPropagation();setSelectedDepartmentId(department.id);setDepartmentMemberIds([]);setDepartmentMemberPickerId('');setError('');setDialog('add-members');}}><UserPlus size={14}/><span>Add employee</span></button>}<button type="button" className="department-expand-button" aria-expanded={expanded===department.id} onClick={e=>{e.stopPropagation();setExpanded(expanded===department.id?null:department.id);}}><ChevronDown size={15}/><span>{expanded===department.id?'Hide':'View'}</span></button>{data.can_manage&&<button type="button" className="department-delete-button" title={'Delete '+department.name} aria-label={'Delete '+department.name} disabled={working} onClick={e=>{e.stopPropagation();void deleteDepartment(department.id);}}><Trash2 size={15}/></button>}</div></td></tr>
          {expanded===department.id&&<tr className="department-expanded-row" key={department.id+'-details'}><td colSpan={4}><div className="department-expanded-content">{employees.map(member=><article className="department-team-card" key={member.id}><div className="department-team-card-heading"><div className="department-team-title"><UserRound size={15}/><strong>{member.user.full_name}<small className="employee-designation-inline"> · {member.job_title||'Position not set'}</small></strong></div><button type="button" className="department-message-button" aria-label={`Message ${member.user.full_name}`} onClick={()=>void openEmployeeChat(member.user.email)}><MessageCircle size={15}/></button></div></article>)}{!employees.length&&<p className="department-no-teams">No employees are assigned to this department yet.</p>}</div></td></tr>}
        </Fragment>)}
      </tbody></table></div>}

    </section>

    {dialog==='add-members'&&selectedDepartment&&<WorkspaceDialog title={'Add employee to '+selectedDepartment.name} busy={working} onClose={()=>setDialog(null)}>{error&&<p className="department-dialog-error" role="alert">{error}</p>}<form className="department-dialog-form" onSubmit={addDepartmentEmployees}><label>Employees without a department{unassignedMembers.length?<select className="department-member-select" value={departmentMemberPickerId} onChange={e=>{const id=e.target.value;if(id&&!departmentMemberIds.includes(id))setDepartmentMemberIds(current=>[...current,id]);setDepartmentMemberPickerId('');}}><option value="">Select employee</option>{unassignedMembers.filter(member=>!departmentMemberIds.includes(member.user.id)).map(member=><option key={member.id} value={member.user.id}>{member.user.full_name}</option>)}</select>:<span className="department-no-unassigned-members">All workspace employees are already assigned to a department.</span>}</label>{departmentMemberIds.length>0&&<div className="department-selected-members" aria-label="Selected department employees">{departmentMemberIds.map(id=>{const member=unassignedMembers.find(row=>row.user.id===id);return member?<div className="department-selected-member" key={id}><span>{member.user.full_name}</span><button type="button" aria-label={'Remove '+member.user.full_name} onClick={()=>setDepartmentMemberIds(current=>current.filter(selected=>selected!==id))}>Remove</button></div>:null})}</div>}<div className="department-dialog-actions"><button type="button" className="outline-button" onClick={()=>setDialog(null)}>Cancel</button><button type="submit" className="primary-button" disabled={working||!departmentMemberIds.length}><UserPlus size={15}/>Add employee{departmentMemberIds.length>1?'s':''}</button></div></form></WorkspaceDialog>}
    {dialog==='edit-head'&&selectedDepartment&&<WorkspaceDialog title={"Edit HOD · "+selectedDepartment.name} busy={working} onClose={()=>setDialog(null)}>{error&&<p className="department-dialog-error" role="alert">{error}</p>}<form className="department-dialog-form" onSubmit={updateHead}><label>Head of Department (HOD) name<input autoFocus required maxLength={150} value={headName} onChange={e=>setHeadName(e.target.value)} placeholder="Enter full name"/></label><div className="department-dialog-actions"><button type="button" className="outline-button" onClick={()=>setDialog(null)}>Cancel</button><button type="submit" className="primary-button" disabled={working||!headName.trim()}>Save HOD</button></div></form></WorkspaceDialog>}
    {dialog==='create'&&<WorkspaceDialog title="Add department" busy={working} onClose={()=>setDialog(null)}>{error&&<p className="department-dialog-error" role="alert">{error}</p>}<form className="department-dialog-form" onSubmit={createDepartment}><label>Department name<input autoFocus required maxLength={120} value={departmentName} onChange={e=>setDepartmentName(e.target.value)} placeholder="e.g. Engineering"/></label><label>Head of Department (HOD) name<input required maxLength={150} value={headName} onChange={e=>setHeadName(e.target.value)} placeholder="Enter full name"/></label><label>{unassignedMembers.length?<select aria-label="Select employees for this department" className="department-member-select" value={departmentMemberPickerId} onChange={e=>{const id=e.target.value;if(id&&!departmentMemberIds.includes(id))setDepartmentMemberIds(current=>[...current,id]);setDepartmentMemberPickerId('');}}><option value="">Select employee</option>{unassignedMembers.filter(member=>!departmentMemberIds.includes(member.user.id)).map(member=><option key={member.id} value={member.user.id}>{member.user.full_name}</option>)}</select>:<span className="department-no-unassigned-members">All workspace employees are already assigned to a department.</span>}</label>{departmentMemberIds.length>0&&<div className="department-selected-members" aria-label="Selected department employees">{departmentMemberIds.map(id=>{const member=unassignedMembers.find(row=>row.user.id===id);return member?<div className="department-selected-member" key={id}><span>{member.user.full_name}</span><button type="button" aria-label={'Remove '+member.user.full_name} onClick={()=>setDepartmentMemberIds(current=>current.filter(selected=>selected!==id))}>Remove</button></div>:null})}</div>}<div className="department-dialog-actions"><button type="button" className="outline-button" onClick={()=>setDialog(null)}>Cancel</button><button type="submit" className="primary-button" disabled={working||!departmentName.trim()||!headName.trim()}><Plus size={15}/>Create department</button></div></form></WorkspaceDialog>}
  </section>;
}
