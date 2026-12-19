import {browserDateTime} from './browserTimeZone';
import { useAutoDismissMessage } from './useAutoDismissMessage';
import {useEffect,useRef,useState,type FormEvent} from 'react';
import {CheckCircle2,X,Plus,Trash2} from 'lucide-react';
import './InvoiceLineItems.css';
import {FileText,CalendarClock,Wallet} from 'lucide-react';
import {BillingActivity,BillingDetailsFields,BillingScheduleEditor,calculateBilling,initialBillingDetails} from './AdvancedBilling';
import {api,type InvoicePage,type InvoiceInput,type BillingInvoice,type InvoiceBillingDetails} from './api';

const errorText=(e:unknown)=>e instanceof Error?e.message:'Request failed';
const today=()=>new Date().toISOString().slice(0,10);
const currencyOptions=['INR','CAD','AUD','USD','GBP','EUR'];
const maxCents=999999999999;
const maxItems=50;
type DraftItem={key:string;description:string;quantity:string;unit_price:string};
const blankItem=():DraftItem=>({key:crypto.randomUUID(),description:'',quantity:'1',unit_price:''});
function itemCents(item:DraftItem):number|null{
  if(!/^[1-9]\d{0,6}$/.test(item.quantity)||Number(item.quantity)>1000000||!/^(?:0|[1-9]\d{0,9})(?:\.\d{1,2})?$/.test(item.unit_price))return null;
  const [whole,fraction='']=item.unit_price.split('.');
  const cents=Number(whole)*100+Number(fraction.padEnd(2,'0'));
  const qty=Number(item.quantity);
  if(cents<=0||cents>Math.floor(maxCents/qty))return null;
  return cents*qty;
}
const moneyText=(cents:number)=> (cents/100).toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2});

