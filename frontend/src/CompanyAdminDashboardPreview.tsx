import {useEffect,useState} from 'react';
import {Activity,ArrowLeft,Building2,CalendarDays,CheckCircle2,Eye,Files,MessagesSquare,RefreshCw,ShieldCheck,Users} from 'lucide-react';
import {api,type CompanyAdminDashboardPreview,type PlatformCompany} from './api';

const errorText=(error:unknown)=>error instanceof Error?error.message:'Could not load the company dashboard.';
const number=(value:number)=>new Intl.NumberFormat().format(value);

export default function CompanyAdminDashboardPreview({company,onClose}:{company:PlatformCompany;onClose:()=>void}){
  const [data,setData]=useState<CompanyAdminDashboardPreview|null>(null);
  const [loading,setLoading]=useState(true);
  const [error,setError]=useState('');
  const [version,setVersion]=useState(0);
  useEffect(()=>{
    let active=true;
    setLoading(true);setError('');setData(null);
    api.companyAdminDashboardPreview(company.id)
      .then(result=>{if(active)setData(result);})
      .catch(reason=>{if(active)setError(errorText(reason));})
      .finally(()=>{if(active)setLoading(false);});
    return()=>{active=false;};
  },[company.id,version]);

  const stats=data?.stats;
  const cards=stats?[
    {label:'Employees',value:stats.active_employees,detail:`${number(stats.employees)} total accounts`,icon:Users},
    {label:'Departments',value:stats.departments,detail:'Company structure',icon:Building2},
    {label:'Teams',value:stats.teams,detail:`${number(stats.channels)} channels`,icon:MessagesSquare},
    {label:'Chats',value:stats.direct_chats+stats.group_chats,detail:`${number(stats.direct_chats)} direct · ${number(stats.group_chats)} groups`,icon:MessagesSquare},
    {label:'Messages',value:stats.messages,detail:'Across chats and channels',icon:Activity},
    {label:'Tasks',value:stats.tasks,detail:`${number(stats.tasks_completed)} completed`,icon:CheckCircle2},
    {label:'Upcoming meetings',value:stats.upcoming_meetings,detail:'Scheduled, not cancelled',icon:CalendarDays},
    {label:'Shared files',value:stats.shared_files,detail:'Workspace library',icon:Files},
  ]:[];
  const taskTotal=stats?.tasks||0;
  const taskPercent=(count:number)=>taskTotal?Math.round(count/taskTotal*100):0;
  const largestDepartment=Math.max(1,...(data?.departments.map(row=>row.employee_count)||[]));

  return <section className="pa-admin-preview" aria-labelledby="pa-company-preview-title">
    <div className="pa-preview-hero">
      <div className="pa-preview-hero-copy">
        <div className="pa-preview-eyebrow"><Eye size={14}/> SUPER ADMIN <span>·</span> COMPANY DASHBOARD</div>
        <h1 id="pa-company-preview-title">{data?.company.name||company.name}</h1>
        <p>Workspace overview and account status</p>
        <div className="pa-preview-hero-badges">
          <span className={'pa-status '+(data?.company.status||company.effective_status)}>{(data?.company.status||company.effective_status).replace(/_/g,' ')}</span>
          <span className="pa-preview-plan">{data?.company.plan||company.plan||'Unassigned plan'}</span>
        </div>
      </div>
      <div className="pa-preview-hero-actions">
        <button type="button" className="outline-button" onClick={()=>setVersion(value=>value+1)} disabled={loading}><RefreshCw size={15}/>Refresh</button>
        <button type="button" className="primary-button" onClick={onClose}><ArrowLeft size={15}/>Back to companies</button>
      </div>
    </div>

    <div className="pa-preview-access" role="note">
      <span className="pa-preview-access-icon"><ShieldCheck size={17}/></span>
      <span><strong>Read-only Super Admin view</strong><small>You are not signed in as the company administrator. Opening this dashboard is recorded in platform audit logs.</small></span>
      {data&&<small className="pa-preview-updated">Updated {new Date(data.as_of).toLocaleString()}</small>}
    </div>

    {error&&<p className="pa-error" role="alert">{error}</p>}
    {loading&&!data&&<p className="pa-loading">Loading company dashboard…</p>}
    {data&&<>
      <div className="pa-overview-metrics pa-preview-metrics">{cards.map(card=><article className="pa-stat pa-overview-stat pa-preview-metric" key={card.label}>
        <div className="pa-overview-stat-top"><span className="pa-overview-icon"><card.icon size={18}/></span></div>
        <span>{card.label}</span><strong>{number(card.value)}</strong><small>{card.detail}</small>
      </article>)}</div>

      <div className="pa-overview-grid pa-preview-grid">
        <section className="pa-table-card pa-overview-panel pa-preview-panel">
          <div className="pa-overview-panel-head"><div><h2><Building2 size={17}/> Department overview</h2><p>Employees and teams organized by department</p></div><span className="pa-preview-count">{number(data.departments.length)} departments</span></div>
          {data.departments.length?<div className="pa-preview-department-list">{data.departments.map(row=><div className="pa-preview-department" key={row.id}>
            <div className="pa-preview-department-top"><strong>{row.name}</strong><span>{number(row.employee_count)} employees</span></div>
            <div className="pa-preview-progress"><i style={{width:`${Math.max(6,row.employee_count/largestDepartment*100)}%`}}/></div>
            <small>{number(row.team_count)} {row.team_count===1?'team':'teams'}</small>
          </div>)}</div>:<p className="pa-overview-empty">No departments have been created yet.</p>}
        </section>

        <section className="pa-table-card pa-overview-panel pa-preview-panel">
          <div className="pa-overview-panel-head"><div><h2><Users size={17}/> Company administrators</h2><p>Current admin access for this workspace</p></div><span className="pa-preview-count">{number(stats.administrators)} active</span></div>
          {data.administrators.length?<div className="pa-preview-admin-list">{data.administrators.map((admin,index)=><div className="pa-preview-admin" key={admin.email}>
            <span className="pa-preview-avatar">{(admin.name||admin.email).trim().split(/\s+/).slice(0,2).map(part=>part[0]?.toUpperCase()).join('')||'A'}</span>
            <span className="pa-preview-admin-copy"><strong>{admin.name||admin.email}</strong><small>{admin.email}</small></span>
            <span className="pa-preview-admin-state"><i/>{admin.last_seen_at?'Active account':'No activity'}</span>
          </div>)}</div>:<p className="pa-overview-empty">No active administrator is assigned.</p>}
          {data.administrators.length>0&&stats.administrators>data.administrators.length&&<small className="pa-preview-list-note">Showing {data.administrators.length} of {stats.administrators} active administrators.</small>}
        </section>

        <section className="pa-table-card pa-overview-panel pa-preview-panel">
          <div className="pa-overview-panel-head"><div><h2><CheckCircle2 size={17}/> Task progress</h2><p>Current task status distribution</p></div><span className="pa-preview-count">{number(taskTotal)} total</span></div>
          <div className="pa-preview-task-bar" role="img" aria-label={`${stats.tasks_completed} completed, ${stats.tasks_in_progress} in progress, ${stats.tasks_to_do} to do`}>
            {taskTotal>0&&<><i className="done" style={{width:`${taskPercent(stats.tasks_completed)}%`}}/><i className="progress" style={{width:`${taskPercent(stats.tasks_in_progress)}%`}}/><i className="todo" style={{width:`${taskPercent(stats.tasks_to_do)}%`}}/></>}
          </div>
          <div className="pa-preview-task-legend"><div><i className="done"/><span>Completed</span><strong>{number(stats.tasks_completed)}</strong></div><div><i className="progress"/><span>In progress</span><strong>{number(stats.tasks_in_progress)}</strong></div><div><i className="todo"/><span>To do</span><strong>{number(stats.tasks_to_do)}</strong></div></div>
        </section>

        <section className="pa-table-card pa-overview-panel pa-preview-panel pa-preview-workspace-card">
          <div className="pa-overview-panel-head"><div><h2><Activity size={17}/> Workspace activity</h2><p>High-level activity counts only</p></div></div>
          <div className="pa-preview-activity-list"><div><span><MessagesSquare size={15}/> Direct chats</span><strong>{number(stats.direct_chats)}</strong></div><div><span><Users size={15}/> Group chats</span><strong>{number(stats.group_chats)}</strong></div><div><span><CalendarDays size={15}/> Upcoming meetings</span><strong>{number(stats.upcoming_meetings)}</strong></div><div><span><Files size={15}/> Shared files</span><strong>{number(stats.shared_files)}</strong></div></div>
        </section>
      </div>
    </>}
  </section>;
}
