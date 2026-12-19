import {browserTimeZone} from './browserTimeZone';
import {ScheduleTimeZone} from './ScheduleTimeZone';
import {useEffect,useRef,useState,type FormEvent} from 'react';
import {api,type BillingInvoice,type BillingEntry,type BillingEntryInput,type BillingSchedule,type InvoiceBillingDetails} from './api';
import './AdvancedBilling.css';

export const initialBillingDetails=():InvoiceBillingDetails=>({customer_contact_name:'',customer_country:'',customer_website:'',issuer_contact_name:'',issuer_email:'',issuer_phone:'',issuer_website:'',issuer_country:'',payment_terms:'',customer_address:'',customer_tax_id:'',issuer_address:'',issuer_tax_id:'',tax_label:'GST',tax_rate:'0',discount_type:'none',discount_value:'0'});
const parseCents=(value:string):number|null=>{
  if(!/^(?:0|[1-9]\d{0,9})(?:\.\d{1,2})?$/.test(value))return null;
  const [whole,fraction='']=value.split('.');
  return Number(whole)*100+Number(fraction.padEnd(2,'0'));
};
const roundedPercent=(cents:number,bps:number)=>Math.floor(cents/10000)*bps+Math.floor(((cents%10000)*bps+5000)/10000);
export function calculateBilling(subtotal:number,details:InvoiceBillingDetails){
  const rate=parseCents(details.tax_rate),discountValue=details.discount_type==='none'?0:parseCents(details.discount_value);
  if(rate===null||rate>10000||discountValue===null||(details.discount_type==='percent'&&discountValue>10000))return null;
  const discount=details.discount_type==='percent'?roundedPercent(subtotal,discountValue):discountValue;
  if(discount>subtotal)return null;
  const taxable=subtotal-discount,tax=roundedPercent(taxable,rate),total=taxable+tax;
  return total>0&&total<=999999999999?{subtotal,discount,taxable,tax,total}:null;
}
const display=(cents:number)=> (cents/100).toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2});
const methods=[['bank_transfer','Bank transfer'],['upi','UPI'],['net_banking','Net banking'],['credit_card','Credit card'],['debit_card','Debit card'],['card','Card (external)'],['wire_transfer','International wire transfer'],['cash','Cash'],['cheque','Cheque'],['other','Other']];

