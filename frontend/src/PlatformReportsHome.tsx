import {useEffect,useState} from 'react';
import {Activity,ArrowRight,Building2,ClipboardList,Download,RefreshCw,ShieldCheck,Users,Wallet} from 'lucide-react';
import {api,type PlatformOverview} from './api';
import './PlatformAdmin.css';

type ReportDestination='usage'|'revenue'|'deleted-groups'|'audit';
const errorText=(error:unknown)=>error instanceof Error?error.message:'Could not load platform reports';
const cell=(value:unknown)=>'"'+String(value??'').replace(/"/g,'""')+'"';

export default function PlatformReportsHome({onNavigate}:{onNavigate:(section:ReportDestination)=>void}){
  const [data,setData]=useState<PlatformOverview|null>(null);
  const [loading,setLoading]=useState(true);
  const [error,setError]=useState('');
  const [version,setVersion]=useState(0);
  useEffect(()=>{
    let active=true;setLoading(true);setError('');
    api.platformOverview().then(result=>{if(active)setData(result);})
      .catch(reason=>{if(active)setError(errorText(reason));})
      .finally(()=>{if(active)setLoading(false);});
    return()=>{active=false;};
  },[version]);
  const metrics=data?[
    {label:'Workspaces',value:data.stats.companies,detail:`${data.stats.active} active subscriptions`,icon:Building2},
    {label:'Employee accounts',value:data.stats.memberships,detail:`${data.stats.online_memberships} online now`,icon:Users},
    {label:'Trial workspaces',value:data.stats.trial,detail:`${data.stats.expiring} renewals due within 30 days`,icon:ShieldCheck},
    {label:'Pending support',value:data.stats.pending_tickets,detail:'Open or in progress',icon:Activity},
  ]:[];
  const exportCsv=()=>{
    if(!data)return;
    const rows=[['Platform report','Snapshot'],['Generated at',new Date(data.as_of).toLocaleString()],[],['Metric','Value'],
      ['Workspaces',data.stats.companies],['Active subscriptions',data.stats.active],['Trial workspaces',data.stats.trial],
      ['Expired workspaces',data.stats.expired],['Scheduled workspaces',data.stats.scheduled],['Suspended workspaces',data.stats.suspended],
      ['Cancelled workspaces',data.stats.cancelled],['Unassigned plans',data.stats.unassigned],['Renewals due',data.stats.expiring],
      ['Employee accounts',data.stats.memberships],['Online employee accounts',data.stats.online_memberships],
      ['Pending support tickets',data.stats.pending_tickets]];
    const url=URL.createObjectURL(new Blob(['\ufeff'+rows.map(row=>row.map(cell).join(',')).join('\r\n')],{type:'text/csv;charset=utf-8'}));
    const link=document.createElement('a');link.href=url;link.download='platform-report.csv';
    document.body.appendChild(link);link.click();link.remove();window.setTimeout(()=>URL.revokeObjectURL(url),30000);
  };
  const reportLinks=[
    {title:'Workspace usage',description:'Compare activity and product usage across customer workspaces.',icon:Activity,destination:'usage' as const,label:'Open usage analytics'},
    {title:'Revenue & billing',description:'Review revenue, invoices, balances, and payments by period.',icon:Wallet,destination:'revenue' as const,label:'Open revenue reports'},
    {title:'Deleted conversations',description:'Review retained deleted chat and group records across workspaces.',icon:ClipboardList,destination:'deleted-groups' as const,label:'Open deleted history'},
    {title:'Platform audit',description:'Review important administrative and account changes.',icon:ShieldCheck,destination:'audit' as const,label:'Open audit logs'},
  ];
  return <div className="pa-reports-home">
    <div className="pa-heading"><div><span className="pa-eyebrow">CROSS-WORKSPACE INSIGHTS</span><h1>Platform reports</h1><p>Monitor workspace usage, subscriptions, support, and administrative activity.</p></div>
      <div className="pa-heading-actions"><button type="button" className="outline-button" disabled={loading} onClick={()=>setVersion(current=>current+1)}><RefreshCw size={15}/> Refresh</button><button type="button" className="outline-button" disabled={!data} onClick={exportCsv}><Download size={15}/> Export CSV</button></div>
    </div>
    <div className="pa-overview-meta" role="status">{loading&&!data?'Loading report…':data?'Snapshot: '+new Date(data.as_of).toLocaleString():'Report unavailable'}</div>
    {error&&<p className="pa-error" role="alert">{error}</p>}
    <div className="pa-reports-metrics">{metrics.map(metric=><article className="pa-stat pa-reports-stat" key={metric.label}><span className="pa-reports-icon"><metric.icon size={19}/></span><small>{metric.label}</small><strong>{metric.value.toLocaleString()}</strong><p>{metric.detail}</p></article>)}</div>
    <section className="pa-table-card pa-reports-links"><div className="pa-table-head"><h2>Detailed reports</h2><span>Choose a report to explore</span></div>
      <div className="pa-reports-link-grid">{reportLinks.map(report=><button type="button" className="pa-report-link" key={report.title} onClick={()=>onNavigate(report.destination)}>
        <span className="pa-reports-icon"><report.icon size={19}/></span><span className="pa-report-link-copy"><strong>{report.title}</strong><small>{report.description}</small><em>{report.label} <ArrowRight size={13}/></em></span>
      </button>)}</div>
    </section>
    <p className="pa-reports-note">Reports contain aggregate workspace and billing data. Conversation message contents are available only in the restricted deleted-history audit.</p>
  </div>;
}
