import {useEffect,useMemo,useState} from 'react';
import {Activity,Building2,CalendarDays,ChartNoAxesCombined,Download,FileText,FolderOpen,MessageCircle,RefreshCw,Users} from 'lucide-react';
import {api,type WorkspaceReports} from './api';
import './WorkspaceReports.css';

const errorText=(error:unknown)=>error instanceof Error?error.message:'Could not load workspace reports';
const csvCell=(value:unknown)=>'"'+String(value??'').replace(/"/g,'""')+'"';
const formatBytes=(bytes:number)=>{
  if(bytes<1024)return bytes+' B';
  const units=['KB','MB','GB','TB'];let value=bytes/1024,index=0;
  while(value>=1024&&index<units.length-1){value/=1024;index++;}
  return value.toFixed(value>=10?0:1)+' '+units[index];
};

export default function WorkspaceReportsPanel({workspaceId,onOpenDeletedHistory}:{workspaceId:string;onOpenDeletedHistory:()=>void}){
  const [days,setDays]=useState(30);
  const [data,setData]=useState<WorkspaceReports|null>(null);
  const [loading,setLoading]=useState(true);
  const [error,setError]=useState('');
  const [version,setVersion]=useState(0);
  useEffect(()=>{
    let active=true;setLoading(true);setError('');
    api.workspaceReports(days).then(report=>{if(active)setData(report);})
      .catch(reason=>{if(active)setError(errorText(reason));})
      .finally(()=>{if(active)setLoading(false);});
    return()=>{active=false;};
  },[workspaceId,days,version]);
  const chartDays=useMemo(()=>data?.daily.slice(-14)||[],[data]);
  const maxActivity=Math.max(1,...chartDays.map(day=>day.chat_messages+day.channel_messages));
  const metrics=data?[
    {label:'Employees',value:data.people.employees,detail:`${data.people.recently_active} active in this period · ${data.people.online} online now`,icon:Users},
    {label:'Conversations',value:data.conversations.total,detail:`${data.conversations.direct} direct chats · ${data.conversations.groups} groups`,icon:MessageCircle},
    {label:'Messages in period',value:data.conversations.recent_messages,detail:`${days}-day workspace activity`,icon:Activity},
    {label:'Tasks completed',value:data.tasks.done,detail:`${data.tasks.overdue} overdue · ${data.tasks.in_progress} in progress`,icon:ChartNoAxesCombined},
    {label:'Shared files',value:data.files.shared_files,detail:`${data.files.recent} added in this period · ${formatBytes(data.files.storage_bytes)} stored`,icon:FolderOpen},
    {label:'Meetings',value:data.meetings.total,detail:`${data.meetings.upcoming} upcoming · ${data.meetings.recent} created in this period`,icon:CalendarDays},
  ]:[];
  const downloadCsv=()=>{
    if(!data)return;
    const rows=[
      ['Workspace report',data.workspace],
      ['Generated',new Date(data.as_of).toLocaleString()],
      ['Period (days)',data.window_days],
      [],
      ['Metric','Value'],
      ['Employees',data.people.employees],
      ['Active accounts',data.people.active],
      ['Inactive accounts',data.people.inactive],
      ['Active during period',data.people.recently_active],
      ['Online now',data.people.online],
      ['Departments',data.structure.departments],
      ['Teams',data.structure.teams],
      ['Channels',data.structure.channels],
      ['Direct chats',data.conversations.direct],
      ['Groups',data.conversations.groups],
      ['All conversations',data.conversations.total],
      ['Messages in period',data.conversations.recent_messages],
      ['Tasks to do',data.tasks.to_do],
      ['Tasks in progress',data.tasks.in_progress],
      ['Tasks completed',data.tasks.done],
      ['Overdue tasks',data.tasks.overdue],
      ['Meetings',data.meetings.total],
      ['Upcoming meetings',data.meetings.upcoming],
      ['Shared files',data.files.shared_files],
      ['Attachments',data.files.attachments],
      ['Storage bytes',data.files.storage_bytes],
      [],
      ['Date','Chat messages','Channel messages','Tasks created','Meetings created','Files shared'],
      ...data.daily.map(day=>[day.date,day.chat_messages,day.channel_messages,day.tasks_created,day.meetings_created,day.files_shared]),
    ];
    const csv=rows.map(row=>row.map(csvCell).join(',')).join('\r\n');
    const url=URL.createObjectURL(new Blob(['\ufeff'+csv],{type:'text/csv;charset=utf-8'}));
    const link=document.createElement('a');link.href=url;link.download=`workspace-report-${days}-days.csv`;
    document.body.appendChild(link);link.click();link.remove();window.setTimeout(()=>URL.revokeObjectURL(url),30000);
  };
  return <section className="workspace-reports">
    <header className="wr-heading">
      <div><span className="wr-eyebrow">WORKSPACE INSIGHTS</span><h1>Reports</h1><p>People, communication, tasks, files, and meetings for {data?.workspace||'this workspace'}.</p></div>
      <div className="wr-actions">
        <label className="wr-period">Period<select value={days} onChange={event=>setDays(Number(event.target.value))}><option value={7}>Last 7 days</option><option value={30}>Last 30 days</option><option value={90}>Last 90 days</option></select></label>
        <button type="button" className="outline-button" disabled={loading} onClick={()=>setVersion(current=>current+1)}><RefreshCw size={15}/> Refresh</button>
        <button type="button" className="primary-button" disabled={!data} onClick={downloadCsv}><Download size={15}/> Export CSV</button>
      </div>
    </header>
    {error&&<p className="wr-error" role="alert">{error}</p>}
    {loading&&!data?<div className="wr-state"><span className="wr-spinner"/><strong>Loading workspace reports…</strong></div>
      :data?<>
        <div className="wr-meta"><span>{data.workspace}</span><span>Updated {new Date(data.as_of).toLocaleString()}</span></div>
        <div className="wr-metrics">{metrics.map(metric=><article className="wr-metric" key={metric.label}>
          <span className="wr-metric-icon"><metric.icon size={19}/></span><div><small>{metric.label}</small><strong>{metric.value.toLocaleString()}</strong><p>{metric.detail}</p></div>
        </article>)}</div>
        <div className="wr-grid">
          <section className="wr-card wr-activity">
            <div className="wr-card-head"><div><h2>Message activity</h2><p>Daily messages across chats and channels</p></div><span className="wr-period-badge">Last {days} days</span></div>
            {chartDays.length?<><div className="wr-chart" role="img" aria-label="Daily chat and channel message activity">
              {chartDays.map(day=><div className="wr-chart-day" key={day.date} title={`${day.date}: ${day.chat_messages} chat, ${day.channel_messages} channel messages`}>
                <div className="wr-bars"><i className="wr-bar-chat" style={{height:Math.max(2,day.chat_messages/maxActivity*100)+'%'}}/><i className="wr-bar-channel" style={{height:Math.max(2,day.channel_messages/maxActivity*100)+'%'}}/></div>
                <small>{day.date.slice(5)}</small>
              </div>)}
            </div><div className="wr-legend"><span><i className="wr-bar-chat"/>Chats</span><span><i className="wr-bar-channel"/>Channels</span></div></>:<div className="wr-empty">No activity in this period.</div>}
          </section>
          <section className="wr-card wr-structure">
            <div className="wr-card-head"><div><h2>Workspace structure</h2><p>Current teams and collaboration spaces</p></div><Building2 size={18}/></div>
            <div className="wr-structure-list"><div><span>Departments</span><strong>{data.structure.departments}</strong></div><div><span>Teams</span><strong>{data.structure.teams}</strong></div><div><span>Channels</span><strong>{data.structure.channels}</strong></div><div><span>Direct chats</span><strong>{data.conversations.direct}</strong></div><div><span>Groups</span><strong>{data.conversations.groups}</strong></div></div>
          </section>
          <section className="wr-card wr-tasks">
            <div className="wr-card-head"><div><h2>Task progress</h2><p>Current task status across the workspace</p></div><ChartNoAxesCombined size={18}/></div>
            <div className="wr-task-rows">
              {([['To do',data.tasks.to_do,'#8b9aad'],['In progress',data.tasks.in_progress,'#b98235'],['Completed',data.tasks.done,'#348765']] as const).map(([label,count,color])=><div className="wr-task-row" key={label}><div><span>{label}</span><strong>{count}</strong></div><div className="wr-track"><i style={{width:(data.tasks.total?count/data.tasks.total*100:0)+'%',background:color}}/></div></div>)}
            </div>
            <div className="wr-overdue"><FileText size={16}/><span>Overdue tasks</span><strong>{data.tasks.overdue}</strong></div>
          </section>
          <section className="wr-card wr-files">
            <div className="wr-card-head"><div><h2>Files &amp; meetings</h2><p>Shared resources and scheduled collaboration</p></div><FolderOpen size={18}/></div>
            <div className="wr-summary-pair"><div><small>Shared files</small><strong>{data.files.shared_files}</strong><span>{data.files.attachments} chat attachments</span></div><div><small>Meetings</small><strong>{data.meetings.total}</strong><span>{data.meetings.upcoming} upcoming</span></div></div>
            <div className="wr-storage"><span>Workspace storage</span><strong>{formatBytes(data.files.storage_bytes)}</strong></div>
          </section>
        </div>
        <div className="wr-footer"><span>Reports show aggregate workspace data only; message bodies and file contents are excluded.</span><button type="button" className="text-link" onClick={onOpenDeletedHistory}>Open deleted chat history <span aria-hidden="true">→</span></button></div>
      </>:<div className="wr-state"><strong>Reports are unavailable right now.</strong><span>Refresh to try again.</span></div>}
  </section>;
}
