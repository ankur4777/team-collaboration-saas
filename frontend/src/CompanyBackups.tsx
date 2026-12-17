import {useEffect,useState} from 'react';
import {DatabaseBackup,Download,ShieldCheck,Trash2} from 'lucide-react';
import {api,type CompanyBackupDirectory,type BackupJob} from './api';

const size=(bytes:number)=>(bytes/1048576).toFixed(2)+' MB';
export default function CompanyBackups({ready,revision,onQueued}:{ready:boolean;revision:string;onQueued:(job:BackupJob)=>void}){
  const [data,setData]=useState<CompanyBackupDirectory|null>(null);
  const [company,setCompany]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState('');
  useEffect(()=>{
    let alive=true;
    api.companyBackups().then(value=>{if(alive)setData(value);}).catch(e=>{if(alive)setError(e instanceof Error?e.message:'Could not load company backups');});
    return()=>{alive=false;};
  },[revision]);
  async function request(kind:'company_create'|'company_verify'|'company_delete',id:string){
    if(!ready||busy||!id)return;
    if(kind==='company_create'&&!window.confirm('Create an archive of this company only? Workspace activity may briefly pause.'))return;
    if(kind==='company_delete'&&!window.confirm('Permanently delete this company backup from server storage?'))return;
    setBusy(true);setError('');
    try{const job=await api.requestCompanyBackup(kind,id);onQueued(job);}
    catch(e){setError(e instanceof Error?e.message:'Could not request company backup');}
    finally{setBusy(false);}
  }
  return <section className="bk-directory">
    <div className="bk-section-heading"><div><h2>Company backups</h2><p>Save a separate data archive for an individual company. Full platform backups remain separate.</p></div><span>{data?.items.length??0} records</span></div>
    <div className="bk-company-form"><label>Company<select aria-label="Select company" value={company} onChange={e=>setCompany(e.target.value)} disabled={busy}><option value="">Select a company</option>{data?.companies.map(row=><option value={row.id} key={row.id}>{row.name}</option>)}</select></label><button type="button" className="primary-button" disabled={!ready||busy||!company} onClick={()=>void request('company_create',company)}><DatabaseBackup size={16}/>Create company backup</button></div>
    {error&&<p className="pa-error" role="alert">{error}</p>}
    <p className="bk-info">Archives include company records and private company files. Global credentials, sessions and external email tokens are excluded. Company-only restore and automatic scheduling are not available yet.</p>
    <div className="bk-table-scroll"><table className="bk-table"><thead><tr><th>Company</th><th>Backup</th><th>Size</th><th>Verification</th><th>Actions</th></tr></thead><tbody>{data?.items.map(row=><tr key={row.id}><td>{row.company_name}</td><td className="bk-identity"><code title={row.id}>{row.id}</code><small>{new Date(row.created_at).toLocaleString()}</small></td><td>{size(row.size_bytes)}</td><td>{row.verified_at?'Verified '+new Date(row.verified_at).toLocaleString():'Not verified'}</td><td><div className="bk-row-actions"><a className="outline-button" href={`/api/platform/company-backups/${row.id}/download/`} download><Download size={14}/>Download</a><button className="outline-button" type="button" disabled={!ready||busy} onClick={()=>void request('company_verify',row.id)}><ShieldCheck size={14}/>Verify</button><button className="outline-button bk-restore-button" type="button" disabled={!ready||busy} onClick={()=>void request('company_delete',row.id)}><Trash2 size={14}/>Delete</button></div></td></tr>)}</tbody></table></div>
    {data?.items.length===0&&<p className="bk-empty">No company backups yet.</p>}
  </section>;
}
