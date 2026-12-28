import {EmployeePhoto,EmployeeMeta} from './EmployeeIdentity';
import {useWorkspaceLiveRefresh} from './useWorkspaceLiveRefresh';
import {useCallback,useEffect,useState} from 'react';
import {RefreshCw,ShieldCheck,Users,UserPlus,ListTodo,MessagesSquare,Video,CalendarDays,FolderOpen,ChartNoAxesCombined} from 'lucide-react';
import {hodApi,type HodInfo,type HodEmployee,type Session} from './api';
import {availableHodTabs,type HodTab} from './hodNavigation';
import './HodWorkspace.css';
import HodMeetingsPanel from './HodMeetingsPanel';
import HodFilesPanel from './HodFilesPanel';
import HodInvitationsPanel from './HodInvitationsPanel';
import HodGroupsPanel from './HodGroupsPanel';
import HodModuleAccessPanel from './HodModuleAccessPanel';
import TasksPanel from './TasksPanel';

const message=(e:unknown)=>e instanceof Error?e.message:'Request failed.';
const tabIcons={employees:Users,access:ShieldCheck,invitations:UserPlus,tasks:ListTodo,chats:MessagesSquare,meetings:Video,calendar:CalendarDays,files:FolderOpen,reports:ChartNoAxesCombined};

