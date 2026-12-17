import {useCallback,useEffect,useState,type FormEvent} from 'react';
import {Building2,Users,ListChecks,ChartNoAxesCombined,LogOut,RefreshCw,CalendarDays,Video,FolderOpen,UserPlus,MessageSquare,LayoutDashboard,ShieldCheck} from 'lucide-react';
import {hodApi,type HodInfo,type HodModule,type HodEmployee,type HodTask,type Session} from './api';
import './HodWorkspace.css';
import HodMeetingsPanel from './HodMeetingsPanel';
import HodFilesPanel from './HodFilesPanel';
import HodInvitationsPanel from './HodInvitationsPanel';
import HodGroupsPanel from './HodGroupsPanel';
import HodModuleAccessPanel from './HodModuleAccessPanel';

const modules:{id:HodModule;label:string;icon:typeof Users}[]=[
  {id:'employees',label:'Employees',icon:Users},
  {id:'tasks',label:'Tasks',icon:ListChecks},
  {id:'reports',label:'Reports',icon:ChartNoAxesCombined},
  {id:'meetings',label:'Meetings',icon:Video},
  {id:'calendar',label:'Calendar',icon:CalendarDays},
  {id:'files',label:'Shared files',icon:FolderOpen},
  {id:'invitations',label:'Invite employee',icon:UserPlus},
  {id:'chats',label:'Chats & Groups',icon:MessageSquare},
];
const message=(e:unknown)=>e instanceof Error?e.message:'Request failed.';

