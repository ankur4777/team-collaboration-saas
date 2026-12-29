import {browserDateTime} from './browserTimeZone';
import {useEffect,useState} from 'react';
import {Download,FileText,RefreshCw} from 'lucide-react';
import {api,type InvoicePage} from './api';
import './CompanyInvoiceHistory.css';
import './InvoiceLineItems.css';
import {InvoiceBalances} from './AdvancedBilling';
import {WorkspacePaymentProof} from './WorkspaceBillingTools';

const message=(error:unknown)=>error instanceof Error?error.message:'Could not load invoice history.';

export default function CompanyInvoiceHistory(){
  const [data,setData]=useState<InvoicePage|null>(null),[page,setPage]=useState(1),[status,setStatus]=useState('');
  const [draft,setDraft]=useState({q:'',start:'',end:''}),[filters,setFilters]=useState({q:'',start:'',end:''});
  const [loading,setLoading]=useState(true),[error,setError]=useState(''),[version,setVersion]=useState(0);
  useEffect(()=>{
    let active=true,inFlight=false;
    setData(null);setLoading(true);setError('');
    async function load(foreground=false){
      if(!active||inFlight)return;
      inFlight=true;
      if(foreground)setLoading(true);
      try{const result=await api.workspaceInvoices(page,status,filters);if(active){setData(result);setError('');}}
      catch(reason){if(active){setData(null);setError(message(reason));}}
      finally{inFlight=false;if(active)setLoading(false);}
    }
    const refreshVisible=()=>{if(document.visibilityState==='visible')void load();};
    void load(true);
    const timer=window.setInterval(refreshVisible,30000);
    window.addEventListener('focus',refreshVisible);
    document.addEventListener('visibilitychange',refreshVisible);
    return()=>{active=false;window.clearInterval(timer);window.removeEventListener('focus',refreshVisible);document.removeEventListener('visibilitychange',refreshVisible);};
  },[page,status,version,filters]);
  return <section className="settings-card company-invoice-history" aria-labelledby="company-invoices-heading">
    <div className="settings-card-head"><FileText size={19}/><div><h2 id="company-invoices-heading">Invoice history</h2><p>View invoices and download payment receipts.</p></div>
      <button type="button" className="outline-button" disabled={loading} onClick={()=>setVersion(v=>v+1)}><RefreshCw size={15}/> Refresh</button>
    </div>
    {Boolean(data?.totals.length)&&<div className="billing-currency-grid">{data?.totals.map(total=><div className="company-invoice-total" key={total.currency}><strong className="billing-currency-label">{total.currency}</strong><div className="billing-total-stat"><span>Paid</span><strong>{total.currency} {total.paid}</strong></div><div className="billing-total-stat"><span>Outstanding</span><strong>{total.currency} {total.unpaid}</strong></div></div>)}</div>}
    <div className="billing-invoice-filter-box"><div className="company-invoice-filters"><label htmlFor="company-invoice-status">Status</label><select id="company-invoice-status" value={status} onChange={event=>{setStatus(event.target.value);setPage(1);}}><option value="">All invoices</option><option value="unpaid">Unpaid</option><option value="paid">Paid</option><option value="partial">Partially paid</option><option value="overdue">Overdue</option><option value="void">Void</option></select></div>
    <form className="workspace-billing-form" onSubmit={e=>{e.preventDefault();setPage(1);setFilters({...draft});}}>
      <div className="workspace-billing-grid"><label>Search invoices<input value={draft.q} maxLength={300} placeholder="Invoice number, description or reference" onChange={e=>setDraft(d=>({...d,q:e.target.value}))}/></label><label>Issued from<input type="date" value={draft.start} max={draft.end||undefined} onChange={e=>setDraft(d=>({...d,start:e.target.value}))}/></label><label>Issued through<input type="date" value={draft.end} min={draft.start||undefined} onChange={e=>setDraft(d=>({...d,end:e.target.value}))}/></label></div>
      <div className="workspace-billing-actions"><button type="submit" className="primary-button">Search</button><button type="button" className="outline-button" onClick={()=>{setDraft({q:'',start:'',end:''});setFilters({q:'',start:'',end:''});setStatus('');setPage(1);}}>Clear filters</button><a className="outline-button" href={'/api/workspace/invoices/archive/?'+new URLSearchParams({status,...filters})} download><Download size={15}/> Download all matching PDFs (ZIP)</a></div>
      <small>ZIP includes invoices and available receipts, up to 200 invoices / 64 MB. Narrow date filters for larger histories.</small></form></div>
    {error&&<p className="settings-error" role="alert">{error}</p>}
    {loading&&<p role="status">Loading invoice history…</p>}
    {!loading&&!error&&data?.items.length===0&&<p className="company-invoice-empty">{status?'No invoices match the selected status.':'No invoices have been issued for this workspace.'}</p>}
    {!loading&&!error&&data?.items.map(invoice=><article className="company-invoice-row" key={invoice.id}>
      <div className="company-invoice-main"><strong>{invoice.description}</strong>{invoice.line_items&&invoice.line_items.length>1&&<details className="invoice-item-details"><summary>{invoice.line_items.length} invoice items</summary><ul>{invoice.line_items.map((item,i)=><li key={i}>{item.description} · {item.quantity} × {invoice.currency} {item.unit_price} = {invoice.currency} {item.amount}</li>)}</ul></details>}<small>{invoice.number} · Issued {invoice.issued_on} · Created {browserDateTime(invoice.created_at)} (local time){invoice.due_on?` · Due ${invoice.due_on}`:''}</small><small>{invoice.company_name} · {invoice.contact_email||'Email not specified'}{invoice.contact_phone?' · '+invoice.contact_phone:''}</small>{invoice.transaction_id&&<small>Invoice transaction reference: {invoice.transaction_id}</small>}</div>
      <div className="company-invoice-amount"><strong>{invoice.currency} {invoice.amount}</strong><span className={`company-invoice-status ${invoice.overdue?'overdue':invoice.status}`}>{invoice.overdue?'Overdue':invoice.display_status==='partial'?'Partially paid':invoice.status}</span></div>
      <InvoiceBalances row={invoice}/>
      {invoice.entries?.map(entry=><div className="company-invoice-payment workspace-billing-entry" key={entry.id}><small>{entry.kind==='credit'?'Credit note':entry.kind==='refund'?'Refund':'Payment'} · {invoice.currency} {entry.amount} · {entry.occurred_on} · {entry.reference||entry.number} · <strong>{entry.status}</strong></small>{entry.decision_reason&&<small>Review: {entry.decision_reason}</small>}{entry.has_proof&&<a className="outline-button" href={'/api/workspace/invoices/'+invoice.id+'/entries/'+entry.id+'/proof/'} download>Download submitted proof</a>}</div>)}
      {!!invoice.reminders?.length&&<small className="company-invoice-payment">Email reminders: {invoice.reminders.map(r=>r.stage+' sent'+(r.sent_at?' '+new Date(r.sent_at).toLocaleDateString():'')).join(' · ')}</small>}
      <WorkspacePaymentProof invoice={invoice} serverDate={data.today||new Date().toISOString().slice(0,10)} onSubmitted={()=>setVersion(v=>v+1)}/>
      {invoice.payment&&<small className="company-invoice-payment">Paid {invoice.payment.paid_on} · {invoice.payment.method.replace(/_/g,' ')} · Ref: {invoice.payment.reference}</small>}
      <div className="company-invoice-documents"><a className="outline-button" href={`/api/workspace/invoices/${invoice.id}/pdf/?document=invoice`} download aria-label={`Download invoice ${invoice.number}`}><Download size={15}/> Invoice PDF</a>{invoice.receipt_number&&<a className="outline-button" href={`/api/workspace/invoices/${invoice.id}/pdf/?document=receipt`} download aria-label={`Download receipt ${invoice.number}`}><Download size={15}/> Receipt PDF</a>}</div>
    </article>)}
    {data&&data.total>data.page_size&&<div className="company-invoice-pagination"><span>{data.total} invoices · Page {page}</span><div><button type="button" className="outline-button" disabled={loading||page<=1} onClick={()=>setPage(value=>value-1)}>Previous</button><button type="button" className="outline-button" disabled={loading||page*data.page_size>=data.total} onClick={()=>setPage(value=>value+1)}>Next</button></div></div>}
  </section>;
}