export default function HodDepartmentPanel({session,info,tab,onNavigate,onOpenChat,onOpenMeeting}:{session:Session;info:HodInfo;tab:HodTab;onNavigate:(tab:HodTab)=>void;onOpenChat:(id:string)=>void;onOpenMeeting:(id:string)=>void}){
  const [error,setError]=useState('');
  const [employees,setEmployees]=useState<HodEmployee[]>([]);
  const [report,setReport]=useState<Awaited<ReturnType<typeof hodApi.reports>>|null>(null);
  const [busy,setBusy]=useState(false);
  const load=useCallback(async(silent=false)=>{
    if(!silent)setError('');
    try{
      if(tab==='employees')setEmployees((await hodApi.employees()).results);
      else if(tab==='reports')setReport(await hodApi.reports());
    }catch(e){if(!silent){setEmployees([]);setReport(null);setError(message(e));}}
  },[tab]);
  useEffect(()=>{setEmployees([]);setReport(null);if(tab)void load();},[load,tab]);
  useWorkspaceLiveRefresh(()=>load(true),Boolean(tab&&['employees','reports'].includes(tab)));
  async function mutate(action:()=>Promise<unknown>){
    if(busy)return;setBusy(true);setError('');
    try{await action();await load();}
    catch(e){setError(message(e));}
    finally{setBusy(false);}
  }

  const allowed=availableHodTabs(info);
  if(!allowed.some(item=>item.id===tab))return null;
  return <section className="hod-embedded" aria-label="Department management">
    <div className="hod-embedded-heading"><div className="hod-management-identity"><span className="hod-management-icon"><ShieldCheck size={24}/></span><div><div className="eyebrow">HEAD OF DEPARTMENT</div><h1>{info.department_name}</h1><p>Additional management tools for your assigned department.</p></div></div>
      {(tab==='employees'||tab==='reports')&&<button type="button" className="outline-button" onClick={()=>void load()}><RefreshCw size={15}/> Refresh</button>}
    </div>
    <nav className="hod-embedded-tabs" aria-label="Department management tools">
      {allowed.map(item=>{const Icon=tabIcons[item.id];return <button type="button" className={'outline-button'+(item.id===tab?' active':'')} aria-current={item.id===tab?'page':undefined} key={item.id} onClick={()=>onNavigate(item.id)}><Icon size={16} aria-hidden="true"/><span>{item.label}</span></button>;})}
    </nav>
    {error&&<p role="alert" className="error-banner">{error}</p>}
    {tab==='access'&&<HodModuleAccessPanel modules={info.modules} userId={session.user.id} onChanged={()=>void load()}/>}
    {tab!=='access'&&<section className={'hod-card'+(tab==='employees'?' hod-employee-card':'')}>
      {tab==='employees'&&<><div className="hod-employee-card-head"><div><h2>Department employees</h2><p>Manage designations, position order and employee access.</p></div><span className="hod-employee-count">{employees.length} {employees.length===1?'employee':'employees'}</span></div><div className="hod-list hod-employee-list">{employees.length>0&&<div className="hod-employee-columns" aria-hidden="true"><span>Employee</span><div className="hod-employee-edit-columns"><span>Designation</span><span>Position order</span><span></span></div><span>Actions</span></div>}{employees.map(row=><div className="hod-row hod-employee-row" key={row.id}><div className="hod-employee-identity"><EmployeePhoto className="hod-employee-avatar" person={row.person||{full_name:row.name}}/><div className="hod-employee-details"><strong>{row.name}{row.user_id===session.user.id&&<span className="hod-self-label">You</span>}</strong><EmployeeMeta person={row.person||{full_name:row.name,job_title:row.job_title,hod_department:row.user_id===session.user.id?info.department_name:undefined,workspace_role:'member'}}/><small>{row.email}</small></div></div><EmployeeEditor key={row.id+':'+row.job_title+':'+row.position_rank} row={row} disabled={busy||row.user_id===session.user.id} save={(value,rank)=>void mutate(()=>hodApi.updateEmployee(row.id,value,rank))}/><div className="hod-employee-actions">{row.user_id!==session.user.id&&<><button type="button" className="outline-button" disabled={busy} onClick={()=>{if(row.suspended_until&&Date.parse(row.suspended_until)>Date.now()){void mutate(()=>hodApi.suspendEmployee(row.id,null));return;}const date=window.prompt('Suspend until (local date and time, YYYY-MM-DDTHH:mm)');if(!date)return;const stamp=new Date(date);if(!Number.isFinite(stamp.getTime())||stamp.getTime()<=Date.now()){setError('Choose a valid future date and time.');return;}const reason=window.prompt('Suspension reason (optional)');if(reason!==null)void mutate(()=>hodApi.suspendEmployee(row.id,stamp.toISOString(),reason));}}>{row.suspended_until&&Date.parse(row.suspended_until)>Date.now()?'Reactivate':'Suspend'}</button><button type="button" className="outline-button hod-remove-employee" disabled={busy} onClick={()=>{if(window.confirm('Remove '+row.name+' from this company?'))void mutate(()=>hodApi.removeEmployee(row.id));}}>Remove</button></>}</div></div>)}</div>{!employees.length&&<p className="hod-employee-empty">No employees available.</p>}</>}
      {tab==='tasks'&&<TasksPanel workspaceId={session.active_organization_id} currentUserId={session.user.id}/>}
      {(tab==='meetings'||tab==='calendar')&&<HodMeetingsPanel key={tab+':'+info.department_id} calendar={tab==='calendar'} departmentId={info.department_id} userId={session.user.id} onOpenMeeting={onOpenMeeting}/>}
      {tab==='chats'&&<HodGroupsPanel key={info.department_id} userId={session.user.id} onOpenChat={onOpenChat}/>}
      {tab==='files'&&<HodFilesPanel key={info.department_id}/>}
      {tab==='invitations'&&<HodInvitationsPanel key={info.department_id} departmentName={info.department_name}/>}
      {tab==='reports'&&<><h2>Department summary</h2>{report&&<div className="hod-stats">{Object.entries(report).map(([key,value])=><div key={key}><small>{key.replace(/_/g,' ')}</small><strong>{value}</strong></div>)}</div>}</>}

    </section>}
  </section>;
}
function EmployeeEditor({row,disabled,save}:{row:HodEmployee;disabled:boolean;save:(value:string,rank:number)=>void}){
  const [value,setValue]=useState(row.job_title);
  const [rank,setRank]=useState(row.position_rank);
  return <form className="hod-inline-form" onSubmit={e=>{e.preventDefault();save(value,rank);}}><label><span>Designation</span><input aria-label={'Designation for '+row.name} maxLength={100} value={value} disabled={disabled} onChange={e=>setValue(e.target.value)} placeholder="Designation"/></label><label><span>Position order</span><input aria-label={'Position order for '+row.name} type="number" min={1} max={10000} required value={rank} disabled={disabled} onChange={e=>setRank(Number(e.target.value))}/></label><button className="outline-button" disabled={disabled||(value===row.job_title&&rank===row.position_rank)}>Save</button></form>;
}
