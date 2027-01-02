import {useEffect,useRef,useState} from 'react';
import {ArrowLeft,Bell,BellRing,X} from 'lucide-react';
import {WorkspaceToast} from './WorkspaceToastStack';
import {showDesktopAlert} from './desktopAlerts';
import {api,type WorkspaceAnnouncement} from './api';
import './WorkspaceAnnouncements.css';

export default function WorkspaceAnnouncements({companyId,openRequest=0,onOpenAll,fullPage=false,onBack,desktopNotifications=false}:{companyId:string;openRequest?:number;onOpenAll?:()=>void;fullPage?:boolean;onBack?:()=>void;desktopNotifications?:boolean}){
  const panelRef=useRef<HTMLDetailsElement>(null);
  useEffect(()=>{
    if(!openRequest)return;
    const panel=panelRef.current;
    if(!panel)return;
    panel.open=true;
    panel.querySelector('summary')?.focus({preventScroll:true});
    panel.scrollIntoView?.({block:'nearest'});
  },[openRequest]);
  const [data,setData]=useState<{items:WorkspaceAnnouncement[];total:number}|null>(null),[error,setError]=useState(false),[version,setVersion]=useState(0);
  const [history,setHistory]=useState(false),[page,setPage]=useState(1);
  const [notice,setNotice]=useState<WorkspaceAnnouncement|null>(null);
  const seenNoticeIds=useRef<Set<string>|null>(null);
  const latestCompanyId=useRef(companyId);latestCompanyId.current=companyId;
  useEffect(()=>{seenNoticeIds.current=null;setNotice(null);},[companyId]);
  useEffect(()=>{if(!notice)return;const timer=window.setTimeout(()=>setNotice(null),5000);return()=>window.clearTimeout(timer);},[notice]);
  const [archive,setArchive]=useState<{items:WorkspaceAnnouncement[];total:number;page:number;page_size:number}|null>(null),[archiveError,setArchiveError]=useState(false);
  useEffect(()=>{
    let active=true;
    setData(null);setError(false);
    const refresh=()=>{if(document.hidden)return;api.workspaceAnnouncements(companyId).then(r=>{
      if(!active)return;
      setData(r);setError(false);
      const known=seenNoticeIds.current;
      if(known===null){seenNoticeIds.current=new Set(r.items.map(item=>item.id));return;}
      const fresh=r.items.filter(item=>!known.has(item.id));
      for(const item of r.items)known.add(item.id);
      if(fresh.length){
        const latest=fresh[0];
        setNotice(latest);
        if(desktopNotifications){
          void api.notificationPreferences().then(preferences=>{
            if(active&&preferences.desktop_notifications)
              void showDesktopAlert('New announcement: '+latest.title,()=>active&&companyId===latestCompanyId.current,'announcement');
          }).catch(()=>{});
        }
      }
    }).catch(()=>{if(active){setData(null);setError(true);}});};
    const resume=()=>{if(!document.hidden&&navigator.onLine)refresh();};
    refresh();
    const timer=window.setInterval(refresh,15000);
    window.addEventListener('focus',resume);window.addEventListener('online',resume);document.addEventListener('visibilitychange',resume);
    return()=>{active=false;window.clearInterval(timer);window.removeEventListener('focus',resume);window.removeEventListener('online',resume);document.removeEventListener('visibilitychange',resume);};
  },[companyId,version,desktopNotifications]);
  useEffect(()=>{
    if(!history&&!fullPage)return;
    let active=true;setArchive(null);setArchiveError(false);
    const refresh=()=>{if(document.hidden)return;api.workspaceAnnouncementHistory(companyId,page).then(r=>{if(active){setArchive(r);setArchiveError(false);}}).catch(()=>{if(active){setArchive(null);setArchiveError(true);}});};
    refresh();const timer=window.setInterval(refresh,60000);
    return()=>{active=false;window.clearInterval(timer);};
  },[companyId,history,fullPage,page,version]);
  if(!fullPage&&!data&&!error&&!history&&!openRequest)return null;
  const shown=history||fullPage?archive:data;
  const content=<>
    <div className="announcement-history-tabs" role="group" aria-label="Announcement view"><button type="button" aria-pressed={!history} onClick={()=>setHistory(false)}>Current</button><button type="button" aria-pressed={history} onClick={()=>{setPage(1);setHistory(true);}}>History</button></div>
    {(history?archiveError:error)&&<p>Announcements could not be loaded.</p>}
    {!history&&!data&&!error&&<p role="status">Loading announcements…</p>}
    {history&&!archive&&!archiveError&&<p role="status">Loading announcement history…</p>}
    {shown&&shown.items.length===0&&<p>{history?'No published announcement history.':'No current announcements.'}</p>}
    {shown?.items.map(r=><article key={r.id} className={r.severity==='important'?'important':''} onClick={!fullPage?onOpenAll:undefined} onKeyDown={!fullPage?e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();onOpenAll?.();}}:undefined} role={!fullPage&&onOpenAll?'button':undefined} tabIndex={!fullPage&&onOpenAll?0:undefined} aria-label={!fullPage&&onOpenAll?('Open all announcements. '+r.title):undefined}><strong>{r.title}</strong><small>{r.severity==='important'?'Important · ':''}{new Date(r.created_at).toLocaleString()}</small><p>{r.body}</p></article>)}
    {!history&&data&&data.total>data.items.length&&<small>Showing the latest {data.items.length} active announcements.</small>}
    {(history||fullPage)&&archive&&archive.total>archive.page_size&&<div className="announcement-history-pagination"><button type="button" className="outline-button" disabled={page===1} onClick={()=>setPage(p=>p-1)}>Previous</button><small>Page {page}</small><button type="button" className="outline-button" disabled={page*archive.page_size>=archive.total} onClick={()=>setPage(p=>p+1)}>Next</button></div>}
    {history&&<small>Previously published announcements still available to your workspace. Withdrawn announcements are hidden.</small>}
    {!fullPage&&<button type="button" className="outline-button" onClick={()=>setVersion(v=>v+1)}>Refresh</button>}
  </>;
  if(fullPage)return <section className="workspace-announcements-page">
    <div className="workspace-announcements-page-heading"><div><h1>Announcements</h1><p>Current and previously published announcements for your workspace.</p></div>{onBack&&<button type="button" className="outline-button" onClick={onBack}><ArrowLeft size={16}/> Back</button>}</div>
    <div className="workspace-announcements-page-content">{content}</div>
  </section>;
  return <><details ref={panelRef} className="workspace-announcements"><summary><Bell size={16}/> <span>Announcements</span>{data&&data.total>0&&<strong>{data.total}</strong>}</summary><div className="workspace-announcement-body">{content}</div></details>
    {notice&&<WorkspaceToast><aside className="file-shared-toast announcement-notification-toast" role="status" aria-live="polite">
      <span className="file-shared-toast-icon" aria-hidden="true"><BellRing size={21}/></span>
      <button type="button" className="file-shared-toast-body" onClick={()=>{setNotice(null);onOpenAll?.();}}>
        <strong>New announcement</strong><span>{notice.title}</span>
      </button>
      <button type="button" className="file-shared-toast-close" aria-label="Dismiss announcement notification" onClick={()=>setNotice(null)}><X size={16}/></button>
    </aside></WorkspaceToast>}
  </>;
}
