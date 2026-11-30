import {useEffect,useState} from 'react';
import {api,type BackupDirectory} from './api';

const errorText=(e:unknown)=>e instanceof Error?e.message:'Request failed';
function size(bytes:number){return bytes>=1073741824?(bytes/1073741824).toFixed(2)+' GiB':(bytes/1048576).toFixed(2)+' MiB';}
export default function PlatformBackups(){
  const [data,setData]=useState<BackupDirectory|null>(null),[page,setPage]=useState(1),[version,setVersion]=useState(0),[error,setError]=useState('');
  useEffect(()=>{let active=true;setData(null);setError('');api.platformBackups(page).then(r=>{if(active)setData(r);}).catch(e=>{if(active)setError(errorText(e));});return()=>{active=false;};},[page,version]);
  return <div className="pa-revenue"><div className="pa-heading"><div><div className="pa-eyebrow">SYSTEM ADMINISTRATION</div><h1>Backup &amp; recovery</h1><p>Review private database and uploaded-file backups created by an infrastructure operator.</p></div><button type="button" className="outline-button" onClick={()=>setVersion(v=>v+1)}>Refresh</button></div>
  <p className="pa-info">Backups contain sensitive data from all companies. Archive downloads, destructive restoration and backup deletion are intentionally unavailable through this dashboard.</p>
  <div className="pa-metric-grid"><div className="pa-stat"><span>Recorded backups</span><strong>{data?.total??'—'}</strong></div><div className="pa-stat"><span>Backup scope</span><strong>Database + files</strong></div></div>
  {error&&<p className="pa-error" role="alert">{error}</p>}
  <section className="pa-table-card pa-table-scroll"><table><thead><tr><th>Backup ID</th><th>Created</th><th>Engine</th><th>Status</th><th>Size</th><th>Last checksum verification</th></tr></thead><tbody>{data?.items.map(r=><tr key={r.id}><td><code>{r.id}</code></td><td>{new Date(r.created_at).toLocaleString()}</td><td>{r.engine}</td><td>{r.status==='complete'?'Complete':'Failed'}</td><td>{size(r.size_bytes)}</td><td>{r.verified_at?new Date(r.verified_at).toLocaleString():'Not verified'}</td></tr>)}</tbody></table>{!data&&!error&&<p role="status" className="pa-loading">Loading backup history…</p>}{data?.items.length===0&&<p className="pa-loading">No backup records. Create a backup using the server terminal.</p>}</section>
  {data&&data.total>data.page_size&&<div className="pa-pagination"><span>Page {page}</span><button className="outline-button" disabled={page===1} onClick={()=>setPage(p=>p-1)}>Previous</button><button className="outline-button" disabled={page*data.page_size>=data.total} onClick={()=>setPage(p=>p+1)}>Next</button></div>}
  <section className="pa-report-panel"><h2>Recovery workflow</h2><p>Use the deployment runbook at docs/BACKUP_RECOVERY.md. Stop all writers before creating a snapshot, verify both archive checksums, and test recovery in an isolated environment before any production restore. A checksum does not establish that a backup can be restored successfully.</p><p>Keep encrypted off-site copies and separately protect deployment secrets. The local backup volume alone is not disaster recovery. Automated scheduling and off-site retention are not configured.</p></section></div>;
}
