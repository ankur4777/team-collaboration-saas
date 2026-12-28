import EmployeeIdentity,{EmployeePhoto,EmployeeMeta} from './EmployeeIdentity';
import {useWorkspaceLiveRefresh} from './useWorkspaceLiveRefresh';
import {useRef} from 'react';
import {useEffect,useState,type ComponentType} from 'react';
import {CalendarDays,CheckSquare,Mail,MessageCircle,Users,Video,ArrowRight,Layers,RefreshCw,Pencil} from 'lucide-react';
import {api,meetingsApi,type WorkspaceOverviewData,type ChatThread,type EmployeeTask,type MeetingRecord} from './api';
import {mailApi,type MailMessage,type FolderId} from './mailApi';
import './PersonalWorkspaceOverview.css';
import PersonalOverviewExtras from './PersonalOverviewExtras';

type Props={
  workspaceId:string|null; userId:string; userName?:string; admin:boolean; enabled:(module:string)=>boolean;
  onNavigate:(view:string)=>void; onTasks:()=>void; onChat:(id:string)=>void;
  onMeeting:(id:string)=>void; onCompose:()=>void;
};
type Icon=ComponentType<{size?:number;strokeWidth?:number}>;
const localDate=(d:Date)=>[d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');
const shortDate=(value:string)=>new Date(value.length===10?value+'T12:00:00':value).toLocaleDateString(undefined,{month:'short',day:'numeric'});
const time=(value:string)=>new Date(value).toLocaleTimeString(undefined,{hour:'numeric',minute:'2-digit'});
const chatName=(chat:ChatThread,userId:string)=>chat.kind==='group'?chat.title:chat.participants.find(p=>p.user.id!==userId)?.user.full_name||chat.title||'Direct chat';

export default function WorkspaceOverview({workspaceId,userId,userName,admin,enabled,onNavigate,onTasks,onChat,onMeeting,onCompose}:Props){
  const [summary,setSummary]=useState<WorkspaceOverviewData|null>(null);
  const [chats,setChats]=useState<ChatThread[]|null>(null);
  const [meetings,setMeetings]=useState<MeetingRecord[]|null>(null);
  const [mail,setMail]=useState<MailMessage[]|null>(null);
  const [unreadMail,setUnreadMail]=useState<number|null>(null);
  const [folder,setFolder]=useState<FolderId>('inbox');
  const [mailState,setMailState]=useState<'loading'|'ready'|'disconnected'|'error'>('loading');
  const [failed,setFailed]=useState<string[]>([]);
  const [version,setVersion]=useState(0);
  const summaryScope=useRef<string|null>(null),mailScope=useRef<string|null>(null);
  const [meetingNotices,setMeetingNotices]=useState<import('./api').MeetingNotice[]|null>(null);
  useWorkspaceLiveRefresh(()=>setVersion(v=>v+1),Boolean(workspaceId),20000);
  const [busyTask,setBusyTask]=useState('');
  const [taskError,setTaskError]=useState('');
  // A stable primitive list keeps requests independent of parent renders.
  const hasChats=enabled('chats'),hasMeetings=enabled('meetings')||enabled('calendar'),hasMail=enabled('email'),hasTasks=enabled('tasks'),hasFiles=enabled('files');
  useEffect(()=>{
    let active=true;
    const scope=JSON.stringify([workspaceId,userId,admin,hasChats,hasMeetings,hasTasks,hasFiles]);
    if(summaryScope.current!==scope){summaryScope.current=scope;setSummary(null);setChats(null);setMeetings(null);setMeetingNotices(null);setTaskError('');}
    setFailed([]);
    if(!workspaceId)return()=>{active=false;};
    const load=<T,>(name:string,promise:Promise<T>,save:(value:T)=>void)=>{
      void promise.then(value=>{if(active)save(value);}).catch(()=>{if(active)setFailed(old=>[...old,name]);});
    };
    if(hasTasks||admin||hasFiles)load('tasks',api.workspaceOverview(),setSummary);
    if(hasChats)load('chats',api.chats(),r=>setChats(r.filter(c=>!c.archived_at).sort((a,b)=>b.updated_at.localeCompare(a.updated_at))));
    if(hasMeetings){
      const start=new Date();start.setHours(0,0,0,0);
      const end=new Date(start);end.setDate(end.getDate()+7);
      load('meetings',meetingsApi.list(start.toISOString(),end.toISOString()),r=>setMeetings(r.results.filter(m=>!m.cancelled&&!m.is_chat_call&&new Date(m.ends_at).getTime()>Date.now()).sort((a,b)=>a.starts_at.localeCompare(b.starts_at))));
      if(!admin)load('meeting activity',meetingsApi.notificationHistory(),r=>setMeetingNotices(r.results));
    }
    return()=>{active=false;};
  },[workspaceId,userId,admin,hasChats,hasMeetings,hasTasks,hasFiles,version]);
  useEffect(()=>{
    let active=true;const controller=new AbortController();
    const scope=JSON.stringify([workspaceId,folder,hasMail]);
    if(mailScope.current!==scope){mailScope.current=scope;setMail(null);setUnreadMail(null);setMailState('loading');}
    if(!workspaceId||!hasMail){setMailState('disconnected');return()=>controller.abort();}
    void mailApi.accounts(controller.signal).then(async accounts=>{
      const account=accounts.find(a=>!a.needs_reconnect);
      if(!account){if(active)setMailState('disconnected');return;}
      const [page,folders]=await Promise.all([
        mailApi.messages(account.id,folder,'','',controller.signal),
        mailApi.folders(account.id,controller.signal)
      ]);
      if(active){setMail(page.results);setUnreadMail(folders.find(f=>f.id==='inbox')?.unread??0);setMailState('ready');}
    }).catch(()=>{if(active)setMailState('error');});
    return()=>{active=false;controller.abort();};
  },[workspaceId,folder,hasMail,version]);

  const today=localDate(new Date());
  const todays=(meetings||[]).filter(m=>localDate(new Date(m.starts_at))===today);
  const upcoming=admin?(meetings||[]):todays;
  const unread=(chats||[]).reduce((sum,c)=>sum+c.unread_count,0);
  const activeMembers=summary?.active_employees;
  const metrics:Array<{icon:Icon;value:number|string;label:string;action:()=>void}> = admin?[
    {icon:Users,value:activeMembers??'—',label:'Active employees',action:()=>onNavigate('members')},
    {icon:CheckSquare,value:summary?.open_tasks??'—',label:'Open tasks',action:onTasks},
    {icon:CalendarDays,value:meetings?(meetings.length):'—',label:'Meetings this week',action:()=>onNavigate('meetings')},
    {icon:MessageCircle,value:chats?unread:'—',label:'My unread chats',action:()=>onNavigate('chats')}
  ]:[
    {icon:CheckSquare,value:summary?.open_tasks??'—',label:'My open tasks',action:onTasks},
    {icon:CalendarDays,value:meetings?todays.length:'—',label:"Today's meetings",action:()=>onNavigate(enabled('meetings')?'meetings':'calendar')},
    {icon:Mail,value:unreadMail??'—',label:'Unread emails',action:()=>onNavigate('inbox')},
    {icon:MessageCircle,value:chats?unread:'—',label:'Unread chats',action:()=>onNavigate('chats')}
  ];
  const visibleMetrics=metrics.filter(m=>m.icon===Users||(m.icon===CheckSquare&&hasTasks)||
    (m.icon===CalendarDays&&hasMeetings)||(m.icon===Mail&&hasMail)||(m.icon===MessageCircle&&hasChats));
  const departments=summary?.departments||[];
  const taskRows=summary?.tasks||[];
  async function toggleTask(task:EmployeeTask){
    if(!task.can_update_status||busyTask)return;
    setBusyTask(task.id);setTaskError('');
    try{const updated=await api.updateEmployeeTask(task.id,{status:'done'});setSummary(old=>old?{...old,open_tasks:Math.max(0,old.open_tasks-1),tasks:old.tasks.filter(t=>t.id!==updated.id)}:null);setVersion(v=>v+1);}
    catch(e){setTaskError(e instanceof Error?e.message:'Could not update task.');}
    finally{setBusyTask('');}
  }
  function state(name:string,loaded:boolean,empty:string){
    if(!admin&&loaded&&!failed.includes(name)){
      const EmptyIcon=name==='tasks'?CheckSquare:name==='meetings'?CalendarDays:MessageCircle;
      return <div className="wo-personal-empty"><span className="wo-personal-empty-icon"><EmptyIcon size={23} strokeWidth={1.7} aria-hidden="true"/></span><p className="wo-empty">{empty}</p></div>;
    }
    return <p className="wo-empty">{failed.includes(name)?'Could not load. Use refresh to try again.':loaded?empty:'Loading…'}</p>;
  }
  return <section className={'workspace-overview'+(!admin?' personal-workspace-overview':'')}>
    <div className="wo-heading"><div><h1>{admin?'Workspace overview':'My workspace'}</h1>
      <p>{admin?"Your team’s activity, workload, and upcoming schedule.":'Your work, meetings, messages, and tasks in one place.'}</p>
      {!admin&&<p className="pw-welcome">{userName?'Welcome, '+userName+' · ':''}{new Date().toLocaleDateString(undefined,{weekday:'long',day:'numeric',month:'long',year:'numeric'})}</p>}</div>
      <button type="button" className="wo-refresh" title="Refresh dashboard" aria-label="Refresh dashboard" onClick={()=>setVersion(v=>v+1)}><RefreshCw size={18}/></button>
    </div>
    <div className="wo-metrics">{visibleMetrics.map(({icon:Icon,value,label,action})=><button type="button" key={label} onClick={action}>
      {admin?<Icon size={27} strokeWidth={1.8}/>:<span className="wo-personal-metric-icon"><Icon size={23} strokeWidth={1.8}/></span>}<span className="wo-metric-copy"><strong>{value}</strong><small>{label}</small></span>{!admin&&<ArrowRight className="wo-metric-arrow" size={16} aria-hidden="true"/>}
    </button>)}</div>
    {!admin&&<PersonalOverviewExtras section="top" summary={summary} chats={chats} meetings={meetings} meetingNotices={meetingNotices} enabled={enabled} failed={failed} userId={userId} onNavigate={onNavigate} onTasks={onTasks} onChat={onChat} onMeeting={onMeeting}/>}
    <div className={'wo-overview-content'+(!admin&&!hasMail&&hasChats&&(hasTasks||hasMeetings)?' wo-personal-split':'')}>
    {(hasTasks||hasMeetings)&&<div className="wo-grid">
      {hasTasks&&<section className="wo-card"><div className="wo-card-head"><h2>{!admin&&<span className="wo-personal-card-icon"><CheckSquare size={18} aria-hidden="true"/></span>}{admin?'Team workload':'My tasks'}</h2><button className="wo-link" onClick={onTasks}>{admin?'View tasks':'View all'} <ArrowRight size={14}/></button></div>
      {admin?(departments.length?departments.slice(0,5).map(dept=>{
        const incomplete=dept.open_tasks;
        const percent=dept.total_tasks?Math.round(incomplete/dept.total_tasks*100):0;
        return <div className="wo-workload" key={dept.id}><div><strong>{dept.name}</strong><span>{incomplete} open / {dept.total_tasks}</span></div>
          <div className="wo-progress"><span style={{width:percent+'%'}}/></div></div>;
      }):state('tasks',Boolean(summary),'No departments yet.')):
      taskRows.length?taskRows.slice(0,5).map(t=><div className="wo-task" key={t.id}>
        <input type="checkbox" aria-label={'Complete '+t.title} disabled={!t.can_update_status||Boolean(busyTask)} checked={false} onChange={()=>void toggleTask(t)}/>
        <button className="wo-row-title" onClick={onTasks}>{t.title}</button><span className="wo-date">{t.due_date?shortDate(t.due_date):'No due date'}</span>
      </div>):state('tasks',Boolean(summary),'No open tasks assigned to you.')}
      {taskError&&<p role="alert" className="wo-empty">{taskError}</p>}
      </section>}
      {hasMeetings&&<section className="wo-card"><div className="wo-card-head"><h2>{!admin&&<span className="wo-personal-card-icon"><CalendarDays size={18} aria-hidden="true"/></span>}{admin?'Upcoming meetings':"Today’s schedule"}</h2>
        <button className="wo-link" onClick={()=>onNavigate(enabled('calendar')?'calendar':'meetings')}>View calendar <ArrowRight size={14}/></button></div>
        {upcoming.length?upcoming.slice(0,3).map(m=><div className="wo-meeting" key={m.id}><span className="wo-timeline-dot"/>
          <div><small>{admin?shortDate(m.starts_at)+' · ':''}{time(m.starts_at)} – {time(m.ends_at)}</small><strong>{m.title}</strong><EmployeeIdentity person={m.organizer}/></div>
          <button type="button" className="wo-outline" onClick={()=>onMeeting(m.id)}><Video size={15}/> Open</button>
        </div>):state('meetings',Boolean(meetings),admin?'No upcoming meetings this week.':'No remaining meetings today.')}
      </section>}
    </div>}
    {hasMail&&<section className="wo-card wo-mail"><div className="wo-card-head wo-mail-head"><h2><Mail size={23}/> Email inbox</h2>
      <div className="wo-tabs" role="tablist" aria-label="Email folders">{(['inbox','sent','drafts'] as const).map(f=><button role="tab" aria-selected={folder===f} key={f} onClick={()=>setFolder(f)}>{f[0].toUpperCase()+f.slice(1)}</button>)}</div>
      <div className="wo-mail-actions"><button className="wo-link" onClick={()=>onNavigate('inbox')}>View inbox</button><button className="wo-outline" onClick={onCompose}><Pencil size={15}/> Compose</button></div></div>
      {mailState==='ready'?(mail?.length?mail.slice(0,3).map(m=><button className="wo-email-row" key={m.id} onClick={()=>onNavigate('inbox')}>
        <span className={'wo-unread-dot'+(!m.is_read?' unread':'')}/><strong>{m.sender_name||m.sender||'Draft'}</strong>
        <span className="wo-email-copy"><b>{m.subject||'(No subject)'}</b><small>{m.preview}</small></span><time>{shortDate(m.date)}</time>
      </button>):<p className="wo-empty">No messages in this folder.</p>):<p className="wo-empty">{mailState==='loading'?'Loading email…':mailState==='disconnected'?'Connect a mailbox in Email inbox to see messages.':'Email is unavailable. Refresh to try again.'}</p>}
    </section>}
    {admin&&hasChats?<section className="wo-card"><div className="wo-card-head"><h2>Department overview</h2><button className="wo-link" onClick={()=>onNavigate('departments')}>View departments <ArrowRight size={14}/></button></div>
      {departments.length?<div className="wo-departments">{departments.map(d=><button key={d.id} onClick={()=>onNavigate('departments')}><Layers size={20}/><strong>{d.name}</strong><b>{d.employees}</b><small>Employees</small></button>)}</div>:state('tasks',Boolean(summary),'No departments yet.')}
    </section>:hasChats&&<section className="wo-card wo-personal-recent"><div className="wo-card-head"><h2><span className="wo-personal-card-icon"><MessageCircle size={18} aria-hidden="true"/></span>Recent chats</h2><button className="wo-link" onClick={()=>onNavigate('chats')}>View all <ArrowRight size={14}/></button></div>
      {chats?.length?chats.slice(0,4).map(c=><button className="wo-chat-row" key={c.id} onClick={()=>onChat(c.id)}>
        {c.kind==='group'?<span className="wo-avatar" aria-hidden="true"><Users size={19}/></span>:<EmployeePhoto className="wo-avatar" person={c.participants.find(p=>p.user.id!==userId)?.user||{full_name:chatName(c,userId)}}/>}<span><strong>{chatName(c,userId)}</strong>{c.kind==='direct'&&<EmployeeMeta person={c.participants.find(p=>p.user.id!==userId)?.user}/>}<small>{c.kind==='group'?'Group conversation':'Direct conversation'}</small></span><time>{shortDate(c.updated_at)}</time><ArrowRight className="wo-chat-arrow" size={14} aria-hidden="true"/>
      </button>):state('chats',Boolean(chats),'No recent chats yet.')}
    </section>}
    {!hasTasks&&!hasMeetings&&!hasMail&&!admin&&<p className="wo-empty">Your workspace modules will appear here when enabled.</p>}
    </div>
    {!admin&&<PersonalOverviewExtras section="details" summary={summary} chats={chats} meetings={meetings} meetingNotices={meetingNotices} enabled={enabled} failed={failed} userId={userId} onNavigate={onNavigate} onTasks={onTasks} onChat={onChat} onMeeting={onMeeting}/>}
  </section>;
}
