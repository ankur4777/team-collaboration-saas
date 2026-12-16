import {useCallback,useEffect,useRef,useState,type FormEvent} from 'react';
import {AlertTriangle,CalendarClock,CheckCircle2,CloudUpload,DatabaseBackup,Download,Play,RefreshCw,RotateCcw,ShieldCheck,X} from 'lucide-react';
import {api,type BackupControl,type BackupDirectory,type BackupOperation,type BackupPolicy,type BackupRecord} from './api';
import './PlatformBackups.css';

const labels:Record<BackupOperation,string>={create:'Create backup',verify:'Verify backup',drill:'Test recovery',restore:'Restore backup',upload:'Copy off-site',fetch:'Retrieve off-site backup'};
const size=(bytes:number)=>bytes>=1073741824?(bytes/1073741824).toFixed(2)+' GB':(bytes/1048576).toFixed(2)+' MB';
const date=(value:string|null|undefined)=>value?new Date(value).toLocaleString():'Not yet';
const testedRecently=(row:BackupRecord)=>row.recovery_test?.status==='passed'&&Date.now()-Date.parse(row.recovery_test.tested_at)<=7*86400000;
const errorText=(e:unknown)=>e instanceof Error?e.message:'The request could not be completed.';
const defaults:BackupPolicy={enabled:false,frequency:'daily',time:'02:00',timezone:'Asia/Kolkata',weekday:6,retention_days:14,keep_count:3};

