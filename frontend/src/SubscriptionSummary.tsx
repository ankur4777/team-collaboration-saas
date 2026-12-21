import {useEffect,useState} from 'react';
import {CalendarDays,Clock,AlertCircle,RefreshCw} from 'lucide-react';
import {api,type SubscriptionAccess,type SubscriptionTiming} from './api';

export function countdownLabel(seconds:number){
  const total=Math.max(0,Math.floor(seconds));
  if(total===0)return '0 minutes remaining';
  if(total<60)return 'Less than 1 minute remaining';
  const days=Math.floor(total/86400),hours=Math.floor(total%86400/3600),minutes=Math.floor(total%3600/60);
  return days>0?`${days}d ${hours}h remaining`:`${hours}h ${minutes}m remaining`;
}

export function initialSeconds(timing:SubscriptionTiming){
  if(!timing.expires_at||!timing.server_now)return null;
  const delta=(Date.parse(timing.expires_at)-Date.parse(timing.server_now))/1000;
  return Number.isFinite(delta)?Math.max(0,Math.ceil(delta)):null;
}

function useRemaining(timing:SubscriptionTiming){
  const {expires_at,server_now}=timing;
  const [value,setValue]=useState<number|null>(()=>initialSeconds(timing));
  useEffect(()=>{
    const initial=initialSeconds({expires_at,server_now});
    const received=performance.now();
    const tick=()=>setValue(initial===null?null:Math.max(0,Math.ceil(initial-(performance.now()-received)/1000)));
    tick();
    const timer=window.setInterval(tick,1000);
    return()=>window.clearInterval(timer);
  },[expires_at,server_now]);
  return value;
}

export function SubscriptionSummary({subscription:sub,compact=false,onDetails,hideRenewal=false}:{subscription:SubscriptionAccess;compact?:boolean;onDetails?:()=>void;hideRenewal?:boolean}){
  const remaining=useRemaining(sub);
  const [renewalSending,setRenewalSending]=useState(false);
  const [renewalSent,setRenewalSent]=useState(false);
  const [renewalError,setRenewalError]=useState('');
  const [renewalDialogOpen,setRenewalDialogOpen]=useState(false);
  const timed=sub.status==='active'||sub.status==='trial';
  const expired=sub.status==='expired'||timed&&remaining===0;
  const warning=timed&&remaining!==null&&remaining<=7*86400;
  const urgent=warning&&remaining!==null&&remaining<=86400;
  const active=sub.status==='active'&&!warning&&!expired;
  const label=sub.status==='unassigned'?'No assigned plan':sub.status==='expired'?'Subscription expired':timed?(remaining===null?(sub.ends_on?'Checking expiry…':'No expiry date'):countdownLabel(remaining)):sub.status;
  const status=sub.status.charAt(0).toUpperCase()+sub.status.slice(1);
  async function requestRenewal(){
    if(renewalSending||renewalSent)return;
    setRenewalSending(true);setRenewalError('');
    try{
      await api.createSupportTicket({
        subject:`Renewal request: ${sub.plan||'workspace subscription'}`.slice(0,160),
        priority:'normal',
        body:`Our workspace subscription has expired and we would like to renew it.\nPlan: ${sub.plan||'Not assigned'}\nExpiry date: ${sub.ends_on||'Not available'}\nPlease share the next steps for renewal.`,
      });
      setRenewalSent(true);
    }catch(e){setRenewalError(e instanceof Error?e.message:'Could not send the renewal request. Please contact support.');}
    finally{setRenewalSending(false);}
  }
  return <section className={'subscription-summary'+(compact?' compact':'')+(active?' active':'')+(urgent?' urgent':warning?' warning':'')} aria-label="Company subscription">
    <div className="subscription-heading"><CalendarDays size={compact?15:20}/><div><strong>{compact?'Subscription':'Company subscription'}</strong><small>{sub.plan||'No plan assigned'} · {status}</small></div></div>
    <div className="subscription-countdown"><Clock size={15}/><strong>{label}</strong></div>
    {!compact&&<dl className="subscription-details"><div><dt>Start date</dt><dd>{sub.starts_on?sub.starts_on+(sub.starts_time?' '+sub.starts_time.slice(0,5):''):'Not set'}</dd></div><div><dt>Valid through</dt><dd>{sub.ends_on?sub.ends_on+(sub.ends_time?' '+sub.ends_time.slice(0,5):' (end of day)'):'Not set'}{sub.ends_on&&(sub.time_zone||sub.subscription_timezone)?' ('+(sub.time_zone||sub.subscription_timezone)?.replace(/^Asia\/Calcutta$/, 'Asia/Kolkata')+')':''}</dd></div><div><dt>Seats used</dt><dd>{sub.seats_used??'—'} / {sub.seat_limit??'Unlimited'}</dd></div><div><dt>Enabled modules</dt><dd>{sub.modules?.length??'—'}</dd></div></dl>}
    {warning&&<p className="subscription-warning"><AlertCircle size={14}/><span>{remaining===0?'Checking subscription status.':urgent?'Subscription expires within 24 hours. Contact your administrator.':'Subscription expires within 7 days. Arrange renewal with your administrator.'}</span></p>}
    {expired&&!hideRenewal&&<div className="subscription-renewal-action">
      <button type="button" className="primary-button subscription-renew-button" onClick={()=>setRenewalDialogOpen(true)} disabled={renewalSending||renewalSent}>
        <RefreshCw size={14}/>{renewalSending?'Sending…':renewalSent?'Request sent':'Request renewal'}
      </button>
      {renewalSent&&<p className="subscription-renew-feedback" role="status">Renewal request sent to support.</p>}
      {renewalError&&<p className="subscription-renew-error" role="alert">{renewalError}</p>}
    </div>}
    {compact&&onDetails&&<button type="button" className="subscription-link" onClick={onDetails}>View subscription details</button>}
    {expired&&!hideRenewal&&renewalDialogOpen&&<div className="subscription-renewal-overlay">
      <section className="subscription-renewal-dialog" role="alertdialog" aria-modal="true" aria-labelledby="subscription-renewal-title">
        <button type="button" className="subscription-renewal-close" aria-label="Close renewal request" onClick={()=>setRenewalDialogOpen(false)}>×</button>
        <div className="subscription-renewal-icon"><RefreshCw size={19}/></div>
        <h2 id="subscription-renewal-title">Request subscription renewal</h2>
        <p>Your plan has expired. Send a request to support for the next steps to renew this workspace.</p>
        <div className="subscription-renewal-plan"><strong>{sub.plan||'Workspace plan'}</strong><span>Expired{sub.ends_on?` on ${sub.ends_on}`:''}</span></div>
        {renewalSent&&<p className="subscription-renew-feedback" role="status">Renewal request sent to support.</p>}
        {renewalError&&<p className="subscription-renew-error" role="alert">{renewalError}</p>}
        <div className="subscription-renewal-actions">
          <button type="button" className="outline-button" disabled={renewalSending} onClick={()=>setRenewalDialogOpen(false)}>Cancel</button>
          <button type="button" className="primary-button" disabled={renewalSending||renewalSent} onClick={()=>void requestRenewal()}>
            <RefreshCw size={14}/>{renewalSending?'Sending…':renewalSent?'Request sent':'Send request'}
          </button>
        </div>
      </section>
    </div>}
  </section>;
}
