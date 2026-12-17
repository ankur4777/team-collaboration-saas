import {useEffect,useState} from 'react';
import {ArrowRight,CalendarDays,CheckSquare,RefreshCw,ShieldCheck,Users,MessageSquare,Video} from 'lucide-react';
import {hodApi,type HodInfo,type HodModule,type HodTask,type HodMeeting,type HodGroup} from './api';

type Destination=HodModule|'access';
type Props={info:HodInfo;onNavigate:(tab:Destination)=>void;onRefresh:()=>void};
const dateLabel=(value:string)=>new Date(value.length===10?value+'T12:00:00':value).toLocaleDateString(undefined,{month:'short',day:'numeric'});
const timeLabel=(value:string)=>new Date(value).toLocaleTimeString(undefined,{hour:'numeric',minute:'2-digit'});
const day=(value:Date)=>value.toDateString();

export default function HodDashboard({info,onNavigate,onRefresh}:Props){
  const [tasks,setTasks]=useState<HodTask[]|null>(null);
  const [meetings,setMeetings]=useState<HodMeeting[]|null>(null);
  const [groups,setGroups]=useState<HodGroup[]|null>(null);
  const [errors,setErrors]=useState<string[]>([]);
  const [version,setVersion]=useState(0);
  const hasTasks=info.modules.includes('tasks'),hasMeetings=info.modules.includes('meetings'),hasCalendar=info.modules.includes('calendar'),hasChats=info.modules.includes('chats');
  useEffect(()=>{
    let active=true;
    setTasks(null);setMeetings(null);setGroups(null);setErrors([]);
    const load=<T,>(name:string,promise:Promise<{results:T[]}>,save:(rows:T[])=>void)=>{
      void promise.then(data=>{if(active)save(data.results);}).catch(()=>{if(active)setErrors(old=>[...old,name]);});
    };
    if(hasTasks)load('tasks',hodApi.tasks(),setTasks);
    if(hasMeetings||hasCalendar)load('meetings',hasMeetings?hodApi.meetings():hodApi.calendar(),setMeetings);
    if(hasChats)load('groups',hodApi.groups(),setGroups);
    return()=>{active=false;};
  },[info.department_id,hasTasks,hasMeetings,hasCalendar,hasChats,version]);
  const today=(meetings||[]).filter(m=>!m.cancelled&&day(new Date(m.starts_at))===day(new Date())&&Date.parse(m.ends_at)>Date.now()).sort((a,b)=>a.starts_at.localeCompare(b.starts_at));
  const open=(tasks||[]).filter(t=>t.status!=='done');
  const metrics=[
    ...(info.modules.includes('employees')?[{icon:Users,label:'Department employees',value:info.stats?.employees,tab:'employees' as const}]:[]),
    ...(hasTasks?[{icon:CheckSquare,label:'Open tasks',value:info.stats?.open_tasks,tab:'tasks' as const}]:[]),
    ...(hasMeetings||hasCalendar?[{icon:CalendarDays,label:"Today's meetings",value:meetings?today.length:undefined,tab:hasMeetings?'meetings' as const:'calendar' as const}]:[]),
    ...(hasChats?[{icon:MessageSquare,label:'Department groups',value:groups?.length,tab:'chats' as const}]:[]),
  ];
  const links:Array<{id:Destination;label:string}>=[
    {id:'employees',label:'Employees'},{id:'tasks',label:'Tasks'},{id:'reports',label:'Reports'},
    {id:'meetings',label:'Meetings'},{id:'calendar',label:'Calendar'},{id:'files',label:'Shared files'},
    {id:'invitations',label:'Invite employee'},{id:'chats',label:'Chats & Groups'}
  ];
  const state=(name:string,loaded:boolean,empty:string)=><p className="wo-empty">{errors.includes(name)?'Could not load. Refresh to try again.':loaded?empty:'Loading…'}</p>;
  return <section className="workspace-overview hod-overview">
    <div className="wo-heading"><div><h1>Department workspace</h1><p>{info.department_name} · Your department’s tasks, schedule and conversations.</p></div>
      <button type="button" className="wo-refresh" aria-label="Refresh dashboard" title="Refresh dashboard" onClick={()=>{setVersion(v=>v+1);onRefresh();}}><RefreshCw size={18}/></button></div>
    {metrics.length>0&&<div className="wo-metrics">{metrics.map(({icon:Icon,label,value,tab})=><button type="button" key={label} onClick={()=>onNavigate(tab)}><Icon size={27} strokeWidth={1.8}/><span><strong>{value??'—'}</strong><small>{label}</small></span></button>)}</div>}
    {(hasTasks||hasMeetings||hasCalendar)&&<div className="wo-grid">
      {hasTasks&&<section className="wo-card"><div className="wo-card-head"><h2>Department tasks</h2><button type="button" className="wo-link" onClick={()=>onNavigate('tasks')}>View all <ArrowRight size={14}/></button></div>
        {open.length?open.slice(0,5).map(t=><div className="wo-task" key={t.id}><button type="button" className="wo-row-title" onClick={()=>onNavigate('tasks')}>{t.title}<small className="hod-task-assignee">{t.assignee_name}</small></button><span className="wo-date">{t.due_date?dateLabel(t.due_date):'No due date'}</span></div>):state('tasks',tasks!==null,'No open department tasks.')}
      </section>}
      {(hasMeetings||hasCalendar)&&<section className="wo-card"><div className="wo-card-head"><h2>Today’s schedule</h2><button type="button" className="wo-link" onClick={()=>onNavigate(hasCalendar?'calendar':'meetings')}>View schedule <ArrowRight size={14}/></button></div>
        {today.length?today.slice(0,3).map(m=><div className="wo-meeting" key={m.id}><span className="wo-timeline-dot"/><div><small>{timeLabel(m.starts_at)} – {timeLabel(m.ends_at)}</small><strong>{m.title}</strong></div><button type="button" className="wo-outline" onClick={()=>onNavigate(hasMeetings?'meetings':'calendar')}><Video size={15}/> Open</button></div>):state('meetings',meetings!==null,'No remaining meetings today.')}
      </section>}
    </div>}
    {hasChats&&<section className="wo-card"><div className="wo-card-head"><h2>Department groups</h2><button type="button" className="wo-link" onClick={()=>onNavigate('chats')}>View all <ArrowRight size={14}/></button></div>
      {groups?.length?groups.slice(0,4).map(g=><button type="button" className="wo-chat-row" key={g.id} onClick={()=>onNavigate('chats')}><span className="wo-avatar"><MessageSquare size={18}/></span><span><strong>{g.title}</strong><small>{g.member_ids.length} members</small></span></button>):state('groups',groups!==null,'No department groups yet.')}
    </section>}
    <section className="wo-card"><div className="wo-card-head"><h2>Department tools</h2></div><div className="hod-tool-links">
      {links.filter(l=>l.id!=='access'&&info.modules.includes(l.id)).map(l=><button key={l.id} type="button" className="wo-outline" onClick={()=>onNavigate(l.id)}>{l.label}</button>)}
      {info.modules.includes('employees')&&<button type="button" className="wo-outline" onClick={()=>onNavigate('access')}><ShieldCheck size={16}/> Module access</button>}
    </div></section>
  </section>;
}