export default function PlatformBackups(){
  const [data,setData]=useState<BackupDirectory|null>(null),[control,setControl]=useState<BackupControl|null>(null);
  const [page,setPage]=useState(1),[tab,setTab]=useState<'backups'|'automation'|'activity'>('backups');
  const [policy,setPolicy]=useState<BackupPolicy>(defaults),[loading,setLoading]=useState(true),[busy,setBusy]=useState(false);
  const [error,setError]=useState(''),[notice,setNotice]=useState(''),[reconnecting,setReconnecting]=useState(false);
  const [operation,setOperation]=useState<{kind:BackupOperation;backup?:BackupRecord;id?:string}|null>(null);
  const [password,setPassword]=useState(''),[confirmation,setConfirmation]=useState(''),[acknowledged,setAcknowledged]=useState(false),[remoteId,setRemoteId]=useState('');
  const initialized=useRef(false),restoreRequested=useRef(false),inFlight=useRef(false);
  const root=useRef<HTMLDivElement>(null),dialog=useRef<HTMLFormElement>(null),returnFocus=useRef<HTMLElement|null>(null);
  const active=control?.jobs.find(job=>job.status==='queued'||job.status==='running');
  const ready=Boolean(control?.worker.online&&!control.worker.blocked&&!active&&!busy);
  const refresh=useCallback(async()=>{
    if(inFlight.current)return;
    inFlight.current=true;
    try{
      const [directory,state]=await Promise.all([api.platformBackups(page),api.backupControl()]);
      setData(directory);setControl(state);setError('');setReconnecting(false);
      if(!initialized.current){setPolicy(state.policy);initialized.current=true;}
    }catch(e){
      if(restoreRequested.current&&e&&typeof e==='object'&&'status'in e&&[401,403].includes(Number(e.status))){location.reload();return;}
      if(initialized.current)setReconnecting(true);else setError(errorText(e));
    }finally{inFlight.current=false;setLoading(false);}
  },[page]);
  useEffect(()=>{void refresh();const timer=window.setInterval(()=>{if(!document.hidden)void refresh();},5000);return()=>window.clearInterval(timer);},[refresh]);
  useEffect(()=>{
    if(!operation)return;
    const previous=document.activeElement as HTMLElement|null;returnFocus.current=previous;
    dialog.current?.querySelector<HTMLElement>('button,input')?.focus();
    const onKey=(e:KeyboardEvent)=>{
      if(e.key==='Escape'&&!busy){e.preventDefault();setOperation(null);return;}
      if(e.key==='Tab'){
        const nodes=dialog.current?.querySelectorAll<HTMLElement>('button:not(:disabled),input:not(:disabled),[tabindex="0"]');
        if(!nodes?.length)return;
        const first=nodes[0],last=nodes[nodes.length-1];
        if(e.shiftKey&&document.activeElement===first){e.preventDefault();last.focus();}
        else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first.focus();}
      }
    };
    root.current?.setAttribute('inert','');document.addEventListener('keydown',onKey);
    return()=>{root.current?.removeAttribute('inert');document.removeEventListener('keydown',onKey);returnFocus.current?.focus();};
  },[operation,busy]);
  function open(kind:BackupOperation,backup?:BackupRecord,id?:string){setError('');setNotice('');setPassword('');setConfirmation('');setAcknowledged(false);setOperation({kind,backup,id});}
  async function submit(event:FormEvent){
    event.preventDefault();if(!operation||busy)return;
    setBusy(true);setError('');
    try{
      const queued=await api.requestBackup(operation.kind,operation.backup?.id||operation.id,password,confirmation);
      setControl(current=>current?{...current,jobs:[queued,...current.jobs].slice(0,20)}:current);
      restoreRequested.current=operation.kind==='restore';
      setNotice(`${labels[operation.kind]} requested. Progress appears in Activity.${operation.kind==='create'||operation.kind==='restore'?' The workspace may briefly reconnect.':''}`);
      setOperation(null);setTab('activity');void refresh();
    }catch(e){setError(errorText(e));}finally{setPassword('');setBusy(false);}
  }
  async function save(event:FormEvent){
    event.preventDefault();setBusy(true);setError('');setNotice('');
    try{const saved=await api.saveBackupPolicy(policy);setPolicy(saved);setNotice('Backup schedule and retention saved.');void refresh();}
    catch(e){setError(errorText(e));}finally{setBusy(false);}
  }
  const restore=operation?.kind==='restore',outage=restore||operation?.kind==='create';
  const selectedId=operation?.backup?.id||operation?.id||'';
  const complete=data?.items.filter(row=>row.status==='complete')||[];
  return <><div className="pa-backups" ref={root}>
    <div className="pa-heading"><div><div className="pa-eyebrow">SYSTEM ADMINISTRATION</div><h1>Backup &amp; recovery</h1><p>Protect workspace data and recover with confidence.</p></div><div className="bk-heading-actions"><button type="button" className="outline-button" disabled={busy} onClick={()=>void refresh()}><RefreshCw size={15}/>Refresh</button><button type="button" className="primary-button" disabled={!ready} onClick={()=>open('create')}><DatabaseBackup size={16}/>Create backup</button></div></div>
    {error&&!operation&&<p className="pa-error" role="alert">{error}</p>}{notice&&<p className="bk-notice" role="status"><CheckCircle2 size={17}/>{notice}</p>}
    {reconnecting&&<p className="bk-info" role="status">Server is temporarily unavailable. Retrying automatically; queued operations remain saved.</p>}
    {control&&!control.worker.online&&<p className="bk-info"><AlertTriangle size={17}/>Backup agent is offline. A server administrator must enable backup processing before actions can run. Schedule settings can still be saved.</p>}
    {control?.worker.blocked&&<p className="pa-error" role="alert">An operation was interrupted. A server administrator must inspect it before another operation can start.</p>}
    <div className="bk-summary"><section><span className="bk-summary-icon"><DatabaseBackup size={20}/></span><div><small>Recorded backups</small><strong>{data?.total??'—'}</strong><p>Database and uploaded files</p></div></section><section><span className="bk-summary-icon"><CalendarClock size={20}/></span><div><small>Next automatic backup</small><strong className="bk-summary-date">{control?.policy.enabled?date(control.next_run):'Not scheduled'}</strong><p>{control?.policy.enabled?control.policy.timezone:'Set a daily or weekly schedule'}</p></div></section><section><span className="bk-summary-icon"><CloudUpload size={20}/></span><div><small>Encrypted off-site storage</small><strong className="bk-summary-date">{control?.offsite.ready?'Configured':control?.offsite.configured?'Encryption key required':'Not configured'}</strong><p>{control?.offsite.ready?control.offsite.destination:'Optional · configure on the server'}</p></div></section></div>
    <nav className="bk-tabs" aria-label="Backup sections">{(['backups','automation','activity'] as const).map(value=><button type="button" key={value} className={tab===value?'selected':''} aria-pressed={tab===value} onClick={()=>setTab(value)}>{value==='backups'?'Backups':value==='automation'?'Schedule & retention':'Activity'}{value==='activity'&&active&&<span className="bk-running-dot"/>}</button>)}</nav>
    {loading&&<p role="status" className="bk-empty">Loading backups…</p>}
    {tab==='backups'&&<><section className="bk-directory"><div className="bk-section-heading"><div><h2>Backup history</h2><p>Test a backup before restoring it. A restore creates a fresh safety copy first.</p></div><span>{data?.total??0} records</span></div><div className="bk-table-scroll"><table className="bk-table"><thead><tr><th>Backup</th><th>Status</th><th>Size</th><th>Verification</th><th>Recovery test</th><th>Off-site</th><th>Actions</th></tr></thead><tbody>{data?.items.map(row=><tr key={row.id}><td className="bk-identity"><code title={row.id}>{row.id}</code><small>{date(row.created_at)} · {row.engine.toUpperCase()}</small></td><td><span className="bk-cell-label">Status</span><span className={'bk-status '+row.status}>{row.status==='complete'?'Complete':'Failed'}</span></td><td><span className="bk-cell-label">Size</span>{size(row.size_bytes)}</td><td><span className="bk-cell-label">Verification</span><small>{row.verified_at?'Verified '+date(row.verified_at):'Not verified'}</small></td><td><span className="bk-cell-label">Recovery test</span><small>{row.recovery_test?.status==='passed'?'Passed '+date(row.recovery_test.tested_at):row.recovery_test?.status==='failed'?'Failed '+date(row.recovery_test.tested_at):row.recovery_test?.status==='running'?'Testing…':'Not tested'}</small></td><td><span className="bk-cell-label">Off-site</span><small>{row.offsite?.status==='verified'?'Encrypted copy verified':'No verified copy'}</small></td><td className="bk-actions-cell"><div className="bk-row-actions">{row.status==='complete'&&<><a href={`/api/platform/backups/${row.id}/download/`} className="outline-button" download aria-label={`Download backup ${row.id}`}><Download size={14}/>Download</a><button type="button" className="outline-button" disabled={!ready} onClick={()=>open('verify',row)}><ShieldCheck size={14}/>Verify</button><button type="button" className="outline-button" disabled={!ready} onClick={()=>open('drill',row)}><Play size={14}/>Test recovery</button>{control?.offsite.ready&&<button type="button" className="outline-button" disabled={!ready} onClick={()=>open('upload',row)}><CloudUpload size={14}/>Copy off-site</button>}<button type="button" className="outline-button bk-restore-button" disabled={!ready||!testedRecently(row)||!row.format_version||row.format_version<2} title={testedRecently(row)?'Restore after confirming your password and backup ID':'Run a recovery test first'} onClick={()=>open('restore',row)}><RotateCcw size={14}/>Restore</button></>}</div></td></tr>)}</tbody></table></div>{data?.items.length===0&&<div className="bk-empty"><DatabaseBackup size={30}/><h3>No backups yet</h3><p>Create your first snapshot or enable automatic backups.</p></div>}{data&&data.total>data.page_size&&<div className="pa-pagination"><span>Page {page}</span><button type="button" className="outline-button" disabled={page===1} onClick={()=>setPage(value=>value-1)}>Previous</button><button type="button" className="outline-button" disabled={page*data.page_size>=data.total} onClick={()=>setPage(value=>value+1)}>Next</button></div>}</section>
      {control?.offsite.ready&&<form className="bk-remote-form" onSubmit={event=>{event.preventDefault();open('fetch',undefined,remoteId);}}><div><h2>Retrieve an off-site backup</h2><p>Enter the original backup ID to download and decrypt its remote copy.</p></div><label>Backup ID<input value={remoteId} onChange={event=>setRemoteId(event.target.value)} pattern="[0-9a-f]{32}" maxLength={32} required autoComplete="off"/></label><button type="submit" className="outline-button" disabled={!ready||!/^[0-9a-f]{32}$/.test(remoteId)}>Retrieve backup</button></form>}
      <p className="bk-footnote">{complete.length>0?'Downloads contain sensitive workspace data. Store them securely.':'Backups include all companies, account records, conversations and uploaded files.'}</p></>}
    {tab==='automation'&&<form className="bk-policy" onSubmit={save}><div className="bk-section-heading"><div><h2>Automatic backups</h2><p>The server agent runs the schedule in your selected timezone.</p></div><label className="bk-switch"><input type="checkbox" checked={policy.enabled} onChange={event=>setPolicy({...policy,enabled:event.target.checked})}/>Enable schedule</label></div><div className="bk-policy-grid"><label>Frequency<select aria-label="Frequency" value={policy.frequency} onChange={event=>setPolicy({...policy,frequency:event.target.value as BackupPolicy['frequency']})}><option value="daily">Daily</option><option value="weekly">Weekly</option></select></label>{policy.frequency==='weekly'&&<label>Day<select aria-label="Day" value={policy.weekday} onChange={event=>setPolicy({...policy,weekday:Number(event.target.value)})}>{['Monday','Tuesday','Wednesday','Thursday','Friday','Saturday','Sunday'].map((day,index)=><option key={day} value={index}>{day}</option>)}</select></label>}<label>Local time<input type="time" value={policy.time} onChange={event=>setPolicy({...policy,time:event.target.value})} required/></label><label>Timezone<input value={policy.timezone} onChange={event=>setPolicy({...policy,timezone:event.target.value})} placeholder="Asia/Kolkata" required maxLength={100}/></label><label>Retention (days)<input type="number" min={1} max={365} value={policy.retention_days} onChange={event=>setPolicy({...policy,retention_days:Number(event.target.value)})} required/></label><label>Always keep at least<input type="number" min={2} max={100} value={policy.keep_count} onChange={event=>setPolicy({...policy,keep_count:Number(event.target.value)})} required/><small>Recent completed backups, even after the retention period.</small></label></div><p className="bk-info">Automatic backups briefly pause workspace activity. Choose a quiet time. Retention runs only after a new backup succeeds; off-site copies are encrypted before upload.</p><button className="primary-button" disabled={busy||!control} type="submit">{busy?'Saving…':'Save schedule'}</button></form>}
    {tab==='activity'&&<section className="bk-activity"><div className="bk-section-heading"><div><h2>Recent operations</h2><p>Progress updates automatically. Restore signs out all existing sessions.</p></div><span className={'bk-agent-state '+(control?.worker.online?'online':'')}>{control?.worker.online?'Agent online':'Agent offline'}</span></div>{control?.jobs.map(job=><article key={job.id}><span className={'bk-job-icon '+job.status}>{job.status==='complete'?<CheckCircle2 size={18}/>:job.status==='failed'?<AlertTriangle size={18}/>:<DatabaseBackup size={18}/>}</span><div><strong>{labels[job.kind]}</strong><small>{date(job.created_at)}{job.actor==='schedule'?' · Automatic':''}</small>{job.backup_id&&<code>{job.backup_id}</code>}{job.message&&<p>{job.message}</p>}{Boolean(job.result?.safety_backup_id)&&<p>Safety backup: <code>{String(job.result?.safety_backup_id)}</code></p>}</div><span className={'bk-status '+job.status}>{job.status}</span></article>)}{control?.jobs.length===0&&<p className="bk-empty">No operations yet.</p>}</section>}
  </div>{operation&&<div className="bk-dialog-shade" onClick={event=>{if(event.target===event.currentTarget&&!busy)setOperation(null);}}><form ref={dialog} className="bk-dialog" role="dialog" aria-modal="true" aria-labelledby="bk-dialog-title" onSubmit={submit}><header><span className="bk-summary-icon">{restore?<RotateCcw size={21}/>:<DatabaseBackup size={21}/>}</span><button type="button" className="icon-button" aria-label="Close backup dialog" disabled={busy} onClick={()=>setOperation(null)}><X size={20}/></button></header><h2 id="bk-dialog-title">{labels[operation.kind]}</h2><p>{restore?'This replaces current workspace data with the selected snapshot. A safety backup will be created first. All users will need to sign in again using credentials from this backup.':operation.kind==='create'?'Create a verified snapshot of the database and uploaded files. Workspace activity will briefly pause.':operation.kind==='drill'?'Restore into an isolated test database and verify the records and uploaded files. The active workspace stays available.':operation.kind==='verify'?'Check both database and file archive checksums.':operation.kind==='upload'?'Encrypt this snapshot and verify its off-site copy.':'Download, decrypt and verify the selected off-site snapshot.'}</p>{selectedId&&<code className="bk-selected-id">{selectedId}</code>}{outage&&<label className="bk-confirm-check"><input type="checkbox" checked={acknowledged} onChange={event=>setAcknowledged(event.target.checked)} required/>I understand workspace activity will temporarily pause.</label>}{restore&&<><label>Current Super Admin password<input type="password" value={password} onChange={event=>setPassword(event.target.value)} required autoComplete="current-password"/></label><label>Type RESTORE followed by the backup ID<input value={confirmation} onChange={event=>setConfirmation(event.target.value)} placeholder={'RESTORE '+selectedId} required autoComplete="off" spellCheck={false}/></label></>}{error&&<p className="pa-error" role="alert">{error}</p>}<footer><button type="button" className="outline-button" disabled={busy} onClick={()=>setOperation(null)}>Cancel</button><button type="submit" className="primary-button" disabled={busy||(outage&&!acknowledged)||(restore&&(!password||confirmation!=='RESTORE '+selectedId))}>{busy?'Requesting…':labels[operation.kind]}</button></footer></form></div>}</>;
}
