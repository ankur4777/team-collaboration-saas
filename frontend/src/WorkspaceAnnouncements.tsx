import {useEffect,useState} from 'react';
import {Bell} from 'lucide-react';
import {api,type WorkspaceAnnouncement} from './api';
import './WorkspaceAnnouncements.css';

export default function WorkspaceAnnouncements({companyId}:{companyId:string}){
  const [data,setData]=useState<{items:WorkspaceAnnouncement[];total:number}|null>(null),[error,setError]=useState(false),[version,setVersion]=useState(0);
  useEffect(()=>{
    let active=true;
    setData(null);setError(false);
    const refresh=()=>{if(document.hidden)return;api.workspaceAnnouncements(companyId).then(r=>{if(active){setData(r);setError(false);}}).catch(()=>{if(active){setData(null);setError(true);}});};
    refresh();
    const timer=window.setInterval(refresh,60000);
    return()=>{active=false;window.clearInterval(timer);};
  },[companyId,version]);
  if(!data&&!error)return null;
  return <details className="workspace-announcements"><summary><Bell size={16}/> <span>Announcements</span>{data&&data.total>0&&<strong>{data.total}</strong>}</summary><div className="workspace-announcement-body">
  {error&&<p>Announcements could not be loaded.</p>}
  {data&&data.items.length===0&&<p>No current announcements.</p>}
  {data?.items.map(r=><article key={r.id} className={r.severity==='important'?'important':''}><strong>{r.title}</strong><small>{r.severity==='important'?'Important · ':''}{new Date(r.created_at).toLocaleDateString()}</small><p>{r.body}</p></article>)}
  {data&&data.total>data.items.length&&<small>Showing the latest {data.items.length} active announcements.</small>}
  <button type="button" className="outline-button" onClick={()=>setVersion(v=>v+1)}>Refresh</button></div></details>;
}
