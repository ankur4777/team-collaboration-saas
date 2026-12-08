import {useEffect,useMemo,useState} from 'react';
import {Activity,ArrowRight,Building2,CalendarDays,ClipboardList,Download,MessageCircle,RefreshCw,ShieldCheck,Users,Wallet} from 'lucide-react';
import {api,type PlatformOverview,type PlatformWorkspaceReports,type RevenueReport} from './api';
import './PlatformAdmin.css';

type ReportDestination='usage'|'revenue'|'deleted-groups'|'audit'|'security'|'support';
const errorText=(error:unknown)=>error instanceof Error?error.message:'Could not load platform reports';
const cell=(value:unknown)=>'"'+String(value??'').replace(/"/g,'""')+'"';
const asDate=(date:Date)=>date.toISOString().slice(0,10);
const today=asDate(new Date());
const monthAgo=(()=>{const d=new Date();d.setDate(d.getDate()-29);return asDate(d);})();

export default function PlatformReportsHome({onNavigate}:{onNavigate:(section:ReportDestination)=>void}){
  const [start,setStart]=useState(monthAgo);
  const [end,setEnd]=useState(today);
  const [overview,setOverview]=useState<PlatformOverview|null>(null);
  const [report,setReport]=useState<PlatformWorkspaceReports|null>(null);
  const [revenue,setRevenue]=useState<RevenueReport|null>(null);
  const [loading,setLoading]=useState(true);
  const [error,setError]=useState('');
  const [version,setVersion]=useState(0);
  useEffect(()=>{
    let active=true;
    if(start>end){setError('Start date must be on or before end date.');setLoading(false);return()=>{active=false;};}
    setLoading(true);setError('');setOverview(null);setReport(null);setRevenue(null);
    Promise.allSettled([api.platformOverview(),api.platformWorkspaceReports(start,end),api.revenueReport(start,end)] as const)
      .then(results=>{
        if(!active)return;
        const errors:string[]=[];
        const [summary,usage,financials]=results;
        if(summary.status==='fulfilled')setOverview(summary.value);
        else errors.push('Workspace summary: '+errorText(summary.reason));
        if(usage.status==='fulfilled')setReport(usage.value);
        else errors.push('Workspace usage report: '+errorText(usage.reason));
        if(financials.status==='fulfilled')setRevenue(financials.value);
        else errors.push('Revenue report: '+errorText(financials.reason));
        setError(errors.join(' · '));
      })
      .finally(()=>{if(active)setLoading(false);});
    return()=>{active=false;};
  },[start,end,version]);
  const workspaces=useMemo(()=>[...(report?.workspaces||[])].sort((a,b)=>b.messages_in_period-a.messages_in_period),[report]);
  const ticketsByVolume=useMemo(()=>[...(report?.workspaces||[])].filter(row=>row.tickets>0).sort((a,b)=>b.tickets-a.tickets),[report]);
  const metrics=report&&overview?[
    {label:'Workspaces',value:report.totals.workspaces,detail:overview.stats.active+' active subscriptions',icon:Building2},
    {label:'Employees',value:report.totals.employees,detail:report.totals.recently_active+' active during this period',icon:Users},
    {label:'Messages in period',value:report.totals.messages_in_period,detail:start+' to '+end,icon:MessageCircle},
    {label:'Tasks completed',value:report.totals.tasks_completed,detail:'Across all reported workspaces',icon:ClipboardList},
    {label:'Deleted conversations',value:report.totals.deleted_conversations,detail:'Chats and groups deleted in this period',icon:ShieldCheck},
    {label:'Support tickets',value:report.totals.tickets,detail:report.totals.open_tickets+' open or in progress',icon:ClipboardList},
  ]:[];
  const exportCsv=()=>{
    if(!report||!overview)return;
    const rows:unknown[][]=[
      ['Platform report','Cross-workspace summary'],['Date range',report.start+' to '+report.end],
      ['Generated',new Date(report.as_of).toLocaleString()],[],
      ['PLATFORM METRIC','VALUE'],['Workspaces',report.totals.workspaces],
      ['Active subscriptions',overview.stats.active],['Trial workspaces',overview.stats.trial],
      ['Expired workspaces',overview.stats.expired],['Employees',report.totals.employees],
      ['Recently active employees',report.totals.recently_active],['Messages in period',report.totals.messages_in_period],
      ['Tasks completed',report.totals.tasks_completed],['Deleted conversations',report.totals.deleted_conversations],
      ['Files and attachments',report.totals.files],['Meetings scheduled',report.totals.meetings_scheduled],
      ['Support tickets',report.totals.tickets],['Open or in-progress tickets',report.totals.open_tickets],
      ['Average first response minutes',report.totals.average_first_response_minutes],
      [],['WORKSPACE','PLAN','LICENSE','EMPLOYEES','ACTIVE','RECENT ACTIVITY','DEPARTMENTS','TEAMS','CHANNELS','DIRECT CHATS','GROUPS','GROUP MEMBERS','CONVERSATIONS CREATED','GROUPS CREATED','DELETED CONVERSATIONS','CHAT MESSAGES','CHANNEL MESSAGES','MESSAGES IN PERIOD','TASKS DONE IN PERIOD','TASKS IN PROGRESS','TASKS OVERDUE','MEETINGS','UPCOMING MEETINGS','INVITED','ACCEPTED','DECLINED','FILES SHARED IN PERIOD','FILES','ATTACHMENTS','STORAGE BYTES','TICKETS','OPEN','IN PROGRESS','RESOLVED','CLOSED','AVG FIRST RESPONSE (MIN)'],
      ...workspaces.map(row=>[row.name,row.plan,row.license_status,row.employees,row.active_employees,row.recently_active,row.departments,row.teams,row.channels,row.direct_chats,row.groups,row.group_members,row.conversations_created_in_period,row.groups_created_in_period,row.deleted_conversations,row.chat_messages,row.channel_messages,row.messages_in_period,row.tasks_completed_in_period,row.tasks_in_progress,row.tasks_overdue,row.meetings_scheduled,row.upcoming_meetings,row.meeting_invites,row.meeting_acceptances,row.meeting_declines,row.files_shared_in_period,row.shared_files,row.attachments,row.storage_bytes,row.tickets,row.tickets_open,row.tickets_in_progress,row.tickets_resolved,row.tickets_closed,row.average_first_response_minutes]),
      [],['REVENUE CURRENCY','BILLED','RECEIVED','OUTSTANDING','OVERDUE'],
      ...(revenue?.totals||[]).map(row=>[row.currency,row.billed,row.received,row.outstanding,row.overdue]),
    ];
    const url=URL.createObjectURL(new Blob(['\ufeff'+rows.map(row=>row.map(cell).join(',')).join('\r\n')],{type:'text/csv;charset=utf-8'}));
    const link=document.createElement('a');link.href=url;link.download='platform-report-'+start+'-to-'+end+'.csv';
    document.body.appendChild(link);link.click();link.remove();window.setTimeout(()=>URL.revokeObjectURL(url),30000);
  };
  const reportLinks=[
    {title:'Usage analytics',description:'Open detailed workspace usage and account activity.',icon:Activity,destination:'usage' as const},
    {title:'Revenue & subscriptions',description:'Explore billing, renewal, and revenue details.',icon:Wallet,destination:'revenue' as const},
    {title:'Support report',description:'Review ticket status, workspace volume, and first response times.',icon:ClipboardList,destination:'support' as const},
    {title:'Security & audit',description:'Review workspace administrator actions, sign-ins, and provider changes.',icon:ShieldCheck,destination:'audit' as const},
  ];
  return <div className="pa-reports-home">
    <div className="pa-heading"><div><span className="pa-eyebrow">CROSS-WORKSPACE INSIGHTS</span><h1>Platform reports</h1><p>Usage, employee activity, subscriptions, revenue, support, and audit data.</p></div>
      <div className="pa-heading-actions">
        <label className="pa-report-date">From<input type="date" value={start} max={end} onChange={event=>setStart(event.target.value)}/></label>
        <label className="pa-report-date">To<input type="date" value={end} min={start} onChange={event=>setEnd(event.target.value)}/></label>
        <button type="button" className="outline-button" disabled={loading} onClick={()=>setVersion(current=>current+1)}><RefreshCw size={15}/> Refresh</button>
        <button type="button" className="outline-button" disabled={!report} onClick={exportCsv}><Download size={15}/> Export CSV</button>
      </div>
    </div>
    <div className="pa-overview-meta" role="status">{loading&&!report?'Loading cross-workspace report…':report?'Period '+report.start+' to '+report.end+' · Snapshot '+new Date(report.as_of).toLocaleString():'Report unavailable'}</div>
    {error&&<p className="pa-error" role="alert">{error}</p>}
    <div className="pa-reports-metrics">{metrics.map(metric=><article className="pa-stat pa-reports-stat" key={metric.label}><span className="pa-reports-icon"><metric.icon size={19}/></span><small>{metric.label}</small><strong>{metric.value.toLocaleString()}</strong><p>{metric.detail}</p></article>)}</div>
    {overview&&<section className="pa-table-card pa-reports-financial"><div className="pa-table-head"><h2>Subscriptions &amp; revenue</h2><span>{overview.stats.trial} trials · {overview.stats.expiring} renewals due in 30 days</span></div>
      <div className="pa-reports-revenue">{(revenue?.totals||[]).length?(revenue?.totals||[]).map(row=><div key={row.currency}><strong>{row.currency}</strong><span>Billed {row.billed}</span><span>Received {row.received}</span><span>Outstanding {row.outstanding}</span><span>Overdue {row.overdue}</span></div>):<p>No billing totals for the selected period.</p>}</div>
    </section>}
    {overview&&<div className="pa-reports-license-status" aria-label="Subscription status totals">
      {([['Active',overview.stats.active],['Trial',overview.stats.trial],['Scheduled',overview.stats.scheduled],['Expired',overview.stats.expired],['Suspended',overview.stats.suspended],['Cancelled',overview.stats.cancelled],['Unassigned',overview.stats.unassigned]] as const).map(([label,count])=><span key={label}><small>{label}</small><strong>{count}</strong></span>)}
    </div>}
    {report&&<section className="pa-table-card pa-reports-links"><div className="pa-table-head"><h2>Workspace usage comparison</h2><span>Sorted by messages during the selected period</span></div>
      <div className="pa-table-scroll pa-report-table-scroll"><table><thead><tr><th>Workspace</th><th>Plan</th><th>Status</th><th>Employees</th><th>Active</th><th>Departments</th><th>Teams</th><th>Channels</th><th>Direct chats</th><th>Groups</th><th>Group members</th><th>Conversations created</th><th>Groups created</th><th>Deleted</th><th>Messages in period</th><th>Tasks done</th><th>In progress</th><th>Overdue</th><th>Meetings</th><th>Upcoming</th><th>Invites</th><th>Accepted</th><th>Declined</th><th>Files shared</th><th>Files + attachments</th><th>Storage</th></tr></thead><tbody>{workspaces.map(row=><tr key={row.id}><td><strong>{row.name}</strong><small>Recent activity: {row.recently_active}</small></td><td>{row.plan}</td><td><span className={'pa-status '+row.license_status}>{row.license_status}</span></td><td>{row.employees}</td><td>{row.active_employees}</td><td>{row.departments}</td><td>{row.teams}</td><td>{row.channels}</td><td>{row.direct_chats}</td><td>{row.groups}</td><td>{row.group_members}</td><td>{row.conversations_created_in_period}</td><td>{row.groups_created_in_period}</td><td>{row.deleted_conversations}</td><td>{row.messages_in_period}</td><td>{row.tasks_completed_in_period}</td><td>{row.tasks_in_progress}</td><td>{row.tasks_overdue}</td><td>{row.meetings_scheduled}</td><td>{row.upcoming_meetings}</td><td>{row.meeting_invites}</td><td>{row.meeting_acceptances}</td><td>{row.meeting_declines}</td><td>{row.files_shared_in_period}</td><td>{row.shared_files+row.attachments}</td><td>{formatReportBytes(row.storage_bytes)}</td></tr>)}</tbody></table></div>
    </section>}
    {report&&<section className="pa-table-card pa-reports-links"><div className="pa-table-head"><h2>Support report</h2><span>{report.totals.average_first_response_minutes===null?'No provider response recorded':'Average first response: '+report.totals.average_first_response_minutes+' minutes'}</span></div>
      <div className="pa-table-scroll pa-report-table-scroll"><table><thead><tr><th>Workspace</th><th>Total</th><th>Open</th><th>In progress</th><th>Resolved</th><th>Closed</th><th>Avg. first response</th></tr></thead><tbody>{ticketsByVolume.map(row=><tr key={row.id}><td><strong>{row.name}</strong></td><td>{row.tickets}</td><td>{row.tickets_open}</td><td>{row.tickets_in_progress}</td><td>{row.tickets_resolved}</td><td>{row.tickets_closed}</td><td>{row.average_first_response_minutes===null?'—':row.average_first_response_minutes+' min'}</td></tr>)}</tbody></table>{!ticketsByVolume.length&&<p className="pa-reports-empty">No support tickets in this date range.</p>}</div>
    </section>}
    <section className="pa-table-card pa-reports-links"><div className="pa-table-head"><h2>Detailed reports</h2><span>Open the full report for each area</span></div>
      <div className="pa-report-link-grid">{reportLinks.map(item=><button type="button" className="pa-report-link" key={item.title} onClick={()=>onNavigate(item.destination)}><span className="pa-reports-icon"><item.icon size={19}/></span><span className="pa-report-link-copy"><strong>{item.title}</strong><small>{item.description}</small><em>Open report <ArrowRight size={13}/></em></span></button>)}
        <button type="button" className="pa-report-link" onClick={()=>onNavigate('deleted-groups')}><span className="pa-reports-icon"><CalendarDays size={19}/></span><span className="pa-report-link-copy"><strong>Deleted chat &amp; group audit</strong><small>Review retained deleted conversations across all workspaces.</small><em>Open deleted history <ArrowRight size={13}/></em></span></button>
        <button type="button" className="pa-report-link" onClick={()=>onNavigate('security')}><span className="pa-reports-icon"><ShieldCheck size={19}/></span><span className="pa-report-link-copy"><strong>Security activity</strong><small>Review sign-ins, failed attempts, and security events.</small><em>Open security report <ArrowRight size={13}/></em></span></button>
      </div>
    </section>
    <p className="pa-reports-note">Cross-workspace reports use aggregate workspace and file metadata. Message bodies and file contents are not included.</p>
  </div>;
}

function formatReportBytes(bytes:number){
  if(bytes<1024)return bytes+' B';
  const units=['KB','MB','GB','TB'];let value=bytes/1024,index=0;
  while(value>=1024&&index<units.length-1){value/=1024;index++;}
  return value.toFixed(value>=10?0:1)+' '+units[index];
}
