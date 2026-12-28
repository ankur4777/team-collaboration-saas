import EmployeeIdentity,{type IdentityPerson} from './EmployeeIdentity';
import {Activity,AlertCircle,ArrowRight,CalendarDays,CheckCircle2,CheckSquare,Clock,FolderOpen,ListTodo,MessageCircle,Settings2,Users,Video} from 'lucide-react';
import type {ReactNode} from 'react';
import type {WorkspaceOverviewData,ChatThread,MeetingRecord,MeetingNotice} from './api';
import './PersonalOverviewExtras.css';

type Props={section:'top'|'details';summary:WorkspaceOverviewData|null;chats:ChatThread[]|null;meetings:MeetingRecord[]|null;meetingNotices:MeetingNotice[]|null;enabled:(module:string)=>boolean;failed:string[];userId:string;onNavigate:(view:string)=>void;onTasks:()=>void;onChat:(id:string)=>void;onMeeting:(id:string)=>void};
const dateLabel=(date:string)=>new Date(date.length===10?date+'T12:00:00':date).toLocaleDateString(undefined,{month:'short',day:'numeric'});
const localDay=()=>{const d=new Date();return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');};
function Card({title,icon,action,children}:{title:string;icon:ReactNode;action?:()=>void;children:ReactNode}){
  return <section className="wo-card pw-extra-card"><div className="wo-card-head"><h2><span className="wo-personal-card-icon">{icon}</span>{title}</h2>{action&&<button type="button" className="wo-link" onClick={action}>View all <ArrowRight size={14}/></button>}</div>{children}</section>;
}
export default function PersonalOverviewExtras({section,summary,chats,meetings,meetingNotices,enabled,failed,userId,onNavigate,onTasks,onChat,onMeeting}:Props){
  const tasks=enabled('tasks'),files=enabled('files'),chat=enabled('chats'),meeting=enabled('meetings')||enabled('calendar');
  const stats=tasks?summary?.task_stats:undefined;
  const showMeetings=()=>onNavigate(enabled('meetings')?'meetings':'calendar');
  const waiting=(errorKey='tasks')=> <p className="wo-empty">{failed.includes(errorKey)?'Could not refresh. Try Refresh dashboard.':summary?'Not available.':'Loading…'}</p>;
  if(section==='top'){
    const metrics=[
      ...(tasks?[{label:'Total tasks',value:stats?.total,icon:ListTodo,action:onTasks},{label:'Completed tasks',value:stats?.completed,icon:CheckCircle2,action:onTasks},{label:'Pending tasks',value:stats?.pending,icon:Clock,action:onTasks},{label:'Overdue tasks',value:stats?.overdue,icon:AlertCircle,action:onTasks}]:[]),
      ...(meeting?[{label:'Upcoming meetings (7 days)',value:meetings?.length,icon:Video,action:showMeetings}]:[]),
      ...(files?[{label:'Shared files',value:summary?.shared_file_count,icon:FolderOpen,action:()=>onNavigate('files')}]:[]),
    ];
    const shortcuts=[
      ...(tasks?[{label:'Tasks',icon:CheckSquare,action:onTasks}]:[]),
      ...(chat?[{label:'Chats & Groups',icon:MessageCircle,action:()=>onNavigate('chats')}]:[]),
      ...(enabled('meetings')?[{label:'Meetings',icon:Video,action:showMeetings}]:[]),
      ...(enabled('calendar')?[{label:'Calendar',icon:CalendarDays,action:()=>onNavigate('calendar')}]:[]),
      ...(files?[{label:'Shared files',icon:FolderOpen,action:()=>onNavigate('files')}]:[]),
      ...(enabled('members')?[{label:'Employees',icon:Users,action:()=>onNavigate('members')}]:[]),
      {label:'Settings',icon:Settings2,action:()=>onNavigate('settings')},
    ];
    return <div className="pw-top-extras">{metrics.length>0&&<div className="pw-stat-grid">{metrics.map(({label,value,icon:Icon,action})=><button type="button" className="pw-stat" key={label} onClick={action}><span className="wo-personal-metric-icon"><Icon size={20}/></span><span><strong>{value??'—'}</strong><small>{label}</small></span></button>)}</div>}
      <Card title="Quick actions" icon={<ArrowRight size={18}/>}><div className="pw-shortcuts">{shortcuts.map(({label,icon:Icon,action})=><button type="button" key={label} onClick={action}><Icon size={20}/><span>{label}</span></button>)}</div></Card>
    </div>;
  }
  const percent=stats&&stats.total?Math.round(stats.completed/stats.total*100):0;
  const weekly=summary?.weekly_completed;
  const max=Math.max(1,...(weekly||[]).map(d=>d.count));
  const entries:{key:string;title:string;detail:string;date:string;action:()=>void;person?:IdentityPerson}[]=[];
  if(tasks)for(const t of summary?.recent_assignments||[])entries.push({key:'task:'+t.id,title:t.title,detail:'Task assigned',date:t.created_at,action:onTasks});
  if(chat)for(const c of chats||[]){if(!c.latest_incoming)continue;entries.push({key:'chat:'+c.id,title:c.kind==='group'?c.title:c.participants.find(p=>p.user.id!==userId)?.user.full_name||c.title||'Direct chat',detail:'Recent incoming message',person:c.kind==='direct'?c.participants.find(p=>p.user.id!==userId)?.user:undefined,date:c.latest_incoming.created_at,action:()=>onChat(c.id)});}
  if(files)for(const f of summary?.recent_files||[])entries.push({key:'file:'+f.id,title:f.name,detail:'File uploaded by '+f.uploaded_by,person:f.uploader,date:f.created_at,action:()=>onNavigate('files')});
  if(meeting)for(const m of meetingNotices||[]){if(!m.created_at)continue;entries.push({key:'meeting:'+m.id,title:m.title,detail:m.kind==='cancelled'?'Meeting cancelled':m.kind==='updated'?'Meeting updated':m.kind==='response'?'Meeting response':'Meeting notice',date:m.created_at,action:()=>onMeeting(m.id)});}
  entries.sort((a,b)=>Date.parse(b.date)-Date.parse(a.date));
  const activityLoading=(tasks||files)&&!summary||chat&&chats===null||meeting&&meetingNotices===null;
  return <div className="pw-detail-grid">
    {tasks&&<Card title="My task progress" icon={<CheckCircle2 size={18}/>} action={onTasks}>{stats?<><div className="pw-progress-summary"><svg viewBox="0 0 120 120" className="pw-donut" role="img" aria-label={percent+' percent completed'}>
      <circle cx="60" cy="60" r="48" fill="none" stroke="#e8edf3" strokeWidth="12"/>
      {stats.total>0&&[{count:stats.completed,offset:0,style:'pw-completed'},{count:stats.pending,offset:stats.completed,style:'pw-pending'},{count:stats.overdue,offset:stats.completed+stats.pending,style:'pw-overdue'}].map(s=><circle key={s.style} className={s.style} cx="60" cy="60" r="48" pathLength="100" fill="none" strokeWidth="12" strokeDasharray={s.count/stats.total*100+' 100'} strokeDashoffset={-s.offset/stats.total*100} transform="rotate(-90 60 60)"/>)}
      <text x="60" y="57" textAnchor="middle" className="pw-donut-value">{percent}%</text><text x="60" y="72" textAnchor="middle" className="pw-donut-caption">Completed</text></svg>
      <div className="pw-legend">{[{label:'Completed',value:stats.completed,style:'pw-completed'},{label:'Pending (not overdue)',value:stats.pending,style:'pw-pending'},{label:'Overdue',value:stats.overdue,style:'pw-overdue'}].map(item=><div key={item.label}><i className={item.style}/><span>{item.label}</span><strong>{item.value}</strong></div>)}</div></div><p className="pw-note">All tasks assigned to you · {stats.total} total</p></>:waiting()}</Card>}
    {tasks&&<Card title="Weekly productivity" icon={<Activity size={18}/>}>{weekly?<><p className="pw-note">Tasks currently completed · recorded completion dates this week</p><div className="pw-week-bars" aria-label="Task completions by day">{weekly.map(day=><div key={day.date} className="pw-day"><strong>{day.count}</strong><div className="pw-bar-track"><span style={{height:day.count/max*100+'%'}}/></div><small>{new Date(day.date+'T12:00:00').toLocaleDateString(undefined,{weekday:'short'})}</small></div>)}</div>{Boolean(stats?.undated_completed)&&<p className="pw-note">Older completions without recorded dates are excluded.</p>}</>:waiting()}</Card>}
    {tasks&&<Card title="Upcoming deadlines" icon={<Clock size={18}/>} action={onTasks}>{summary?.deadline_tasks?.length?summary.deadline_tasks.map(t=><button type="button" key={t.id} className="pw-list-row" onClick={onTasks}><span><strong>{t.title}</strong><small>{t.due_date<localDay()?'Overdue':'Due '+dateLabel(t.due_date)}</small></span><time>{dateLabel(t.due_date)}</time></button>):summary?.deadline_tasks?<p className="wo-empty">No upcoming or overdue deadlines.</p>:waiting()}</Card>}
    {files&&<Card title="Recent shared files" icon={<FolderOpen size={18}/>} action={()=>onNavigate('files')}>{summary?.recent_files?.length?summary.recent_files.map(f=><button type="button" className="pw-list-row" key={f.id} onClick={()=>onNavigate('files')}><span><strong>{f.name}</strong><small>{f.uploader?<EmployeeIdentity person={f.uploader}/>:f.uploaded_by}</small></span><time>{dateLabel(f.created_at)}</time></button>):summary?.recent_files?<p className="wo-empty">No shared files available.</p>:waiting()}</Card>}
    {(tasks||chat||files||meeting)&&<Card title="Recent activity" icon={<Activity size={18}/>}>{entries.length?entries.slice(0,6).map(row=><button type="button" key={row.key} className="pw-list-row" onClick={row.action}><span>{row.person&&row.title===row.person.full_name?<EmployeeIdentity person={row.person}/>:<strong>{row.title}</strong>}<small>{row.detail}</small>{row.person&&row.title!==row.person.full_name&&<EmployeeIdentity person={row.person}/>}</span><time>{dateLabel(row.date)}</time></button>):<p className="wo-empty">{failed.length?'Some activity could not be loaded.':activityLoading?'Loading activity…':'No recent activity.'}</p>}<p className="pw-note">Latest available workspace records, not a complete audit log.</p></Card>}
  </div>;
}
