import {useEffect,useState} from 'react';
import {api,type Presence,type PresenceMap} from './api';

// getRandomValues also works on local HTTP development hosts.
function makeTabId(){
  const bytes=crypto.getRandomValues(new Uint8Array(16));
  bytes[6]=(bytes[6]&15)|64;
  bytes[8]=(bytes[8]&63)|128;
  const hex=Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('');
  return [hex.slice(0,8),hex.slice(8,12),hex.slice(12,16),hex.slice(16,20),hex.slice(20)].join('-');
}

export function useWorkspacePresence(workspaceId:string|null){
  const [tabId]=useState(makeTabId);
  const [snapshot,setSnapshot]=useState<{workspaceId:string;rows:PresenceMap}|null>(null);
  useEffect(()=>{
    if(!workspaceId)return;
    let mounted=true,inFlight=false,pending=false;
    const refresh=async()=>{
      if(!mounted||!navigator.onLine)return;
      if(inFlight){pending=true;return;}
      inFlight=true;
      try{
        const foreground=!document.hidden&&document.hasFocus();
        const data=await api.workspacePresence(workspaceId,foreground,tabId);
        if(mounted&&data.workspace_id===workspaceId){
          setSnapshot({workspaceId,rows:Object.fromEntries(data.members.map(row=>[row.user_id,row]))});
        }
      }catch{if(mounted)setSnapshot(null);}
      finally{
        inFlight=false;
        if(pending&&mounted){pending=false;void refresh();}
      }
    };
    const trigger=()=>{void refresh();};
    const leave=()=>{void api.workspacePresence(workspaceId,false,tabId,true).catch(()=>{});};
    const offline=()=>{if(mounted)setSnapshot(null);};
    trigger();
    // Continue heartbeats in background tabs. Browsers may throttle this timer.
    const timer=window.setInterval(trigger,20000);
    document.addEventListener('visibilitychange',trigger);
    window.addEventListener('focus',trigger);
    window.addEventListener('blur',trigger);
    window.addEventListener('online',trigger);
    window.addEventListener('offline',offline);
    window.addEventListener('pagehide',leave);
    window.addEventListener('pageshow',trigger);
    return()=>{mounted=false;window.clearInterval(timer);document.removeEventListener('visibilitychange',trigger);window.removeEventListener('focus',trigger);window.removeEventListener('blur',trigger);window.removeEventListener('online',trigger);window.removeEventListener('offline',offline);window.removeEventListener('pagehide',leave);window.removeEventListener('pageshow',trigger);};
  },[workspaceId,tabId]);
  return snapshot?.workspaceId===workspaceId?snapshot.rows:{};
}

export function presenceLabel(row?:Presence){
  if(!row)return 'Status unavailable';
  if(row.online)return row.status==='active'?'Active':'Online';
  if(!row.last_seen_at)return 'Offline';
  return 'Offline · Last seen '+new Date(row.last_seen_at).toLocaleString();
}

export function PresenceStatus({row}:{row?:Presence}){
  return <span className="presence-status"><span aria-hidden="true" className={'presence-dot'+(row?.online?' online':'')}/>{presenceLabel(row)}</span>;
}