export function BillingDetailsFields({details,setDetails,subtotal,currency,busy}:{details:InvoiceBillingDetails;setDetails:(value:InvoiceBillingDetails)=>void;subtotal:number;currency:string;busy:boolean}){
  const update=(changes:Partial<InvoiceBillingDetails>)=>setDetails({...details,...changes});
  const totals=calculateBilling(subtotal,details);
  return <div className="advanced-billing-fields">
    <h4>Customer billing details</h4>
    <div className="pa-fields"><label>Customer contact person<input autoComplete="name" maxLength={140} disabled={busy} value={details.customer_contact_name||''} onChange={e=>update({customer_contact_name:e.target.value})} placeholder="Full name"/></label><label>Customer country<input maxLength={80} disabled={busy} value={details.customer_country||''} onChange={e=>update({customer_country:e.target.value})}/></label><label>Customer website (optional)<input type="url" maxLength={250} disabled={busy} value={details.customer_website||''} onChange={e=>update({customer_website:e.target.value})}/></label></div>
    <div className="pa-fields"><label>Customer billing address<textarea maxLength={500} disabled={busy} value={details.customer_address} onChange={e=>update({customer_address:e.target.value})}/></label><label>Customer GST / VAT / Tax ID<input maxLength={60} disabled={busy} value={details.customer_tax_id} onChange={e=>update({customer_tax_id:e.target.value})}/></label></div>
    <h4>Issuing company details</h4>
    <div className="pa-fields"><label>Issuer contact person<input maxLength={140} disabled={busy} value={details.issuer_contact_name||''} onChange={e=>update({issuer_contact_name:e.target.value})}/></label><label>Issuer email<input type="email" maxLength={254} disabled={busy} value={details.issuer_email||''} onChange={e=>update({issuer_email:e.target.value})}/></label><label>Issuer phone<input type="tel" maxLength={32} disabled={busy} value={details.issuer_phone||''} onChange={e=>update({issuer_phone:e.target.value})} placeholder="Include country code"/></label><label>Issuer website<input type="url" maxLength={250} disabled={busy} value={details.issuer_website||''} onChange={e=>update({issuer_website:e.target.value})}/></label><label>Issuer country<input maxLength={80} disabled={busy} value={details.issuer_country||''} onChange={e=>update({issuer_country:e.target.value})}/></label></div>
    <div className="pa-fields"><label>Issuer billing address<textarea maxLength={500} disabled={busy} value={details.issuer_address} onChange={e=>update({issuer_address:e.target.value})}/></label><label>Issuer GST / VAT / Tax ID<input maxLength={60} disabled={busy} value={details.issuer_tax_id} onChange={e=>update({issuer_tax_id:e.target.value})}/></label></div>
    <label>Payment terms / invoice notes (optional)<textarea maxLength={500} disabled={busy} value={details.payment_terms||''} onChange={e=>update({payment_terms:e.target.value})} placeholder="Payment instructions or agreed terms"/></label>
    <h4>Discount and tax</h4>
    <div className="pa-fields"><label>Discount type<select value={details.discount_type} disabled={busy} onChange={e=>update({discount_type:e.target.value as InvoiceBillingDetails['discount_type'],discount_value:'0'})}><option value="none">No discount</option><option value="fixed">Fixed amount</option><option value="percent">Percentage</option></select></label>{details.discount_type!=='none'&&<label>Discount ({details.discount_type==='percent'?'%':currency})<input type="number" min="0" max={details.discount_type==='percent'?100:9999999999.99} step="0.01" required disabled={busy} value={details.discount_value} onChange={e=>update({discount_value:e.target.value})}/></label>}</div>
    <div className="pa-fields"><label>Tax name<input maxLength={30} disabled={busy} value={details.tax_label} onChange={e=>update({tax_label:e.target.value})} placeholder="GST, VAT, HST…"/></label><label>Tax rate (%)<input type="number" min="0" max="100" step="0.01" required disabled={busy} value={details.tax_rate} onChange={e=>update({tax_rate:e.target.value})}/></label></div>
    <small>Enter the applicable tax rate yourself. Discount is deducted before tax. All entered details are saved with the issued invoice.</small>
    <div className="billing-calculation"><div><span>Subtotal</span><strong>{currency} {display(subtotal)}</strong></div><div><span>Discount</span><strong>{totals?currency+' '+display(totals.discount):'—'}</strong></div><div><span>Taxable amount</span><strong>{totals?currency+' '+display(totals.taxable):'—'}</strong></div><div><span>{details.tax_label||'Tax'}</span><strong>{totals?currency+' '+display(totals.tax):'—'}</strong></div><div className="billing-calculation-total"><span>Grand total</span><strong>{totals?currency+' '+display(totals.total):'—'}</strong></div></div>
  </div>;
}



