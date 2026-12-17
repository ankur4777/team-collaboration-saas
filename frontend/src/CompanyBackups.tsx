import {useEffect,useState} from 'react';
import {DatabaseBackup,Download,ShieldCheck,Trash2,Play,RotateCcw,CalendarClock} from 'lucide-react';
import {api,type CompanyBackupDirectory,type BackupJob,type CompanySchedule,type CompanyBackupRecord} from './api';

const size=(bytes:number)=>(bytes/1048576).toFixed(2)+' MB';
const browserTimezone=()=>Intl.DateTimeFormat().resolvedOptions().timeZone;
const defaults:CompanySchedule={enabled:false,frequency:'daily',time:'02:00',timezone:'Asia/Kolkata',weekday:0};
const recent=(row:CompanyBackupRecord)=>Boolean(row.verified_at&&row.recovery_test?.status==='passed'&&(row.recovery_test.eligible||0)>0&&Date.now()-Date.parse(row.recovery_test.tested_at)<=7*86400000);
export default function CompanyBackups({ready,revision,onQueued}:{ready:boolean;revision:string;onQueued:(job:BackupJob)=>void}){
  const [data,setData]=useState<CompanyBackupDirectory|null>(null);
  const [company,setCompany]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
  const [selected,setSelected]=useState<string[]>([]),[restore,setRestore]=useState<CompanyBackupRecord|null>(null);
  const [password,setPassword]=useState(''),[confirmation,setConfirmation]=useState('');
  const [schedule,setSchedule]=useState<CompanySchedule>(defaults);
  useEffect(()=>{
    let alive=true;
    api.companyBackups().then(value=>{if(alive){setData(value);setError('');setSelected(old=>old.filter(id=>value.items.some(row=>row.id===id)));}}).catch(e=>{if(alive)setError(e instanceof Error?e.message:'Could not load company backups');});
    return()=>{alive=false;};
  },[revision]);
  const individual=ready&&!busy&&!selected.length;
  const all=Boolean(data?.items.length&&data.items.every(row=>selected.includes(row.id)));
  function choose(id:string){setCompany(id);setSchedule(data?.schedules?.[id]?.policy||defaults);setNotice('');}
  async function request(kind:'company_create'|'company_verify'|'company_delete'|'company_drill'|'company_restore',id:string){
    if(!individual||!id)return;
    if(kind==='company_create'&&!window.confirm('Create an archive of this company only? Workspace activity may briefly pause.'))return;
    if(kind==='company_delete'&&!window.confirm('Permanently delete this company backup from server storage?'))return;
    if(kind==='company_drill'&&!window.confirm('Test recovery in a database transaction that is rolled back. The workspace API briefly pauses.'))return;
    setBusy(true);setError('');
    try{const job=await api.requestCompanyBackup(kind,id,kind==='company_restore'?password:undefined,kind==='company_restore'?confirmation:undefined);onQueued(job);setRestore(null);setPassword('');setConfirmation('');}
    catch(e){setError(e instanceof Error?e.message:'Could not request company backup');}
    finally{setBusy(false);}
  }
  async function bulk(){
    if(!ready||busy||!selected.length||!window.confirm('Permanently delete '+selected.length+' selected company backups?'))return;
    setBusy(true);setError('');
    try{onQueued(await api.requestCompanyBulkDelete(selected));setSelected([]);}
    catch(e){setError(e instanceof Error?e.message:'Could not delete backups');}
    finally{setBusy(false);}
  }
  async function save(){
    if(!individual||!company)return;
    setBusy(true);setError('');
    try{const schedules=await api.saveCompanySchedule(company,{...schedule,timezone:browserTimezone()});setData(current=>current?{...current,schedules}:current);setNotice('Company schedule saved.');}
    catch(e){setError(e instanceof Error?e.message:'Could not save schedule');}
    finally{setBusy(false);}
  }
  return <section className="bk-directory">
    <div className="bk-section-heading"><div><h2>Individual Organization Backup History</h2><p>Create a separate backup for one selected organization. Other organizations are not included.</p></div><span>{data?.items.length??0} records</span></div>
    <div className="bk-company-form"><label>Organization<select aria-label="Select organization" value={company} onChange={e=>choose(e.target.value)} disabled={busy||!!selected.length}><option value="">Select an organization</option>{data?.companies.map(row=><option value={row.id} key={row.id}>{row.name}</option>)}</select></label><button type="button" className="primary-button" disabled={!individual||!company} onClick={()=>void request('company_create',company)}><DatabaseBackup size={16}/>Create organization backup</button></div>
    {error&&<p className="pa-error" role="alert">{error}</p>}{notice&&<p className="bk-notice" role="status">{notice}</p>}
    <p className="bk-info">Company recovery currently restores eligible tasks and text messages in unchanged existing chats. Newer records are retained. Accounts, memberships, access permissions, files, meetings and billing are not restored. A recent successful test and Super Admin password are required.</p>
    {company&&<div className="bk-company-form bk-company-schedule"><label><span><CalendarClock size={15}/> Automatic organization backup</span><span><input type="checkbox" checked={schedule.enabled} disabled={!individual} onChange={e=>setSchedule({...schedule,enabled:e.target.checked})}/> Enable schedule</span></label><label>Frequency<select disabled={!individual} value={schedule.frequency} onChange={e=>setSchedule({...schedule,frequency:e.target.value as CompanySchedule['frequency']})}><option value="daily">Daily</option><option value="weekly">Weekly</option><option value="monthly">Monthly</option></select></label>{schedule.frequency==='weekly'&&<label>Day<select disabled={!individual} value={schedule.weekday} onChange={e=>setSchedule({...schedule,weekday:Number(e.target.value)})}>{['Monday','Tuesday','Wednesday','Thursday','Friday','Saturday','Sunday'].map((day,i)=><option value={i} key={day}>{day}</option>)}</select></label>}{schedule.frequency==='monthly'&&<label>Day of month<select aria-label="Day of month" disabled={!individual} value={schedule.monthday??1} onChange={e=>setSchedule({...schedule,monthday:Number(e.target.value)})}>{Array.from({length:31},(_,i)=>i+1).map(day=><option value={day} key={day}>{day}</option>)}</select><small>Shorter months use the last day.</small></label>}<label>Time<input type="time" value={schedule.time} disabled={!individual} onChange={e=>setSchedule({...schedule,time:e.target.value})}/></label><button className="outline-button" disabled={!individual} type="button" onClick={()=>void save()}>Save schedule</button><small>Next: {data?.schedules?.[company]?.next_run?new Date(data.schedules[company].next_run).toLocaleString():'Not scheduled'}. Schedule uses your browser’s local time zone when saved. Company archives are retained until manually deleted.{data?.schedules?.[company]?.policy.timezone&&data.schedules[company].policy.timezone!==browserTimezone()&&<> Existing schedule uses {data.schedules[company].policy.timezone}; saving changes it to your current browser time zone.</>}</small></div>}
    <div className="bk-company-form"><label><span><input type="checkbox" checked={all} disabled={busy||!data?.items.length||data.items.length>100} onChange={e=>setSelected(e.target.checked?(data?.items.map(row=>row.id)||[]):[])}/> Select all</span></label><span>{selected.length} selected</span><button type="button" className="outline-button" disabled={!ready||busy||!selected.length} onClick={()=>void bulk()}><Trash2 size={14}/>Delete Selected ({selected.length})</button></div>
    <div className="bk-table-scroll"><table className="bk-table"><thead><tr><th>Organization</th><th>Backup</th><th>Size</th><th>Verification</th><th>Recovery test</th><th>Actions</th></tr></thead><tbody>{data?.items.map(row=><tr key={row.id}><td><input aria-label={'Select backup '+row.id} type="checkbox" checked={selected.includes(row.id)} disabled={busy||(!selected.includes(row.id)&&selected.length>=100)} onChange={e=>setSelected(old=>e.target.checked?[...old,row.id]:old.filter(id=>id!==row.id))}/> {row.company_name}</td><td className="bk-identity"><code title={row.id}>{row.id}</code><small>{new Date(row.created_at).toLocaleString()} · {row.backup_type||'Archive'}</small></td><td>{size(row.size_bytes)}</td><td>{row.verified_at?'Verified '+new Date(row.verified_at).toLocaleString():'Not verified'}</td><td>{row.recovery_test?<><strong>{row.recovery_test.status}</strong><small> {row.recovery_test.eligible??0} eligible · {row.recovery_test.skipped??0} skipped</small></>:'Not tested'}</td><td><div className="bk-row-actions">{selected.length?<button type="button" className="outline-button" disabled><Download size={14}/>Download</button>:<a className="outline-button" href={`/api/platform/company-backups/${row.id}/download/`} download><Download size={14}/>Download</a>}<button className="outline-button" type="button" disabled={!individual} onClick={()=>void request('company_verify',row.id)}><ShieldCheck size={14}/>Verify</button><button className="outline-button" type="button" disabled={!individual} onClick={()=>void request('company_drill',row.id)}><Play size={14}/>Test recovery</button><button className="outline-button bk-restore-button" type="button" disabled={!individual||!recent(row)} onClick={()=>{setRestore(row);setPassword('');setConfirmation('');}}><RotateCcw size={14}/>Recover</button><button className="outline-button bk-restore-button" type="button" disabled={!individual} onClick={()=>void request('company_delete',row.id)}><Trash2 size={14}/>Delete</button></div></td></tr>)}</tbody></table></div>
    {data?.items.length===0&&<p className="bk-empty">No individual organization backups yet.</p>}
    {restore&&<form className="bk-company-form" onSubmit={e=>{e.preventDefault();void request('company_restore',restore.id);}}><strong>Recover {restore.company_name}</strong><p>Creates a safety backup first. Existing eligible records may be overwritten; newer records are not deleted. Other companies and shared accounts are not changed. API activity briefly pauses.</p><label>Super Admin password<input required autoComplete="current-password" type="password" value={password} onChange={e=>setPassword(e.target.value)}/></label><label>Type RESTORE {restore.id}<input required value={confirmation} onChange={e=>setConfirmation(e.target.value)}/></label><button className="primary-button" disabled={!individual||!password||confirmation!=='RESTORE '+restore.id}>Recover records</button><button type="button" className="outline-button" disabled={busy} onClick={()=>{setRestore(null);setPassword('');setConfirmation('');}}>Cancel</button></form>}
  </section>;
}
