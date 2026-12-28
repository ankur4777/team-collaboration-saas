import {subscribeWorkspaceRefresh} from './useWorkspaceLiveRefresh';
import {useEffect,useRef,useState,type FormEvent} from 'react';
import {api,type SupportPage,type SupportDetail,type TicketStatus} from './api';
import {Headset,RefreshCw} from 'lucide-react';
import './PlatformAdmin.css';

const statuses:TicketStatus[]=['open','in_progress','resolved','closed'];
const label=(v:string)=>v.replace(/_/g,' ');
const errorText=(e:unknown)=>e instanceof Error?e.message:'Request failed';

export default function SupportPanel({provider,settingsLayout=false}:{provider:boolean;settingsLayout?:boolean}){
  const [filter,setFilter]=useState(''),[page,setPage]=useState(1),[version,setVersion]=useState(0),[list,setList]=useState<SupportPage|null>(null);
  const [query,setQuery]=useState(''),[search,setSearch]=useState(''),[priorityFilter,setPriorityFilter]=useState(''),[sort,setSort]=useState('updated'),[loading,setLoading]=useState(true);
  const [ticketPriority,setTicketPriority]=useState<'normal'|'high'>('normal');
  const [selected,setSelected]=useState(''),[detail,setDetail]=useState<SupportDetail|null>(null),[status,setStatus]=useState<TicketStatus>('open'),[reply,setReply]=useState('');
  const [subject,setSubject]=useState(''),[priority,setPriority]=useState('normal'),[body,setBody]=useState(''),[creating,setCreating]=useState(false),[error,setError]=useState(''),[busy,setBusy]=useState(false);
  const lock=useRef(false);
  const editingReply=useRef(false);editingReply.current=Boolean(reply.trim()||busy||(provider&&detail&&(status!==detail.status||ticketPriority!==detail.priority)));
  useEffect(()=>{
    let active=true;setLoading(true);
    const refresh=async()=>{try{const r=await api.supportTickets(provider,filter,page,{q:provider?search:'',priority:provider?priorityFilter:'',sort:provider?sort:'updated'});if(active)setList(r);}catch(e){if(active)setError(errorText(e));}finally{if(active)setLoading(false);}};
    let pending:Promise<void>|null=refresh();void pending.finally(()=>{pending=null;});
    const stop=subscribeWorkspaceRefresh(()=>pending??refresh(),15000);
    return()=>{active=false;stop();};
  },[provider,filter,page,version,search,priorityFilter,sort]);
  useEffect(()=>{
    let active=true;setDetail(null);setReply('');
    if(!selected)return;
    let initial=true;
    const refresh=async()=>{if(lock.current||(!initial&&editingReply.current))return;initial=false;
      try{const r=await api.supportDetail(provider,selected);if(active){setDetail(r);if(!editingReply.current){setStatus(r.status);setTicketPriority(r.priority);}}}catch(e){if(active)setError(errorText(e));}};
    let pending:Promise<void>|null=refresh();void pending.finally(()=>{pending=null;});
    const stop=subscribeWorkspaceRefresh(()=>pending??refresh(),15000);
    return()=>{active=false;stop();};
  },[selected,provider,version]);
  async function run(fn:()=>Promise<void>){if(lock.current)return;lock.current=true;setBusy(true);setError('');try{await fn();setVersion(v=>v+1);}catch(e){setError(errorText(e));}finally{lock.current=false;setBusy(false);}}
  function create(e:FormEvent){e.preventDefault();void run(async()=>{const row=await api.createSupportTicket({subject:subject.trim(),priority,body:body.trim()});setSubject('');setBody('');setCreating(false);setFilter('');setPage(1);setSelected(row.id);});}
  function update(e:FormEvent){e.preventDefault();if(!detail)return;const data:{body?:string;status?:TicketStatus;priority?:'normal'|'high'}={};if(reply.trim())data.body=reply.trim();if(provider&&status!==detail.status)data.status=status;if(provider&&ticketPriority!==detail.priority)data.priority=ticketPriority;if(!data.body&&!data.status&&!data.priority)return;void run(async()=>{const row=await api.updateSupportTicket(provider,detail.id,data);setDetail(row);setReply('');setPage(1);});}
  function changeFilters(fn:()=>void){setSelected('');setPage(1);setError('');fn();}
  const workspaceSettings=settingsLayout&&!provider;
  const description=provider?'Review customer requests, reply and manage resolution status.':'Share your issue with TeamWorkspace Support. Do not include passwords or payment card details. Company administrators may review company tickets.';
  return <section className="pa-support">{workspaceSettings?<div className="account-support-head">
    <div className="account-support-heading"><span className="account-support-icon"><Headset size={21}/></span><div><h2>Contact support</h2><p className="pa-renewal-description">{description}</p></div></div>
    <div className="account-support-actions"><button type="button" className="outline-button" disabled={busy} onClick={()=>setVersion(v=>v+1)}><RefreshCw size={15}/> Refresh</button><button type="button" className="primary-button" disabled={busy} onClick={()=>setCreating(v=>!v)}>{creating?'Cancel new ticket':'Create support ticket'}</button></div>
    </div>:<><div className="pa-report-head"><h2>{provider?'Support ticket management':'Contact support'}</h2><button type="button" className="outline-button" disabled={busy} onClick={()=>setVersion(v=>v+1)}>Refresh</button></div>
    <p className="pa-renewal-description">{description}</p></>}
    {error&&<p className="pa-error" role="alert">{error}</p>}
    {!provider&&<>{!workspaceSettings&&<button type="button" className="primary-button" disabled={busy} onClick={()=>setCreating(v=>!v)}>{creating?'Cancel new ticket':'Create support ticket'}</button>}{creating&&<form onSubmit={create}><label>Subject<input maxLength={160} required value={subject} onChange={e=>setSubject(e.target.value)}/></label><label>Priority<select value={priority} onChange={e=>setPriority(e.target.value)}><option value="normal">Normal</option><option value="high">High</option></select></label><label>Describe your issue<textarea required maxLength={4000} value={body} onChange={e=>setBody(e.target.value)}/></label><button className="primary-button" disabled={busy}>Submit ticket</button></form>}</>}
    {provider&&<><div className="pa-metric-grid" aria-label="Support ticket counts">{([['','All tickets','all'],['open','Open','open'],['in_progress','In progress','in_progress'],['resolved','Resolved','resolved'],['closed','Closed','closed']] as const).map(([key,name,stat])=><button type="button" className="pa-stat pa-stat-link" key={stat} disabled={busy} aria-pressed={filter===key} onClick={()=>changeFilters(()=>setFilter(key))}><span>{name}</span><strong>{list?.counts?.[stat]??'—'}</strong></button>)}<div className="pa-stat"><span>High priority pending</span><strong>{list?.counts?.high_pending??'—'}</strong></div></div>
    <p className="pa-renewal-description">Counts cover all company support tickets, independent of the current search filters.</p>
    <form onSubmit={e=>{e.preventDefault();changeFilters(()=>setSearch(query.trim()));}}><label>Search tickets<input value={query} maxLength={160} disabled={busy} onChange={e=>setQuery(e.target.value)} placeholder="Subject, company or requester email"/></label><div className="pa-fields"><label>Priority filter<select disabled={busy} value={priorityFilter} onChange={e=>changeFilters(()=>setPriorityFilter(e.target.value))}><option value="">All priorities</option><option value="high">High</option><option value="normal">Normal</option></select></label><label>Sort tickets<select disabled={busy} value={sort} onChange={e=>changeFilters(()=>setSort(e.target.value))}><option value="updated">Recently updated</option><option value="oldest">Oldest first</option><option value="priority">Pending / high priority first</option></select></label></div><div className="pa-heading-actions"><button className="outline-button" type="submit" disabled={busy}>Search</button><button type="button" className="outline-button" disabled={busy} onClick={()=>changeFilters(()=>{setQuery('');setSearch('');setPriorityFilter('');setFilter('');setSort('updated');})}>Clear filters</button></div></form></>}
    <label className="pa-ticket-filter">Ticket status<select value={filter} disabled={busy} onChange={e=>{setFilter(e.target.value);setPage(1);setSelected('');}}><option value="">All statuses</option>{statuses.map(v=><option key={v} value={v}>{label(v)}</option>)}</select></label>
    {loading&&<p role="status">Loading tickets…</p>}{!loading&&list?.items.length===0&&<p>No tickets found.</p>}{provider&&!loading&&list&&<p className="pa-renewal-description">{list.total} matching ticket(s)</p>}
    <div className="pa-ticket-list">{!loading&&list?.items.map(row=><button type="button" disabled={busy} key={row.id} className={'pa-ticket '+(selected===row.id?'selected':'')} onClick={()=>setSelected(row.id)}><strong>{row.subject} {row.priority==='high'&&<span className="pa-status expired">High priority</span>}</strong><small>{provider?row.company+' · ':''}{label(row.status)} · {row.priority} · {new Date(row.updated_at).toLocaleString()}</small></button>)}</div>
    {list&&list.total>list.page_size&&<div className="pa-pagination"><span>Page {page}</span><button type="button" className="outline-button" disabled={busy||loading||page<=1} onClick={()=>{setSelected('');setPage(p=>p-1);}}>Previous</button><button type="button" className="outline-button" disabled={busy||loading||page*list.page_size>=list.total} onClick={()=>{setSelected('');setPage(p=>p+1);}}>Next</button></div>}
    {detail&&<article className="pa-ticket-detail"><div className="pa-report-head"><h3>{detail.subject}</h3><button type="button" className="outline-button" disabled={busy} onClick={()=>setSelected('')}>Close</button></div><p className="pa-renewal-description">{detail.company} · {label(detail.status)} · {detail.requester} · {detail.priority} priority</p>
      <div className="pa-replies">{detail.replies.map(r=><div key={r.id} className={'pa-reply '+(r.from_provider?'provider':'')}><strong>{r.author}</strong><small>{new Date(r.created_at).toLocaleString()}</small><p>{r.body}</p></div>)}</div>
      {(provider||detail.status!=='closed')&&<form onSubmit={update}>{provider&&<div className="pa-fields"><label>Status<select value={status} disabled={busy} onChange={e=>setStatus(e.target.value as TicketStatus)}>{statuses.map(v=><option key={v} value={v}>{label(v)}</option>)}</select></label><label>Ticket priority<select value={ticketPriority} disabled={busy} onChange={e=>setTicketPriority(e.target.value as 'normal'|'high')}><option value="normal">Normal</option><option value="high">High</option></select></label></div>}<label>Reply<textarea maxLength={4000} value={reply} onChange={e=>setReply(e.target.value)}/></label><button className="primary-button" disabled={busy||(!reply.trim()&&(!provider||(status===detail.status&&ticketPriority===detail.priority)))}>{provider?'Save response / changes':'Send reply'}</button></form>}
    </article>}</section>;
}