export function BillingScheduleEditor({companyId,template,rows,busy,run}:{companyId:string;template:BillingInvoice|null;rows:BillingInvoice[];serverDate:string;busy:boolean;run:(fn:()=>Promise<void>)=>Promise<void>}){
  const [schedule,setSchedule]=useState<BillingSchedule|null>(null),[error,setError]=useState(''),[notice,setNotice]=useState('');
  useEffect(()=>{let active=true;setSchedule(null);setError('');api.billingSchedule(companyId).then(r=>{if(active)setSchedule({...r,next_time:r.next_time||'00:00',time_zone:r.time_zone||browserTimeZone()});}).catch(e=>{if(active)setError(e instanceof Error?e.message:'Could not load billing schedule');});return()=>{active=false;};},[companyId]);
  useEffect(()=>{if(template)setSchedule(old=>old?{...old,source_invoice:template.id,source_number:template.number}:old);},[template]);
  if(!schedule)return <p role="status">{error||'Loading billing schedule…'}</p>;
  const update=(changes:Partial<BillingSchedule>)=>{setNotice('');setSchedule(old=>old?{...old,...changes}:old);};
  const available=rows.filter(row=>row.status!=='void');
  function save(e:FormEvent){e.preventDefault();if(!schedule)return;
    if(schedule.enabled&&!window.confirm('Enable automatic recurring invoices using the exact charges and billing details from the selected invoice? This does not renew the subscription or collect payment.'))return;
    void run(async()=>{setSchedule(await api.saveBillingSchedule(companyId,schedule));setNotice('Billing schedule saved.');});
  }
  return <section className="advanced-billing-fields"><h3>Recurring invoices &amp; payment reminders</h3>
    <form onSubmit={save}><label className="billing-check"><input type="checkbox" checked={schedule.enabled} disabled={busy} onChange={e=>update({enabled:e.target.checked})}/> Automatically generate invoices</label>
    <div className="pa-fields"><label>Invoice template<select value={schedule.source_invoice||''} disabled={busy} required={schedule.enabled} onChange={e=>update({source_invoice:e.target.value||null,source_number:available.find(row=>row.id===e.target.value)?.number||null})}><option value="">Select existing invoice</option>{schedule.source_invoice&&!available.some(row=>row.id===schedule.source_invoice)&&<option value={schedule.source_invoice}>{schedule.source_number||schedule.source_invoice}</option>}{available.map(row=><option key={row.id} value={row.id}>{row.description} · {row.currency} {row.amount} · {row.number}</option>)}</select></label><label>Billing cycle<select value={schedule.cycle} disabled={busy} onChange={e=>update({cycle:e.target.value as BillingSchedule['cycle']})}><option value="monthly">Monthly</option><option value="yearly">Yearly</option></select></label></div>
    <div className="pa-fields"><label>Next invoice date<input type="date" required={schedule.enabled} disabled={busy} value={schedule.next_on||''} onChange={e=>update({next_on:e.target.value||null})}/></label><label>Next invoice time<input type="time" required disabled={busy} value={schedule.next_time?.slice(0,5)||'00:00'} onChange={e=>update({next_time:e.target.value})}/></label>{(schedule.enabled||schedule.reminders_enabled)&&<ScheduleTimeZone id="billing-time-zones" value={schedule.time_zone||browserTimeZone()} onChange={zone=>update({time_zone:zone})} disabled={busy}/>}<label>Payment due after (days)<input type="number" min="0" max="365" required disabled={busy} value={schedule.due_days} onChange={e=>update({due_days:Number(e.target.value)})}/></label></div>
    <label className="billing-check"><input type="checkbox" checked={schedule.reminders_enabled} disabled={busy} onChange={e=>update({reminders_enabled:e.target.checked})}/> Send automatic email payment reminders</label>
    <label>Remind before due date (days)<input type="number" min="0" max="30" required value={schedule.reminder_days} disabled={busy} onChange={e=>update({reminder_days:Number(e.target.value)})}/></label>
    <small>One upcoming-due and one overdue reminder per invoice. Uses the saved billing time zone, including daylight saving changes. Invoices generate on the first scheduler check at or after the selected local time. Requires configured email delivery and the running VPS scheduler. Missed cycles issue one invoice and skip older cycles. No automatic payment or subscription renewal.</small>
    {schedule.last_invoice&&<small>Last recurring invoice: {schedule.last_invoice}</small>}
    <button type="submit" className="primary-button" disabled={busy}>Save billing schedule</button>{notice&&<small role="status">{notice}</small>}</form>
  </section>;
}

export const invoiceMoney=(currency:string,amount:string|number)=>currency+' '+Number(amount).toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2});

export function InvoiceBalances({row}:{row:BillingInvoice}){
  return <div className="billing-balances"><span>Received <strong>{row.currency} {row.received_amount??(row.status==='paid'?row.amount:'0.00')}</strong></span><span>Credit notes <strong>{row.currency} {row.credit_amount??'0.00'}</strong></span><span>Refunded <strong>{row.currency} {row.refund_amount??'0.00'}</strong></span><span>Balance due <strong>{row.currency} {row.balance_due??(row.status==='unpaid'?row.amount:'0.00')}</strong></span>{Number(row.refundable_amount)>0&&<span>Refundable credit <strong>{row.currency} {row.refundable_amount}</strong></span>}</div>;
}

