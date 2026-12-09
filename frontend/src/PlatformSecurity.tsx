import {useEffect,useRef,useState,type FormEvent} from 'react';
import {api,type AccountDeviceSession,type PlatformSecurityPage} from './api';
import {Laptop,ShieldCheck,RefreshCw,LogOut,KeyRound,Activity} from 'lucide-react';
import './PlatformSecurity.css';

const errorText=(e:unknown)=>e instanceof Error?e.message:'Request failed';
export default function PlatformSecurity(){
  const [history,setHistory]=useState<PlatformSecurityPage|null>(null),[sessions,setSessions]=useState<AccountDeviceSession[]|null>(null);
  const [days,setDays]=useState(30),[outcome,setOutcome]=useState(''),[page,setPage]=useState(1),[version,setVersion]=useState(0);
  const [historyError,setHistoryError]=useState(''),[sessionError,setSessionError]=useState(''),[notice,setNotice]=useState(''),[busy,setBusy]=useState(false);
  const [current,setCurrent]=useState(''),[password,setPassword]=useState(''),[repeat,setRepeat]=useState('');
  const lock=useRef(false);
  useEffect(()=>{let active=true;setHistory(null);setHistoryError('');api.platformSecurity(days,outcome,page).then(r=>{if(active)setHistory(r);}).catch(e=>{if(active)setHistoryError(errorText(e));});return()=>{active=false;};},[days,outcome,page,version]);
  useEffect(()=>{let active=true;setSessions(null);setSessionError('');api.activeSessions().then(r=>{if(active)setSessions(r);}).catch(e=>{if(active)setSessionError(errorText(e));});return()=>{active=false;};},[version]);
  async function run(fn:()=>Promise<void>){if(lock.current)return;lock.current=true;setBusy(true);setSessionError('');setNotice('');try{await fn();setVersion(v=>v+1);}catch(e){setSessionError(errorText(e));}finally{lock.current=false;setBusy(false);}}
  function revoke(row:AccountDeviceSession){if(row.current||!window.confirm('Sign out this device?'))return;void run(async()=>{await api.signOutDevice(row.id);setNotice('Device signed out.');});}
  function revokeOthers(){if(!window.confirm('Sign out all other devices? This browser stays signed in.'))return;void run(async()=>{const r=await api.signOutOtherDevices();setNotice(r.detail);});}
  function change(e:FormEvent){e.preventDefault();if(password!==repeat){setSessionError('New passwords do not match.');return;}void run(async()=>{const r=await api.changePassword(current,password);setCurrent('');setPassword('');setRepeat('');setNotice(r.detail);});}
  const metrics=[
    {label:'Successful logins',value:history?.counts.success,tone:'security-success'},
    {label:'Failed logins',value:history?.counts.failed,tone:'security-failed'},
    {label:'Failed in last 24 hours',value:history?.failed_24h,tone:'security-warning'},
    {label:'Tracked active sessions',value:sessions?.length,tone:'security-neutral'},
  ];
  return <div className="pa-revenue pa-security-page">
    <div className="pa-security-breadcrumb">Administration <span>›</span> Security management</div>
    <div className="pa-heading">
      <div>
        <div className="pa-eyebrow">SYSTEM ADMINISTRATION</div>
        <h1>Security management</h1>
        <p>Monitor login activity, review signed-in devices and protect your Super Admin account.</p>
      </div>
      <button type="button" className="outline-button" disabled={busy} onClick={()=>setVersion(v=>v+1)}>
        <RefreshCw size={15}/> Refresh
      </button>
    </div>

    <div className="pa-metric-grid" aria-label="Login activity summary">
      {metrics.map(({label,value,tone})=><div className={`pa-stat ${tone}`} key={label}>
        <span>{label}</span><strong>{value??'—'}</strong>
      </div>)}
    </div>

    {history&&history.failed_24h>=5&&<p className="pa-info pa-security-warning" role="status">
      <ShieldCheck size={17}/><span>Multiple failed login attempts were recorded in the last 24 hours. If this activity is unexpected, change your password and review signed-in devices.</span>
    </p>}

    <section className="pa-security-section pa-security-history">
      <div className="pa-security-section-heading">
        <span className="pa-security-heading-icon"><Activity size={18}/></span>
        <div><h2>Login history</h2><p>Review authentication events for your Super Admin account.</p></div>
      </div>
      <p className="pa-renewal-description">The summary uses the selected period. Attempts blocked by the login throttle are not included. IP addresses may reflect your proxy rather than your device.</p>
      <div className="pa-fields pa-security-filters">
        <label>Period
          <select value={days} onChange={e=>{setDays(Number(e.target.value));setPage(1);}}>
            {[7,30,90].map(n=><option key={n} value={n}>Last {n} days</option>)}
          </select>
        </label>
        <label>Outcome
          <select value={outcome} onChange={e=>{setOutcome(e.target.value);setPage(1);}}>
            <option value="">All outcomes</option><option value="success">Successful</option><option value="failed">Failed</option>
          </select>
        </label>
      </div>
      {historyError&&<p className="pa-error" role="alert">{historyError}</p>}
      {!history&&!historyError&&<p className="pa-loading" role="status">Loading login history…</p>}
      <div className="pa-table-card pa-table-scroll">
        <table>
          <thead><tr><th>Time</th><th>Outcome</th><th>IP address</th><th>Browser information</th></tr></thead>
          <tbody>{history?.items.map(r=><tr key={r.id}>
            <td>{new Date(r.created_at).toLocaleString()}</td>
            <td><span className={`pa-security-outcome ${r.outcome==='success'?'is-success':'is-failed'}`}>{r.outcome==='success'?'Successful':'Failed'}</span></td>
            <td>{r.ip_address||'Unavailable'}</td>
            <td className="pa-security-agent">{r.user_agent||'Unavailable'}</td>
          </tr>)}</tbody>
        </table>
        {history?.items.length===0&&<p className="pa-loading">No matching login events for this period.</p>}
      </div>
      {history&&history.total>history.page_size&&<div className="pa-pagination">
        <span>Page {page} · {history.total} events</span>
        <button type="button" className="outline-button" disabled={page<=1} onClick={()=>setPage(p=>p-1)}>Previous</button>
        <button type="button" className="outline-button" disabled={page*history.page_size>=history.total} onClick={()=>setPage(p=>p+1)}>Next</button>
      </div>}
    </section>

    {sessionError&&<p className="pa-error" role="alert">{sessionError}</p>}
    {notice&&<p className="pa-info" role="status">{notice}</p>}

    <section className="pa-security-section">
      <div className="pa-security-section-heading pa-security-session-heading">
        <span className="pa-security-heading-icon"><Laptop size={18}/></span>
        <div><h2>Active sessions &amp; devices</h2><p>Review browsers currently signed in to your Super Admin account.</p></div>
        <button type="button" className="outline-button" disabled={busy} onClick={revokeOthers}><LogOut size={15}/> Sign out other devices</button>
      </div>
      {!sessions&&!sessionError&&<p className="pa-loading" role="status">Loading active sessions…</p>}
      {sessions?.length===0&&<p className="pa-security-empty">No tracked active sessions were found.</p>}
      {sessions?.map(r=><article className="pa-security-session" key={r.id}>
        <div className="pa-security-session-device">
          <span className="pa-security-session-icon"><Laptop size={18}/></span>
          <span>
            <strong>{r.current?'This browser':'Signed-in device'}</strong>
            {r.current&&<small className="pa-security-current">Current session</small>}
            <small>{r.user_agent||'Unknown browser'}</small>
          </span>
        </div>
        <div className="pa-security-session-data"><small>IP address</small><strong>{r.ip_address||'Unavailable'}</strong></div>
        <div className="pa-security-session-data"><small>Last activity</small><strong>{new Date(r.last_seen_at).toLocaleString()}</strong></div>
        {!r.current&&<button type="button" className="outline-button" disabled={busy} onClick={()=>revoke(r)}>Sign out</button>}
      </article>)}
    </section>

    <section className="pa-security-section">
      <div className="pa-security-section-heading">
        <span className="pa-security-heading-icon"><KeyRound size={18}/></span>
        <div><h2>Change password</h2><p>Changing your password signs out other sessions while keeping this browser signed in.</p></div>
      </div>
      <form onSubmit={change} className="pa-security-password-form">
        <label>Current password<input type="password" required autoComplete="current-password" value={current} disabled={busy} onChange={e=>setCurrent(e.target.value)}/></label>
        <label>New password<input type="password" required minLength={10} autoComplete="new-password" value={password} disabled={busy} onChange={e=>setPassword(e.target.value)}/></label>
        <label>Confirm new password<input type="password" required minLength={10} autoComplete="new-password" value={repeat} disabled={busy} onChange={e=>setRepeat(e.target.value)}/></label>
        <button className="primary-button" disabled={busy} type="submit"><ShieldCheck size={15}/> Update password</button>
      </form>
    </section>

    <section className="pa-security-section">
      <div className="pa-security-section-heading">
        <span className="pa-security-heading-icon"><ShieldCheck size={18}/></span>
        <div><h2>Authentication protections</h2><p>Current safeguards applied to Super Admin sign-in.</p></div>
      </div>
      <div className="pa-security-protections"><ShieldCheck size={17}/><p>Login throttling and session invalidation are enabled. Two-factor authentication and distributed rate limiting are not configured through this console.</p></div>
    </section>
  </div>;
}