export default function BillingPanel({companyId,companyName,companyEmail,companyPhone,companyAddress='',companyTaxId='',companyContactName='',companyCountry='',companyWebsite='',issuerEmail='',issuerWebsite='',issuerName='',onChanged,defaultCurrency='CAD'}:{companyId:string;companyName:string;companyEmail:string;companyPhone:string;companyAddress?:string;companyTaxId?:string;companyContactName?:string;companyCountry?:string;companyWebsite?:string;issuerEmail?:string;issuerWebsite?:string;issuerName?:string;onChanged:()=>void;defaultCurrency?:string}){
  const [view,setView]=useState<'history'|'create'|'recurring'>('history');
  const [page,setPage]=useState(1),[version,setVersion]=useState(0),[rows,setRows]=useState<InvoicePage|null>(null),[loading,setLoading]=useState(true);
  const [query,setQuery]=useState(''),[search,setSearch]=useState(''),[status,setStatus]=useState(''),[filterCurrency,setFilterCurrency]=useState('');
  const [description,setDescription]=useState(''),[items,setItems]=useState<DraftItem[]>(()=>[blankItem()]),[currency,setCurrency]=useState(defaultCurrency),[due,setDue]=useState('');
  const cents=items.map(itemCents);
  const total=cents.reduce<number>((sum,value)=>sum+(value??0),0);
  const validItems=items.every((item,i)=>item.description.trim()&&cents[i]!==null)&&total<=maxCents;
  const updateItem=(key:string,changes:Partial<DraftItem>)=>setItems(old=>old.map(item=>item.key===key?{...item,...changes}:item));
  const [contactEmail,setContactEmail]=useState(companyEmail),[contactPhone,setContactPhone]=useState(companyPhone),[transactionId,setTransactionId]=useState('');
  const invoiceDefaults=()=>({...initialBillingDetails(),customer_address:companyAddress,customer_tax_id:companyTaxId,customer_contact_name:companyContactName,customer_country:companyCountry,customer_website:companyWebsite,issuer_email:issuerEmail,issuer_website:issuerWebsite});
  const [details,setDetails]=useState<InvoiceBillingDetails>(invoiceDefaults),[template,setTemplate]=useState<BillingInvoice|null>(null);
  const computed=calculateBilling(total,details);
  const [busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState(''),[success,setSuccess]=useState('');
  useAutoDismissMessage(success, setSuccess);
  const lock=useRef(false),pending=useRef<InvoiceInput|null>(null);
  const serverDate=rows?.today||today();
  function changeFilter(fn:()=>void){setPage(1);fn();}
  useEffect(()=>{let active=true;setLoading(true);api.platformInvoices(companyId,page,{q:search,status,currency:filterCurrency}).then(r=>{if(active)setRows(r);}).catch(e=>{if(active)setError(errorText(e));}).finally(()=>{if(active)setLoading(false);});return()=>{active=false;};},[companyId,page,version,search,status,filterCurrency]);
  async function run(fn:()=>Promise<void>){if(lock.current)return;lock.current=true;setBusy(true);setError('');setNotice('');try{await fn();setVersion(v=>v+1);onChanged();}catch(e){setError(errorText(e));}finally{lock.current=false;setBusy(false);}}
  function issue(e:FormEvent){
    e.preventDefault();
    if(!validItems){setError('Enter a valid service, whole quantity and positive unit price for every item.');return;}
    if(!computed){setError('Check the discount, tax rate and positive grand total (maximum 9,999,999,999.99).');return;}
    if(!contactEmail.trim()||!contactPhone.trim()){setError('Enter the billing email and contact number.');return;}
    if(!window.confirm('Issue an invoice for '+companyName+'? Issued amounts cannot be edited. Payment must be confirmed separately.'))return;
    void run(async()=>{
      const values={description:description.trim()||items[0].description.trim(),currency,amount:(computed.total/100).toFixed(2),billing_details:details,line_items:items.map(item=>({description:item.description.trim(),quantity:Number(item.quantity),unit_price:Number(item.unit_price).toFixed(2)})),due_on:due||null,contact_email:contactEmail.trim(),contact_phone:contactPhone.trim(),transaction_id:transactionId.trim()};
      const old=pending.current;
      const input=old&&JSON.stringify({...old,request_id:undefined})===JSON.stringify(values)?old:{...values,request_id:crypto.randomUUID()};
      pending.current=input;
      const row=await api.createPlatformInvoice(companyId,input);
      pending.current=null;setView('history');setTransactionId('');setDescription('');setItems([blankItem()]);setDetails({...invoiceDefaults(),issuer_contact_name:details.issuer_contact_name,issuer_phone:details.issuer_phone,issuer_address:details.issuer_address,issuer_country:details.issuer_country,issuer_tax_id:details.issuer_tax_id,issuer_email:details.issuer_email,issuer_website:details.issuer_website});setDue('');setPage(1);setStatus('');setFilterCurrency('');setSearch('');setQuery('');setNotice('');setSuccess('Invoice '+row.number+' created successfully and added to the company administrator’s invoice history.');
    });
  }
  function voidInvoice(row:BillingInvoice){
    if(!window.confirm('Void this unpaid invoice? The original record will remain in history.'))return;
    void run(async()=>{await api.voidPlatformInvoice(companyId,row.id);setPage(1);setNotice('Invoice voided.');});
  }
  function sendInvoice(row:BillingInvoice,document:'invoice'|'receipt'){
    void run(async()=>{const result=await api.sendPlatformInvoice(companyId,row.id,document);setNotice(`${result.document==='payment receipt'?'Payment receipt':'Invoice'} sent to ${result.recipient}.`);});
  }
  return <section className="pa-billing" aria-label="Billing and invoices">{success&&<div className="pa-success-toast" role="status"><CheckCircle2 size={19}/><span>{success}</span><button type="button" aria-label="Dismiss success message" onClick={()=>setSuccess('')}><X size={16}/></button></div>}<div className="pa-billing-heading"><div><h3>Billing &amp; invoices</h3><p>Manage charges and externally received payments for {companyName}.</p></div>{view!=='create'&&<button type="button" className="primary-button" disabled={busy} onClick={()=>setView('create')}><Plus size={16}/> Create invoice</button>}</div><nav className="pa-billing-tabs" aria-label="Billing sections">{([{id:'history',label:'Invoices & payments',icon:Wallet},{id:'create',label:'New invoice',icon:FileText},{id:'recurring',label:'Recurring billing',icon:CalendarClock}] as const).map(t=><button type="button" key={t.id} disabled={busy} className={view===t.id?'selected':''} aria-current={view===t.id?'page':undefined} onClick={()=>setView(t.id)}><t.icon size={17}/>{t.label}</button>)}</nav>
  {error&&<p className="pa-error" role="alert">{error}</p>}{notice&&<p className="pa-info" role="status">{notice}</p>}
  <div className="pa-billing-summary" hidden={view!=='history'}><p className="pa-renewal-description">Company-wide balances (currencies shown separately, excluding void invoices).</p>
  {rows?.totals.map(t=><div key={t.currency} className="pa-bill-total"><strong>{t.currency}</strong><span>Paid: {t.paid} · Outstanding: {t.unpaid}</span></div>)}</div>
  <section className="pa-billing-view" hidden={view!=='create'} aria-label="Create invoice form"><h3>Create invoice</h3><p className="pa-renewal-description">Issued invoices appear in the selected company’s Billing &amp; Invoices history. Email delivery is optional and separate.</p><form onSubmit={issue}>{issuerName&&<label>Issuing company<input value={issuerName} readOnly aria-readonly="true"/></label>}<label>Company name<input value={companyName} readOnly aria-readonly="true"/></label><div className="pa-fields"><label>Contact number *<input type="tel" autoComplete="tel" maxLength={32} required disabled={busy} value={contactPhone} onChange={e=>setContactPhone(e.target.value)} placeholder="Company contact number"/></label><label>Email *<input type="email" autoComplete="email" maxLength={254} required disabled={busy} value={contactEmail} onChange={e=>setContactEmail(e.target.value)} placeholder="Billing email"/></label></div><label>Transaction ID (if available)<input maxLength={120} disabled={busy} value={transactionId} onChange={e=>setTransactionId(e.target.value)} placeholder="Bank / UPI / payment reference"/><small>Leave blank if payment is pending. Entering a reference does not confirm payment.</small></label><label>Invoice title (optional)<input value={description} maxLength={300} disabled={busy} onChange={e=>setDescription(e.target.value)} placeholder="Subscription service / renewal"/></label>
  <div className="pa-fields"><label>Currency<select value={currency} disabled={busy} onChange={e=>setCurrency(e.target.value)}>{currencyOptions.map(c=><option key={c}>{c}</option>)}</select></label><label>Due date (optional)<input type="date" min={serverDate} value={due} disabled={busy} onChange={e=>setDue(e.target.value)}/></label></div>
  <div className="invoice-line-editor"><div className="invoice-line-heading"><strong>Invoice items</strong><button type="button" className="outline-button" disabled={busy||items.length>=maxItems} onClick={()=>setItems(old=>[...old,blankItem()])}><Plus size={15}/> Add item</button></div>
    {items.map((item,i)=><div className="invoice-line-inputs" key={item.key}>
      <label>Service / description *<input required disabled={busy} maxLength={300} value={item.description} onChange={e=>updateItem(item.key,{description:e.target.value})} placeholder="e.g. Annual subscription"/></label>
      <label>Quantity *<input required disabled={busy} type="number" min="1" max="1000000" step="1" value={item.quantity} onChange={e=>updateItem(item.key,{quantity:e.target.value})}/></label>
      <label>Unit price ({currency}) *<input required disabled={busy} type="number" min="0.01" max="9999999999.99" step="0.01" value={item.unit_price} onChange={e=>updateItem(item.key,{unit_price:e.target.value})}/></label>
      <div className="invoice-line-amount"><span>Amount ({currency})</span><strong>{cents[i]===null?'—':moneyText(cents[i]!)}</strong></div>
      <button type="button" className="outline-button invoice-line-remove" disabled={busy||items.length===1} aria-label={'Remove item '+(i+1)} title="Remove item" onClick={()=>setItems(old=>old.filter(row=>row.key!==item.key))}><Trash2 size={16}/></button>
    </div>)}
    <div className="invoice-line-total"><span>Items subtotal</span><strong>{validItems?currency+' '+moneyText(total):'—'}</strong></div>
    <small>All items use the selected currency.</small>
  </div>
  <BillingDetailsFields details={details} setDetails={setDetails} subtotal={total} currency={currency} busy={busy}/>
  <button type="submit" className="primary-button" disabled={busy}>{busy?'Please wait…':'Create invoice'}</button></form></section>
  <section className="pa-billing-view" hidden={view!=='recurring'} aria-label="Recurring billing settings"><p className="pa-renewal-description">Schedule future invoices and reminder emails. This does not collect payment or renew subscriptions.</p><BillingScheduleEditor companyId={companyId} template={template} rows={rows?.items||[]} serverDate={serverDate} busy={busy} run={run}/></section>
  <section className="pa-billing-view" hidden={view!=='history'} aria-label="Invoice and payment history"><h3>Invoice &amp; payment history</h3><p className="pa-renewal-description">Review payment records below each invoice. Approve only externally verified payments. A receipt becomes available after a payment is approved. Filters only change the list below.</p>
  <div className="pa-metric-grid" aria-label="Company invoice totals">{([['','All invoices','all'],['unpaid','Unpaid','unpaid'],['paid','Paid','paid'],['overdue','Overdue','overdue'],['void','Void','void']] as const).map(([key,label,stat])=><button type="button" key={stat} className="pa-stat pa-stat-link" disabled={busy} aria-pressed={status===key} onClick={()=>changeFilter(()=>setStatus(key))}><span>{label}</span><strong>{rows?.counts?.[stat]??'—'}</strong></button>)}</div>
  <form onSubmit={e=>{e.preventDefault();changeFilter(()=>setSearch(query.trim()));}}>
    <label>Search invoices<input value={query} maxLength={300} onChange={e=>setQuery(e.target.value)} placeholder="Invoice number, description or payment reference" disabled={busy}/></label>
    <div className="pa-fields"><label>Filter by invoice status<select value={status} disabled={busy} onChange={e=>changeFilter(()=>setStatus(e.target.value))}><option value="">All statuses</option><option value="unpaid">Unpaid</option><option value="paid">Paid</option><option value="overdue">Overdue</option><option value="void">Void</option></select></label><label>Filter currency<select value={filterCurrency} disabled={busy} onChange={e=>changeFilter(()=>setFilterCurrency(e.target.value))}><option value="">All currencies</option>{currencyOptions.map(c=><option key={c}>{c}</option>)}</select></label></div>
    <div className="pa-bill-actions"><button type="submit" className="outline-button" disabled={busy}>Search</button><button type="button" className="outline-button" disabled={busy} onClick={()=>changeFilter(()=>{setQuery('');setSearch('');setStatus('');setFilterCurrency('');})}>Clear filters</button><button type="button" className="outline-button" disabled={busy||loading} onClick={()=>setVersion(v=>v+1)}>Refresh</button><a className="outline-button" href={'/api/platform/companies/'+companyId+'/invoices/export/?'+new URLSearchParams({q:search,status,currency:filterCurrency})} download>Export CSV</a><a className="outline-button" href={'/api/platform/companies/'+companyId+'/invoices/export/?'+new URLSearchParams({q:search,status,currency:filterCurrency,export_format:'xlsx'})} download>Export Excel</a></div>
  </form>
  {!loading&&rows&&<p className="pa-renewal-description">{rows.total} matching invoice(s). Overdue invoices are also included in unpaid totals.</p>}{loading&&<p role="status">Loading invoices…</p>}{!loading&&rows?.items.length===0&&<p>{status||filterCurrency||search?'No matching invoices.':'No invoices yet.'}</p>}
  {!loading&&rows?.items.map(row=><article className="pa-bill-row pa-invoice-card" key={row.id}><div className="pa-invoice-card-head"><div><strong>{row.description}</strong><small>{row.number}</small></div><div className="pa-invoice-card-amount"><span className={'pa-invoice-badge '+(row.overdue?'overdue':row.display_status||row.status)}>{row.overdue?'OVERDUE':row.display_status==='partial'?'PARTIALLY PAID':row.status.toUpperCase()}</span></div></div>{row.line_items&&row.line_items.length>1&&<details className="invoice-item-details"><summary>{row.line_items.length} invoice items</summary><ul>{row.line_items.map((item,i)=><li key={i}>{item.description} · {item.quantity} × {row.currency} {item.unit_price} = {row.currency} {item.amount}</li>)}</ul></details>}<div className="pa-invoice-meta"><span><b>Company</b> {row.company_name}</span><span><b>Issued</b> {row.issued_on}</span><span><b>Due</b> {row.due_on||'Not specified'}</span></div><details className="pa-transaction-details pa-invoice-contact"><summary>Invoice contact &amp; details</summary><small>Email: {row.contact_email||'Not specified'}</small><small>Phone: {row.contact_phone||'Not specified'}</small><small>Created: {browserDateTime(row.created_at)} (local time)</small>{row.transaction_id&&<small>Invoice transaction reference: {row.transaction_id}</small>}</details>
  <BillingActivity row={row} companyId={companyId} serverDate={serverDate} busy={busy} run={run}/><div className="pa-invoice-document-section"><div className="pa-document-grid">
    <div><strong>Invoice</strong><small>Request for payment</small><div className="pa-bill-actions"><a className="outline-button" href={'/api/platform/companies/'+companyId+'/invoices/'+row.id+'/pdf/?document=invoice'} download>Download PDF</a>{row.status!=='void'&&<button type="button" className="outline-button" disabled={busy} onClick={()=>sendInvoice(row,'invoice')}>Send invoice</button>}</div></div>
    <div><strong>Payment receipt</strong><small>{row.receipt_number?'Proof of received payment':'Available after payment approval'}</small>{row.receipt_number&&<div className="pa-bill-actions"><a className="outline-button" href={'/api/platform/companies/'+companyId+'/invoices/'+row.id+'/pdf/?document=receipt'} download>Download PDF</a>{row.status!=='void'&&<button type="button" className="outline-button" disabled={busy} onClick={()=>sendInvoice(row,'receipt')}>Send receipt</button>}</div>}</div>
  </div>{row.status!=='void'&&<details className="pa-invoice-more"><summary>More invoice actions</summary><div className="pa-bill-actions"><button type="button" className="outline-button" disabled={busy} onClick={()=>{setTemplate({...row});setView('recurring');}}>Use as recurring template</button>{row.status==='unpaid'&&!row.entries?.some(entry=>entry.status!=='rejected')&&!Number(row.received_amount||0)&&<button type="button" className="outline-button" disabled={busy} onClick={()=>voidInvoice(row)}>Void</button>}</div></details>}</div></article>)}
  {rows&&rows.total>rows.page_size&&<div className="pa-pagination"><span>Page {page}</span><button type="button" className="outline-button" disabled={busy||loading||page<=1} onClick={()=>{setPage(p=>p-1);}}>Previous</button><button type="button" className="outline-button" disabled={busy||loading||page*rows.page_size>=rows.total} onClick={()=>{setPage(p=>p+1);}}>Next</button></div>}</section></section>;
}