export function BillingActivity({row,companyId,serverDate,busy,run}:{row:BillingInvoice;companyId:string;serverDate:string;busy:boolean;run:(fn:()=>Promise<void>)=>Promise<void>}){
  const [kind,setKind]=useState<BillingEntry['kind']|''>(''),[amount,setAmount]=useState(''),[day,setDay]=useState(serverDate),[method,setMethod]=useState('bank_transfer'),[reference,setReference]=useState(''),[note,setNote]=useState('');
  const pending=useRef<BillingEntryInput|null>(null);
  const limit=kind==='credit'?Math.max(0,Number(row.amount)-Number(row.credit_amount||0)):kind==='refund'?Number(row.refundable_amount||0):Number(row.balance_due??(row.status==='unpaid'?row.amount:0));
  const canPayment=row.status==='unpaid'&&Number(row.balance_due??row.amount)>0;
  const canCredit=row.status!=='void'&&Number(row.amount)>Number(row.credit_amount||0);
  const canRefund=row.status!=='void'&&Number(row.refundable_amount||0)>0;
  function open(next:BillingEntry['kind']){setKind(next);setAmount('');setDay(serverDate);setReference('');setNote('');}
  function save(e:FormEvent){e.preventDefault();if(!kind)return;
    const prompt=kind==='payment'?'Submit this external payment for verification? It will not reduce the balance until approved.':kind==='credit'?'Issue this permanent credit note against the invoice?':'Confirm that this refund has already been sent outside TeamWorkspace?';
    if(!window.confirm(prompt))return;
    const values={kind,amount,occurred_on:day,method:kind==='credit'?undefined:method,reference:kind==='credit'?'':reference.trim(),note:note.trim()};
    const old=pending.current;
    const input=old&&JSON.stringify({...old,request_id:undefined})===JSON.stringify(values)?old:{...values,request_id:crypto.randomUUID()};
    pending.current=input;
    void run(async()=>{await api.addBillingEntry(companyId,row.id,input);pending.current=null;setKind('');});
  }
  function decide(entry:BillingEntry,decision:'approve'|'reject'){
    let reason='';
    if(decision==='approve'){if(!window.confirm('Confirm you independently verified that the external payment was received?'))return;}
    else{const text=window.prompt('Rejection reason');if(!text?.trim())return;reason=text.trim().slice(0,300);}
    void run(async()=>{await api.reviewBillingEntry(companyId,row.id,entry.id,decision,reason);});
  }
  const entries=row.entries||[];
  const pendingCount=entries.filter(entry=>entry.status==='pending').length;
  const received=row.received_amount??(row.status==='paid'?row.amount:'0.00');
  const balance=row.balance_due??(row.status==='unpaid'?row.amount:'0.00');
  const hasAdjustments=Number(row.credit_amount)>0||Number(row.refund_amount)>0||Number(row.refundable_amount)>0;
  return <div className="advanced-billing-activity pa-compact-payment">
    <div className="pa-invoice-money-grid" aria-label="Invoice balance summary">
      <div><span>Invoice total</span><strong>{invoiceMoney(row.currency,row.amount)}</strong></div>
      <div className="received"><span>Payment received</span><strong>{invoiceMoney(row.currency,received)}</strong></div>
      <div className={Number(balance)>0?'due':'settled'}><span>Balance due</span><strong>{invoiceMoney(row.currency,balance)}</strong></div>
    </div>
    {hasAdjustments&&<div className="pa-adjustment-summary">
      {Number(row.credit_amount)>0&&<span>Credit notes: <strong>{invoiceMoney(row.currency,row.credit_amount!)}</strong></span>}
      {Number(row.refund_amount)>0&&<span>Refunded: <strong>{invoiceMoney(row.currency,row.refund_amount!)}</strong></span>}
      {Number(row.refundable_amount)>0&&<span>Refundable credit: <strong>{invoiceMoney(row.currency,row.refundable_amount!)}</strong></span>}
    </div>}
    <div className="pa-payment-toolbar"><div><h4>Payment history</h4><small>{entries.length+(row.payment?1:0)} recorded transaction(s){pendingCount?' · '+pendingCount+' awaiting verification':''}</small></div>
      {canPayment&&<button type="button" className="primary-button" disabled={busy} onClick={()=>open('payment')}>+ Record payment</button>}
    </div>
    {pendingCount>0&&<p className="pa-payment-review-note" role="status">Verify the received amount and transaction reference against your bank records before approving.</p>}
    {entries.length>0||row.payment?<div className="pa-payment-table-scroll" tabIndex={0} aria-label="Payment transactions"><table className="pa-payment-table">
      <thead><tr><th scope="col">Date / type</th><th scope="col">Method / reference</th><th scope="col">Amount</th><th scope="col">Status</th><th scope="col">Actions</th></tr></thead>
      <tbody>{row.payment&&<tr><td>{row.payment.paid_on}<small>Payment</small></td><td>{methods.find(([key])=>key===row.payment?.method)?.[1]||row.payment.method.replace(/_/g,' ')}<small>{row.payment.reference}</small>{row.payment.note&&<small>{row.payment.note}</small>}</td><td className="pa-payment-amount">{invoiceMoney(row.currency,row.amount)}</td><td><span className="pa-invoice-badge paid">Approved</span></td><td>—</td></tr>}
      {entries.map(entry=><tr key={entry.id}>
        <td>{entry.occurred_on}<small>{entry.kind==='credit'?'Credit note':entry.kind==='refund'?'Refund':'Payment'}</small></td>
        <td>{methods.find(([key])=>key===entry.method)?.[1]||entry.method.replace(/_/g,' ')||'—'}<small>{entry.reference||'No transaction reference'}</small><details className="pa-transaction-details"><summary>Record details</summary><small>Record ID: {entry.number}</small>{entry.note&&<small>Note: {entry.note}</small>}{entry.decision_reason&&<small>Review: {entry.decision_reason}</small>}</details></td>
        <td className="pa-payment-amount">{invoiceMoney(row.currency,entry.amount)}</td>
        <td><span className={'pa-invoice-badge '+(entry.status==='approved'?'paid':entry.status==='rejected'?'unpaid':'pending')}>{entry.status==='pending'?'Pending review':entry.status==='approved'?'Approved':'Rejected'}</span></td>
        <td><div className="pa-payment-row-actions">{entry.has_proof&&<a className="outline-button" href={'/api/platform/companies/'+companyId+'/invoices/'+row.id+'/entries/'+entry.id+'/proof/'} download>View proof</a>}{entry.status==='pending'&&<><button type="button" className="primary-button pa-approve-payment" disabled={busy} onClick={()=>decide(entry,'approve')}>Approve</button><button type="button" className="outline-button" disabled={busy} onClick={()=>decide(entry,'reject')}>Reject</button></>}{entry.kind==='credit'&&entry.status==='approved'&&<a className="outline-button" href={'/api/platform/companies/'+companyId+'/invoices/'+row.id+'/entries/'+entry.id+'/credit-note/'} download>Credit note PDF</a>}{!entry.has_proof&&entry.status!=='pending'&&!(entry.kind==='credit'&&entry.status==='approved')&&<span>—</span>}</div></td>
      </tr>)}</tbody></table></div>:<p className="pa-payment-empty">No payments recorded yet.</p>}
    {(canCredit||canRefund||!!row.reminders?.length)&&<details className="pa-invoice-more"><summary>Adjustments &amp; reminder history</summary>
      {!!row.reminders?.length&&<small>Reminders: {row.reminders.map(r=>r.stage+' — '+r.status).join(' · ')}</small>}
      {(canCredit||canRefund)&&<div className="pa-bill-actions">{canCredit&&<button type="button" className="outline-button" disabled={busy} onClick={()=>open('credit')}>Issue credit note</button>}{canRefund&&<button type="button" className="outline-button" disabled={busy} onClick={()=>open('refund')}>Record refund</button>}</div>}
    </details>}
    {kind&&<form className="advanced-billing-fields pa-payment-form" onSubmit={save}><strong>{kind==='payment'?'Submit payment for verification':kind==='credit'?'Issue credit note':'Record external refund'}</strong><small>Maximum: {row.currency} {limit.toFixed(2)}</small><div className="pa-fields"><label>Amount ({row.currency})<input type="number" min="0.01" max={limit.toFixed(2)} step="0.01" required disabled={busy} value={amount} onChange={e=>setAmount(e.target.value)}/></label><label>Date<input type="date" min={row.issued_on} max={serverDate} required disabled={busy} value={day} onChange={e=>setDay(e.target.value)}/></label></div>
      {kind!=='credit'&&<div className="pa-fields"><label>Method<select disabled={busy} value={method} onChange={e=>setMethod(e.target.value)}>{methods.map(([value,label])=><option key={value} value={value}>{label}</option>)}</select></label><label>Transaction reference<input required maxLength={120} disabled={busy} value={reference} onChange={e=>setReference(e.target.value)}/></label></div>}
      <label>{kind==='payment'?'Note (optional)':'Reason *'}<textarea required={kind!=='payment'} maxLength={300} disabled={busy} value={note} onChange={e=>setNote(e.target.value)}/></label><div className="pa-bill-actions"><button type="submit" className="primary-button" disabled={busy||limit<=0}>{kind==='payment'?'Submit for verification':kind==='credit'?'Confirm credit note':'Confirm recorded refund'}</button><button type="button" className="outline-button" disabled={busy} onClick={()=>setKind('')}>Cancel</button></div></form>}
  </div>;
}
