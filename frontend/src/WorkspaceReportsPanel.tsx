import {useWorkspaceLiveRefresh} from './useWorkspaceLiveRefresh';
import {useRef} from 'react';
import {useEffect,useMemo,useState} from 'react';
import {Activity,ArrowRight,Building2,CalendarDays,ChartNoAxesCombined,Download,Eye,FileText,FolderOpen,MessageCircle,RefreshCw,Trash2,Users} from 'lucide-react';
import {api,type WorkspaceReports,type WorkspaceReportConversation} from './api';
import WorkspaceChatTranscriptDialog from './WorkspaceChatTranscriptDialog';
import './WorkspaceReports.css';

type ReportTab='overview'|'employees'|'chats'|'tasks'|'files'|'meetings'|'deleted';
const errorText=(error:unknown)=>error instanceof Error?error.message:'Could not load workspace reports';
const csvCell=(value:unknown)=>'"'+String(value??'').replace(/"/g,'""')+'"';
const dateInput=(date:Date)=>date.toISOString().slice(0,10);
const initialEnd=dateInput(new Date());
const initialStart=(()=>{const d=new Date();d.setDate(d.getDate()-29);return dateInput(d);})();
const formatBytes=(bytes:number)=>{
  if(bytes<1024)return bytes+' B';
  const units=['KB','MB','GB','TB'];let value=bytes/1024,index=0;
  while(value>=1024&&index<units.length-1){value/=1024;index++;}
  return value.toFixed(value>=10?0:1)+' '+units[index];
};
const formatDate=(value:string|null)=>value?new Date(value).toLocaleString():'Never';

export default function WorkspaceReportsPanel({workspaceId,onOpenDeletedHistory}:{workspaceId:string;onOpenDeletedHistory:()=>void}){
  const [start,setStart]=useState(initialStart);
  const [end,setEnd]=useState(initialEnd);
  const [department,setDepartment]=useState('');
  const [tab,setTab]=useState<ReportTab>('overview');
  const [data,setData]=useState<WorkspaceReports|null>(null);
  const [loading,setLoading]=useState(true);
  const [error,setError]=useState('');
  const [version,setVersion]=useState(0);
  const reportScope=useRef('');
  useWorkspaceLiveRefresh(()=>setVersion(v=>v+1),Boolean(workspaceId),60000);
  const [selectedConversation,setSelectedConversation]=useState<WorkspaceReportConversation|null>(null);
  const [chatDownloadBusy,setChatDownloadBusy]=useState('');
  const [chatDownloadError,setChatDownloadError]=useState('');
  useEffect(()=>{
    let active=true;
    if(start>end){setError('Start date must be on or before end date.');setLoading(false);return()=>{active=false;};}
    const scope=JSON.stringify([workspaceId,start,end,department]);
    if(reportScope.current!==scope){reportScope.current=scope;setLoading(true);setError('');}
    api.workspaceReports(start,end,department).then(report=>{if(active){setData(report);setError('');}})
      .catch(reason=>{if(active)setError(errorText(reason));})
      .finally(()=>{if(active)setLoading(false);});
    return()=>{active=false;};
  },[workspaceId,start,end,department,version]);

  const chartDays=useMemo(()=>data?.daily.slice(-14)||[],[data]);
  const maxActivity=Math.max(1,...chartDays.map(day=>day.chat_messages+day.channel_messages));
  const employeeRows=data?.employee_activity||[];
  const activeEmployees=data?.people.active??0;
  const taskRows=data?.task_report||[];
  const conversationRows=data?.conversations.items||[];
  const fileRows=data?.file_report||[];
  const meetingRows=data?.meeting_report||[];
  const deletedRows=data?.deleted_history||[];
  const tabs=[
    {id:'overview' as const,label:'Overview',icon:ChartNoAxesCombined},
    {id:'employees' as const,label:'Employees',icon:Users},
    {id:'chats' as const,label:'Chats & groups',icon:MessageCircle},
    {id:'tasks' as const,label:'Tasks',icon:Activity},
    {id:'files' as const,label:'Files',icon:FolderOpen},
    {id:'meetings' as const,label:'Meetings',icon:CalendarDays},
    {id:'deleted' as const,label:'Deleted history',icon:Trash2},
  ];
  const metrics=data?[
    {label:'Employees',value:data.people.employees,detail:`${data.people.recently_active} active in this period · ${data.people.online} online now`,icon:Users},
    {label:'Conversations',value:data.conversations.total,detail:`${data.conversations.direct} direct chats · ${data.conversations.groups} groups`,icon:MessageCircle},
    {label:'Messages sent',value:data.conversations.messages,detail:`${start} to ${end}`,icon:Activity},
    {label:'Tasks completed',value:data.tasks.completed_in_period,detail:`${data.tasks.overdue} overdue · ${data.tasks.in_progress} in progress`,icon:ChartNoAxesCombined},
    {label:'Files shared',value:data.files.shared_in_period,detail:`${formatBytes(data.files.storage_bytes)} total storage`,icon:FolderOpen},
    {label:'Meetings',value:data.meetings.scheduled,detail:`${data.meetings.upcoming} upcoming · ${data.meetings.accepted_attendance} accepted responses`,icon:CalendarDays},
  ]:[];
  const downloadCsv=()=>{
    if(!data)return;
    const rows:unknown[][]=[
      ['Workspace report',data.workspace],['Period',data.start+' to '+data.end],
      ['Department',data.departments.find(row=>row.id===department)?.name||'All departments'],
      ['Generated',new Date(data.as_of).toLocaleString()],[],
      ['SUMMARY','VALUE'],
      ['Employees',data.people.employees],['Active employees',activeEmployees],['Recently active',data.people.recently_active],
      ['Online',data.people.online],['Departments',data.structure.departments],['Teams',data.structure.teams],['Channels',data.structure.channels],
      ['Direct chats',data.conversations.direct],['Groups',data.conversations.groups],['Group memberships',data.conversations.group_members],
      ['Messages sent in period',data.conversations.messages],['Conversations created in period',data.conversations.created_in_period],
      ['Tasks to do',data.tasks.to_do],['Tasks in progress',data.tasks.in_progress],['Tasks completed',data.tasks.done],['Overdue tasks',data.tasks.overdue],
      ['Meetings scheduled',data.meetings.scheduled],['Upcoming meetings',data.meetings.upcoming],
      ['Shared files',data.files.shared_files],['Chat attachments',data.files.attachments],['Storage bytes',data.files.storage_bytes],
      [],['EMPLOYEE ACTIVITY','EMAIL','DEPARTMENT','LAST ACTIVE','MESSAGES','FILES','TASKS ASSIGNED','COMPLETED','IN PROGRESS','OVERDUE','MEETINGS ACCEPTED'],
      ...employeeRows.map(row=>[row.name,row.email,row.department,row.last_active_at,row.messages_sent,row.files_shared,row.tasks_assigned,row.tasks_completed,row.tasks_in_progress,row.tasks_overdue,row.meetings_accepted]),
      [],['CURRENT CONVERSATIONS','TYPE','CREATED','LAST ACTIVITY','PARTICIPANTS'],
      ...conversationRows.map(row=>[row.title,row.kind,row.created_at,row.updated_at,row.participants]),
      [],['TASKS','ASSIGNEE','DEPARTMENT','STATUS','PRIORITY','DUE DATE','CREATED'],
      ...taskRows.map(row=>[row.title,row.assignee,row.department,row.status,row.priority,row.due_date,row.created_at]),
      [],['SHARED FILES','TYPE','UPLOADED BY','DEPARTMENT','UPLOADED AT','SIZE BYTES','CONTENT TYPE'],
      ...fileRows.map(row=>[row.name,row.kind,row.uploaded_by,row.department,row.uploaded_at,row.size,row.content_type]),
      [],['MEETINGS','ORGANIZER','START','END','ATTENDEES','ACCEPTED','TENTATIVE','DECLINED','PENDING','ATTENDEE RESPONSES'],
      ...meetingRows.map(row=>[row.title,row.organizer,row.starts_at,row.ends_at,row.attendees,row.accepted,row.tentative,row.declined,row.pending,row.attendee_responses.map(person=>person.name+' <'+person.email+'>: '+person.response).join('; ')]),
      [],['DELETED CHATS & GROUPS','TYPE','DELETED BY','DELETED AT','PARTICIPANTS','MESSAGES'],
      ...deletedRows.map(row=>[row.title,row.kind,row.deleted_by,row.deleted_at,row.participants,row.messages]),
      [],['DAILY ACTIVITY','CHAT MESSAGES','CHANNEL MESSAGES','TASKS CREATED','MEETINGS SCHEDULED','FILES SHARED'],
      ...data.daily.map(row=>[row.date,row.chat_messages,row.channel_messages,row.tasks_created,row.meetings_scheduled,row.files_shared]),
    ];
    const csv=rows.map(row=>row.map(csvCell).join(',')).join('\r\n');
    const url=URL.createObjectURL(new Blob(['\ufeff'+csv],{type:'text/csv;charset=utf-8'}));
    const link=document.createElement('a');link.href=url;link.download=`workspace-report-${data.start}-to-${data.end}.csv`;
    document.body.appendChild(link);link.click();link.remove();window.setTimeout(()=>URL.revokeObjectURL(url),30000);
  };
  const exportButton=<button type="button" className="primary-button" disabled={!data} onClick={downloadCsv}><Download size={15}/> Export CSV</button>;
  return <section className="workspace-reports">
    <header className="wr-heading">
      <div><span className="wr-eyebrow">WORKSPACE INSIGHTS</span><h1>Reports</h1><p>People, communication, tasks, files, and meetings for {data?.workspace||'this workspace'}.</p></div>
      <div className="wr-actions">
        <label className="wr-date-field">From<input type="date" value={start} max={end} onChange={event=>setStart(event.target.value)}/></label>
        <label className="wr-date-field">To<input type="date" value={end} min={start} onChange={event=>setEnd(event.target.value)}/></label>
        <label className="wr-period">Department<select value={department} onChange={event=>setDepartment(event.target.value)}><option value="">All departments</option>{data?.departments.map(row=><option key={row.id} value={row.id}>{row.name}</option>)}</select></label>
        <button type="button" className="outline-button" disabled={loading} onClick={()=>setVersion(current=>current+1)}><RefreshCw size={15}/> Refresh</button>
        {exportButton}
      </div>
    </header>
    {error&&<p className="wr-error" role="alert">{error}</p>}
    {loading&&!data?<div className="wr-state"><span className="wr-spinner"/><strong>Loading workspace reports…</strong></div>
      :data?<>
        <div className="wr-meta"><span>{data.workspace}{department?' · '+(data.departments.find(row=>row.id===department)?.name||'Selected department'):''}</span><span>Updated {new Date(data.as_of).toLocaleString()}</span></div>
        <nav className="wr-tabs" aria-label="Report categories">{tabs.map(item=><button key={item.id} type="button" className={tab===item.id?'active':''} aria-pressed={tab===item.id} onClick={()=>setTab(item.id)}><item.icon size={15}/>{item.label}</button>)}</nav>
        {tab==='overview'&&<div className="wr-content">
          <div className="wr-metrics">{metrics.map(metric=><article className="wr-metric" key={metric.label}><span className="wr-metric-icon"><metric.icon size={19}/></span><div><small>{metric.label}</small><strong>{metric.value.toLocaleString()}</strong><p>{metric.detail}</p></div></article>)}</div>
          <div className="wr-grid">
            <section className="wr-card wr-activity">
              <div className="wr-card-head"><div><h2>Message activity</h2><p>Daily messages across direct/group chats and channels</p></div><span className="wr-period-badge">{data.start} – {data.end}</span></div>
              {chartDays.length?<><div className="wr-chart" role="img" aria-label="Daily chat and channel message activity">{chartDays.map(day=><div className="wr-chart-day" key={day.date} title={`${day.date}: ${day.chat_messages} chat, ${day.channel_messages} channel messages`}><div className="wr-bars"><i className="wr-bar-chat" style={{height:(day.chat_messages?Math.max(3,day.chat_messages/maxActivity*100):0)+'%',opacity:day.chat_messages?1:0}}/><i className="wr-bar-channel" style={{height:(day.channel_messages?Math.max(3,day.channel_messages/maxActivity*100):0)+'%',opacity:day.channel_messages?1:0}}/></div><small>{day.date.slice(5)}</small></div>)}</div><div className="wr-legend"><span><i className="wr-bar-chat"/>Chats</span><span><i className="wr-bar-channel"/>Channels</span></div></>:<div className="wr-empty">No activity in this period.</div>}
            </section>
            <section className="wr-card wr-structure"><div className="wr-card-head"><div><h2>Workspace overview</h2><p>Current workspace structure and deleted activity</p></div><Building2 size={18}/></div>
              <div className="wr-structure-list"><div><span>Active employees</span><strong>{data.people.active}</strong></div><div><span>Departments</span><strong>{data.structure.departments}</strong></div><div><span>Teams</span><strong>{data.structure.teams}</strong></div><div><span>Channels</span><strong>{data.structure.channels}</strong></div><div><span>Deleted chats/groups in period</span><strong>{data.conversations.deleted}</strong></div></div>
            </section>
            <section className="wr-card wr-tasks"><div className="wr-card-head"><div><h2>Task progress</h2><p>Current task status across this workspace</p></div><ChartNoAxesCombined size={18}/></div>
              <div className="wr-task-rows">{([['To do',data.tasks.to_do,'#8b9aad'],['In progress',data.tasks.in_progress,'#b98235'],['Completed',data.tasks.done,'#348765']] as const).map(([label,count,color])=><div className="wr-task-row" key={label}><div><span>{label}</span><strong>{count}</strong></div><div className="wr-track"><i style={{width:(data.tasks.total?count/data.tasks.total*100:0)+'%',background:color}}/></div></div>)}</div>
              <div className="wr-overdue"><FileText size={16}/><span>Overdue tasks</span><strong>{data.tasks.overdue}</strong></div>
            </section>
            <section className="wr-card wr-files"><div className="wr-card-head"><div><h2>Files &amp; meetings</h2><p>Shared resources and scheduled collaboration</p></div><FolderOpen size={18}/></div>
              <div className="wr-summary-pair"><div><small>Shared files</small><strong>{data.files.shared_files}</strong><span>{data.files.attachments} chat attachments</span></div><div><small>Meetings in period</small><strong>{data.meetings.scheduled}</strong><span>{data.meetings.upcoming} upcoming</span></div></div>
              <div className="wr-storage"><span>Workspace storage</span><strong>{formatBytes(data.files.storage_bytes)}</strong></div>
            </section>
          </div>
          <div className="wr-footer"><span>Message bodies and file contents are excluded from reports.</span><button type="button" className="text-link" onClick={onOpenDeletedHistory}>Open deleted chat history <ArrowRight size={14}/></button></div>
        </div>}
        {tab==='employees'&&<div className="wr-content">
          <section className="wr-card"><div className="wr-card-head"><div><h2>Department activity</h2><p>Compare employee, message, file, and task activity</p></div></div>
            <div className="wr-table-wrap"><table><thead><tr><th>Department</th><th>Employees</th><th>Messages sent</th><th>Files shared</th><th>Tasks done</th><th>Overdue tasks</th></tr></thead><tbody>{data.department_activity.map(row=><tr key={row.department}><td>{row.department}</td><td>{row.employees}</td><td>{row.messages_sent}</td><td>{row.files_shared}</td><td>{row.tasks_completed}</td><td>{row.tasks_overdue}</td></tr>)}</tbody></table></div>
          </section>
          <section className="wr-card"><div className="wr-card-head"><div><h2>Employee activity</h2><p>Last active time and work completed during the selected date range</p></div><span className="wr-count">{employeeRows.length}</span></div>
            <div className="wr-table-wrap"><table><thead><tr><th>Employee</th><th>Department</th><th>Last active</th><th>Messages</th><th>Files</th><th>Tasks assigned</th><th>Done</th><th>In progress</th><th>Overdue</th></tr></thead><tbody>{employeeRows.map(row=><tr key={row.user_id}><td><strong>{row.name}</strong><small>{row.email}{row.job_title?' · '+row.job_title:''}</small></td><td>{row.department}</td><td>{formatDate(row.last_active_at)}</td><td>{row.messages_sent}</td><td>{row.files_shared}</td><td>{row.tasks_assigned}</td><td>{row.tasks_completed}</td><td>{row.tasks_in_progress}</td><td>{row.tasks_overdue}</td></tr>)}</tbody></table>{!employeeRows.length&&<div className="wr-empty">No employees match this filter.</div>}</div>
          </section>
        </div>}
        {tab==='chats'&&<div className="wr-content">
          {chatDownloadError&&<p className="wr-error" role="alert">{chatDownloadError}</p>}
          <div className="wr-quick-stats"><div><small>Direct chats</small><strong>{data.conversations.direct}</strong></div><div><small>Groups</small><strong>{data.conversations.groups}</strong></div><div><small>Group participants</small><strong>{data.conversations.group_members}</strong></div><div><small>Messages in period</small><strong>{data.conversations.messages}</strong></div><div><small>New conversations</small><strong>{data.conversations.created_in_period}</strong></div><div><small>Deleted in period</small><strong>{data.conversations.deleted}</strong></div></div>
          <section className="wr-card"><div className="wr-card-head"><div><h2>Chat and group activity</h2><p>Conversation counts and deletion audit metadata for the selected period</p></div><MessageCircle size={18}/></div>
            <div className="wr-structure-list"><div><span>Groups created</span><strong>{data.conversations.created_groups_in_period}</strong></div><div><span>Deleted groups</span><strong>{data.conversations.deleted_groups}</strong></div><div><span>Deleted direct chats</span><strong>{data.conversations.deleted_direct}</strong></div></div>
          </section>
          <section className="wr-card">{chatDownloadError&&<p role="alert" className="wr-error">{chatDownloadError}</p>}<div className="wr-card-head"><div><h2>Active chats</h2><p>Creation time, latest activity, and participant counts for active chats and groups</p></div><span className="wr-count">{conversationRows.length}</span></div><div className="wr-table-wrap"><table><thead><tr><th>Conversation</th><th>Type</th><th>Created</th><th>Last activity</th><th>Participants</th><th>Actions</th></tr></thead><tbody>{conversationRows.map(row=><tr key={row.id}><td><strong>{row.title}</strong></td><td>{row.kind==='direct'?'Direct chat':'Group'}</td><td>{formatDate(row.created_at)}</td><td>{formatDate(row.updated_at)}</td><td>{row.participants}</td><td><div className="wr-chat-row-actions"><button type="button" className="outline-button" onClick={()=>setSelectedConversation(row)}><Eye size={14}/> View</button><button type="button" className="outline-button" disabled={chatDownloadBusy===row.id} onClick={()=>{setChatDownloadError('');setChatDownloadBusy(row.id);void api.downloadWorkspaceChat(row.id).catch(reason=>setChatDownloadError(errorText(reason))).finally(()=>setChatDownloadBusy(''));}}><Download size={14}/>{chatDownloadBusy===row.id?'Preparing…':'Download PDF'}</button></div></td></tr>)}</tbody></table>{!conversationRows.length&&<div className="wr-empty">No active chats or groups match this filter.</div>}</div></section>
          <section className="wr-card"><div className="wr-card-head"><div><h2>Deleted conversation events</h2><p>Who deleted it, when, and the retained transcript size</p></div><button type="button" className="text-link" onClick={onOpenDeletedHistory}>Open full history <ArrowRight size={14}/></button></div><DeletedTable rows={deletedRows}/>{data.deleted_history_truncated&&<p className="wr-truncated">Showing the newest 500 events. Open full history for the complete list.</p>}</section>
        </div>}
        {tab==='tasks'&&<div className="wr-content">
          <div className="wr-quick-stats"><div><small>Assigned in period</small><strong>{data.tasks.assigned_in_period}</strong></div><div><small>Completed in period</small><strong>{data.tasks.completed_in_period}</strong></div><div><small>To do now</small><strong>{data.tasks.to_do}</strong></div><div><small>In progress</small><strong>{data.tasks.in_progress}</strong></div><div><small>Overdue</small><strong>{data.tasks.overdue}</strong></div></div>
          <section className="wr-card"><div className="wr-card-head"><div><h2>Tasks by employee and department</h2><p>Assigned, completed, in progress, and overdue work</p></div></div><div className="wr-table-wrap"><table><thead><tr><th>Employee</th><th>Department</th><th>Assigned</th><th>Completed</th><th>In progress</th><th>Overdue</th></tr></thead><tbody>{employeeRows.map(row=><tr key={row.user_id}><td>{row.name}</td><td>{row.department}</td><td>{row.tasks_assigned}</td><td>{row.tasks_completed}</td><td>{row.tasks_in_progress}</td><td>{row.tasks_overdue}</td></tr>)}</tbody></table></div></section>
          <section className="wr-card"><div className="wr-card-head"><div><h2>Task details</h2><p>Tasks created or updated during this date range</p></div><span className="wr-count">{data.tasks.assigned_in_period}</span></div><div className="wr-table-wrap"><table><thead><tr><th>Task</th><th>Assignee</th><th>Department</th><th>Status</th><th>Priority</th><th>Due</th><th>Updated</th></tr></thead><tbody>{taskRows.map(row=><tr key={row.id}><td><strong>{row.title}</strong></td><td>{row.assignee}<small>{row.assignee_email}</small></td><td>{row.department}</td><td><span className={'wr-status '+row.status}>{row.status.replace('_',' ')}</span></td><td>{row.priority}</td><td>{row.due_date||'—'}</td><td>{formatDate(row.updated_at)}</td></tr>)}</tbody></table>{!taskRows.length&&<div className="wr-empty">No tasks in this period.</div>}</div>{data.task_report_truncated&&<p className="wr-truncated">Showing the newest 500 tasks. Export CSV for the available report data.</p>}</section>
        </div>}
        {tab==='files'&&<div className="wr-content">
          <div className="wr-quick-stats"><div><small>Workspace files</small><strong>{data.files.shared_files}</strong></div><div><small>Chat attachments</small><strong>{data.files.attachments}</strong></div><div><small>Shared in period</small><strong>{data.files.shared_in_period}</strong></div><div><small>Storage used</small><strong>{formatBytes(data.files.storage_bytes)}</strong></div></div>
          <section className="wr-card"><div className="wr-card-head"><div><h2>File-sharing activity</h2><p>File name, uploader, time, size, and type; file contents are not included</p></div><span className="wr-count">{data.files.shared_in_period}</span></div><div className="wr-table-wrap"><table><thead><tr><th>File</th><th>Type</th><th>Shared by</th><th>Department</th><th>Uploaded</th><th>Size</th></tr></thead><tbody>{fileRows.map(row=><tr key={row.kind+row.id}><td><strong>{row.name}</strong><small>{row.content_type}</small></td><td>{row.kind}</td><td>{row.uploaded_by}</td><td>{row.department}</td><td>{formatDate(row.uploaded_at)}</td><td>{formatBytes(row.size)}</td></tr>)}</tbody></table>{!fileRows.length&&<div className="wr-empty">No files were shared in this date range.</div>}</div>{data.file_report_truncated&&<p className="wr-truncated">Showing up to 600 recent files.</p>}</section>
        </div>}
        {tab==='meetings'&&<div className="wr-content">
          <div className="wr-quick-stats"><div><small>Scheduled in period</small><strong>{data.meetings.scheduled}</strong></div><div><small>Upcoming</small><strong>{data.meetings.upcoming}</strong></div><div><small>Accepted responses</small><strong>{data.meetings.accepted_attendance}</strong></div></div>
          <section className="wr-card"><div className="wr-card-head"><div><h2>Meetings &amp; calendar</h2><p>Scheduled meetings and invite response counts</p></div><span className="wr-count">{data.meetings.scheduled}</span></div><div className="wr-table-wrap"><table><thead><tr><th>Meeting</th><th>Organizer</th><th>Starts</th><th>Ends</th><th>Invited</th><th>Accepted</th><th>Tentative</th><th>Declined</th><th>Pending</th><th>Attendance responses</th></tr></thead><tbody>{meetingRows.map(row=><tr key={row.id}><td><strong>{row.title}</strong></td><td>{row.organizer}</td><td>{formatDate(row.starts_at)}</td><td>{formatDate(row.ends_at)}</td><td>{row.attendees}</td><td>{row.accepted}</td><td>{row.tentative}</td><td>{row.declined}</td><td>{row.pending}</td><td className="wr-attendance">{row.attendee_responses.map(person=>person.name+' · '+person.response).join(', ')||'No attendees'}</td></tr>)}</tbody></table>{!meetingRows.length&&<div className="wr-empty">No meetings were scheduled in this date range.</div>}</div>{data.meeting_report_truncated&&<p className="wr-truncated">Showing the first 500 meetings in this date range.</p>}</section>
        </div>}
        {tab==='deleted'&&<div className="wr-content">
          <div className="wr-quick-stats"><div><small>Deleted conversations</small><strong>{data.conversations.deleted}</strong></div><div><small>Groups</small><strong>{data.conversations.deleted_groups}</strong></div><div><small>Direct chats</small><strong>{data.conversations.deleted_direct}</strong></div></div>
          <section className="wr-card"><div className="wr-card-head"><div><h2>Deleted chat and group audit</h2><p>Deletion actor, time, participants, and transcript message count</p></div><button type="button" className="text-link" onClick={onOpenDeletedHistory}>Open full history <ArrowRight size={14}/></button></div><DeletedTable rows={deletedRows}/>{data.deleted_history_truncated&&<p className="wr-truncated">Showing up to 500 recent deletion records. Open full history for more.</p>}</section>
        </div>}
      </>:<div className="wr-state"><strong>Reports are unavailable right now.</strong><span>Refresh to try again.</span></div>}
  {selectedConversation&&<WorkspaceChatTranscriptDialog conversation={selectedConversation} onClose={()=>setSelectedConversation(null)}/>}
  </section>;
}

function DeletedTable({rows}:{rows:WorkspaceReports['deleted_history']}) {
  return <div className="wr-table-wrap"><table><thead><tr><th>Conversation</th><th>Type</th><th>Deleted by</th><th>Deleted at</th><th>Participants</th><th>Messages retained</th></tr></thead><tbody>{rows.map(row=><tr key={row.id}><td><strong>{row.title}</strong></td><td>{row.kind==='direct'?'Direct chat':'Group'}</td><td>{row.deleted_by}<small>{row.deleted_by_email}</small></td><td>{formatDate(row.deleted_at)}</td><td>{row.participants}</td><td>{row.messages}</td></tr>)}</tbody></table>{!rows.length&&<div className="wr-empty">No deleted chats or groups were recorded in this period.</div>}</div>;
}