export default function HodWorkspace({session,onLogout}:{session:Session;onLogout:()=>void}){
  const [info,setInfo]=useState<HodInfo|null>(null),[tab,setTab]=useState<HodModule|'access'|null>(null);
  const [error,setError]=useState(''),[loading,setLoading]=useState(true);
  const [employees,setEmployees]=useState<HodEmployee[]>([]),[tasks,setTasks]=useState<HodTask[]>([]);
  const [report,setReport]=useState<Awaited<ReturnType<typeof hodApi.reports>>|null>(null);
  const [assignees,setAssignees]=useState<HodEmployee[]>([]),[busy,setBusy]=useState(false);
  const [title,setTitle]=useState(''),[assignee,setAssignee]=useState('');
  const refresh=useCallback(async()=>{
    try{const row=await hodApi.overview();setInfo(row);setTab(old=>old==='access'&&row.modules.includes('employees')?old:old&&old!=='access'&&row.modules.includes(old)?old:null);setError('');}
    catch(e){setInfo(null);setTab(null);setError(message(e));}
    finally{setLoading(false);}
  },[]);
  useEffect(()=>{void refresh();const timer=window.setInterval(()=>void refresh(),15000);window.addEventListener('focus',refresh);return()=>{clearInterval(timer);window.removeEventListener('focus',refresh);};},[refresh]);
  const load=useCallback(async()=>{
    setError('');
    try{
      if(tab==='employees')setEmployees((await hodApi.employees()).results);
      else if(tab==='tasks'){const data=await hodApi.tasks();setTasks(data.results);setAssignees(data.employees);}
      else if(tab==='reports')setReport(await hodApi.reports());
    }catch(e){setEmployees([]);setTasks([]);setAssignees([]);setReport(null);setError(message(e));}
  },[tab]);
  useEffect(()=>{setEmployees([]);setTasks([]);setAssignees([]);setReport(null);if(tab)void load();},[load,tab]);
  async function mutate(action:()=>Promise<unknown>){
    if(busy)return;setBusy(true);setError('');
    try{await action();await load();}
    catch(e){setError(message(e));}
    finally{setBusy(false);}
  }
  async function addTask(e:FormEvent){e.preventDefault();if(!title.trim()||!assignee)return;await mutate(async()=>{await hodApi.createTask({title:title.trim(),assignee_id:assignee});setTitle('');setAssignee('');});}
  return <div className="hod-shell">
    <header className="hod-header"><strong>TeamWorkspace</strong><span>{session.user.full_name}</span><button type="button" className="outline-button" onClick={onLogout}><LogOut size={16}/> Sign out</button></header>
    <aside className="hod-sidebar"><h3>Department workspace</h3><p>{info?.department_name||'Head of Department'}</p><button type="button" className={tab===null?'active':''} onClick={()=>setTab(null)}><LayoutDashboard size={18}/> Dashboard</button>
      {info?.modules.includes('employees')&&<button type="button" className={tab==='access'?'active':''} onClick={()=>setTab('access')}><ShieldCheck size={18}/> Module access</button>}
      {modules.filter(m=>info?.modules.includes(m.id)).map(m=><button type="button" key={m.id} className={tab===m.id?'active':''} onClick={()=>setTab(m.id)}><m.icon size={18}/>{m.label}</button>)}</aside>
    <main className="hod-main"><div className="eyebrow">DEPARTMENT ADMINISTRATION</div><h1><Building2 size={26}/> {info?.department_name||'HOD workspace'}</h1><p>Manage your assigned department only.</p>
      <button type="button" className="outline-button" onClick={()=>{void refresh();void load();}}><RefreshCw size={15}/> Refresh</button>
      {error&&<p role="alert" className="error-banner">{error}</p>}
      {loading&&<p>Loading department access…</p>}
      {!loading&&info&&!info.modules.length&&<p>No delegated modules are enabled. Contact your Company Admin.</p>}
      {info&&!tab&&<section className="hod-dashboard">
        <div className="hod-dashboard-metrics">
          {([
            ['employees','Employees','employees'],['open_tasks','Open tasks','tasks'],
            ['completed_tasks','Completed tasks','tasks'],['upcoming_meetings','Upcoming meetings',info.modules.includes('meetings')?'meetings':'calendar']
          ] as const).filter(([key])=>info.stats?.[key]!==undefined).map(([key,label,destination])=>
            <button type="button" key={key} onClick={()=>setTab(destination)}><strong>{info.stats?.[key]}</strong><span>{label}</span></button>)}
        </div>
        <div className="hod-dashboard-links"><h2>Department workspace</h2><p>Open the tools available to your department.</p>
          {modules.filter(m=>info.modules.includes(m.id)).map(m=><button type="button" key={m.id} onClick={()=>setTab(m.id)}><m.icon size={18}/>{m.label}</button>)}
          {info.modules.includes('employees')&&<button type="button" onClick={()=>setTab('access')}><ShieldCheck size={18}/>Module access</button>}
        </div>
      </section>}
      {info&&tab==='access'&&info.modules.includes('employees')&&<HodModuleAccessPanel modules={info.modules} userId={session.user.id} onChanged={()=>void refresh()}/>}
      {info&&tab&&tab!=='access'&&info.modules.includes(tab)&&<section className="hod-card">
      {tab==='employees'&&<><h2>Department employees</h2><div className="hod-list">{employees.map(row=><div className="hod-row" key={row.id}><div><strong>{row.name}</strong><small>{row.email}</small></div><EmployeeEditor key={row.id+':'+row.job_title+':'+row.position_rank} row={row} disabled={busy||row.user_id===session.user.id} save={(value,rank)=>void mutate(()=>hodApi.updateEmployee(row.id,value,rank))}/>{row.user_id!==session.user.id&&<><button type="button" className="outline-button" disabled={busy} onClick={()=>{if(row.suspended_until&&Date.parse(row.suspended_until)>Date.now()){void mutate(()=>hodApi.suspendEmployee(row.id,null));return;}const date=window.prompt('Suspend until (local date and time, YYYY-MM-DDTHH:mm)');if(!date)return;const stamp=new Date(date);if(!Number.isFinite(stamp.getTime())||stamp.getTime()<=Date.now()){setError('Choose a valid future date and time.');return;}const reason=window.prompt('Suspension reason (optional)');if(reason!==null)void mutate(()=>hodApi.suspendEmployee(row.id,stamp.toISOString(),reason));}}>{row.suspended_until&&Date.parse(row.suspended_until)>Date.now()?'Reactivate':'Suspend'}</button><button type="button" className="outline-button" disabled={busy} onClick={()=>{if(window.confirm('Remove '+row.name+' from this company?'))void mutate(()=>hodApi.removeEmployee(row.id));}}>Remove</button></>}</div>)}</div>{!employees.length&&<p>No employees available.</p>}</>}
      {tab==='tasks'&&<><h2>Department tasks</h2><form className="hod-task-form" onSubmit={addTask}><label>Task title<input required maxLength={200} value={title} onChange={e=>setTitle(e.target.value)}/></label><label>Assign to<select required value={assignee} onChange={e=>setAssignee(e.target.value)}><option value="">Select employee</option>{assignees.map(row=><option key={row.id} value={row.user_id}>{row.name}</option>)}</select></label><button className="primary-button" disabled={busy||!title.trim()||!assignee}>Create task</button></form><div className="hod-list">{tasks.map(row=><div className="hod-row" key={row.id}><div><strong>{row.title}</strong><small>{row.assignee_name} · {row.priority}</small></div><select aria-label={'Status for '+row.title} value={row.status} disabled={busy} onChange={e=>void mutate(()=>hodApi.updateTask(row.id,{status:e.target.value as HodTask['status']}))}><option value="todo">To do</option><option value="in_progress">In progress</option><option value="done">Completed</option></select><button type="button" className="outline-button" disabled={busy} onClick={()=>{const value=window.prompt('Task title',row.title);if(value?.trim())void mutate(()=>hodApi.updateTask(row.id,{title:value.trim()}));}}>Edit</button><button type="button" className="outline-button" disabled={busy} onClick={()=>{if(window.confirm('Delete this task?'))void mutate(()=>hodApi.deleteTask(row.id));}}>Delete</button></div>)}</div>{!tasks.length&&<p>No department tasks.</p>}</>}
      {(tab==='meetings'||tab==='calendar')&&<HodMeetingsPanel key={tab+':'+info.department_id} calendar={tab==='calendar'} departmentId={info.department_id}/>}
      {tab==='chats'&&<HodGroupsPanel key={info.department_id} userId={session.user.id}/>}
      {tab==='files'&&<HodFilesPanel key={info.department_id}/>}
      {tab==='invitations'&&<HodInvitationsPanel key={info.department_id} departmentName={info.department_name}/>}
      {tab==='reports'&&<><h2>Department summary</h2>{report&&<div className="hod-stats">{Object.entries(report).map(([key,value])=><div key={key}><small>{key.replace(/_/g,' ')}</small><strong>{value}</strong></div>)}</div>}</>}
      </section>}
    </main>
  </div>;
}
function EmployeeEditor({row,disabled,save}:{row:HodEmployee;disabled:boolean;save:(value:string,rank:number)=>void}){
  const [value,setValue]=useState(row.job_title);
  const [rank,setRank]=useState(row.position_rank);
  return <form className="hod-inline-form" onSubmit={e=>{e.preventDefault();save(value,rank);}}><input aria-label={'Designation for '+row.name} maxLength={100} value={value} disabled={disabled} onChange={e=>setValue(e.target.value)} placeholder="Designation"/><input aria-label={'Position order for '+row.name} type="number" min={1} max={10000} required value={rank} disabled={disabled} onChange={e=>setRank(Number(e.target.value))}/><button className="outline-button" disabled={disabled||(value===row.job_title&&rank===row.position_rank)}>Save</button></form>;
}
