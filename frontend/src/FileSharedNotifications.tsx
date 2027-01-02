import {showDesktopAlert} from './desktopAlerts';
import {WorkspaceToast} from './WorkspaceToastStack';
import {queueAndroidAlert,extendedAndroidAlertsSupported,androidAlertsSupported} from './androidAlerts';
import {useCallback,useEffect,useRef,useState} from 'react';
import {FileText,X} from 'lucide-react';
import {api} from './api';
import {getCallRingtone,makeRingBuffer,readCustomRingtone} from './useCallRingtone';
import {WORKSPACE_LIVE_REFRESH} from './useWorkspaceLiveRefresh';
import './FileSharedNotifications.css';

type SharedNotice={id:string;name:string;uploaded_by:{full_name:string};created_at:string};
const DISPLAY_MS=5000;

export default function FileSharedNotifications({workspaceId,userId,onOpen}:{
  workspaceId:string;userId:string;onOpen:()=>void;
}){
  const storageKey='teamworkspace:seen-shared-files:'+workspaceId+':'+userId;
  const seen=useRef<Set<string>>(new Set());
  const initialized=useRef(false);
  const activeScope=useRef<string|null>(storageKey);
  const context=useRef<AudioContext|null>(null);
  const [queue,setQueue]=useState<SharedNotice[]>([]);
  const current=queue[0];

  useEffect(()=>{
    activeScope.current=storageKey;
    initialized.current=false;seen.current=new Set();setQueue([]);
    try{
      const saved=JSON.parse(localStorage.getItem(storageKey)||'[]');
      if(Array.isArray(saved))seen.current=new Set(saved.filter((id:unknown)=>typeof id==='string'));
    }catch{/* Storage may be unavailable. */}
    const sync=(event:StorageEvent)=>{
      if(event.key!==storageKey||!event.newValue)return;
      try{const ids=JSON.parse(event.newValue);if(Array.isArray(ids))for(const id of ids)if(typeof id==='string')seen.current.add(id);}catch{}
    };
    const unlock=()=>{
      try{
        const AudioClass=window.AudioContext||(window as typeof window&{webkitAudioContext?:typeof AudioContext}).webkitAudioContext;
        if(!AudioClass)return;
        if(!context.current||context.current.state==='closed')context.current=new AudioClass();
        if(context.current.state==='suspended')void context.current.resume().catch(()=>{});
      }catch{/* Audio requires browser support and a user gesture. */}
    };
    window.addEventListener('storage',sync);
    window.addEventListener('pointerdown',unlock,true);
    window.addEventListener('keydown',unlock,true);
    window.addEventListener('touchend',unlock,true);
    if(navigator.userActivation?.hasBeenActive||window.teamWorkspaceDesktop?.isDesktop)unlock();
    return()=>{
      activeScope.current=null;
      window.removeEventListener('storage',sync);
      window.removeEventListener('pointerdown',unlock,true);
      window.removeEventListener('keydown',unlock,true);
      window.removeEventListener('touchend',unlock,true);
      const ctx=context.current;context.current=null;
      if(ctx)void ctx.close().catch(()=>{});
    };
  },[storageKey]);

  const refresh=useCallback(async()=>{
    try{
      const response=await fetch('/api/files/?notifications=1',{credentials:'same-origin',cache:'no-store'});
      if(!response.ok)return;
      const data=await response.json() as {results:SharedNotice[]};
      if(!Array.isArray(data.results)||activeScope.current!==storageKey)return;
      if(!initialized.current){
        initialized.current=true;
        let firstVisit=false;
        try{firstVisit=localStorage.getItem(storageKey)===null;}catch{}
        if(firstVisit){
          // Avoid replaying the entire historical file library on first use.
          const recent=data.results[0];
          const age=recent?Date.now()-Date.parse(recent.created_at):Infinity;
          for(const row of data.results){
            if(row!==recent||age>60000||age<0)seen.current.add(row.id);
          }
          try{localStorage.setItem(storageKey,JSON.stringify([...seen.current].slice(-500)));}catch{}
        }
      }
      const fresh=data.results.filter(row=>!seen.current.has(row.id)).reverse();
      if(!fresh.length)return;
      for(const row of fresh)seen.current.add(row.id);
      try{localStorage.setItem(storageKey,JSON.stringify([...seen.current].slice(-500)));}catch{}
      setQueue(existing=>[...existing,...fresh]);
      if(extendedAndroidAlertsSupported()){
        // Preserve the selected in-app file ringtone. In background use the
        // system sound preference instead of starting a second web audio player.
        const background=document.hidden;
        let sound=false;
        if(background)try{sound=(await api.notificationPreferences()).sound_enabled;}catch{}
        if(activeScope.current===storageKey)queueAndroidAlert({kind:'file',count:fresh.length,sound});
      }else if(!androidAlertsSupported()){
        try{
          const preferences=await api.notificationPreferences();
          if(preferences.desktop_notifications&&activeScope.current===storageKey)
            void showDesktopAlert(`You have ${fresh.length} new shared file${fresh.length===1?'':'s'}.`,()=>activeScope.current===storageKey,'file');
        }catch{/* Do not send system alerts without confirmed preferences. */}
      }
    }catch{/* Retry on the next live update or polling interval. */}
  },[storageKey]);
  useEffect(()=>{
    const update=()=>{if(navigator.onLine)void refresh();};
    update();
    const timer=window.setInterval(update,20000);
    window.addEventListener(WORKSPACE_LIVE_REFRESH,update);
    window.addEventListener('focus',update);
    window.addEventListener('online',update);
    document.addEventListener('visibilitychange',update);
    return()=>{
      window.clearInterval(timer);
      window.removeEventListener(WORKSPACE_LIVE_REFRESH,update);
      window.removeEventListener('focus',update);
      window.removeEventListener('online',update);
      document.removeEventListener('visibilitychange',update);
    };
  },[refresh]);

  useEffect(()=>{
    if(!current)return;
    let timer:number|undefined;
    const schedule=()=>{
      if(timer!==undefined)window.clearTimeout(timer);
      if(!document.hidden)timer=window.setTimeout(()=>setQueue(items=>items.slice(1)),DISPLAY_MS);
    };
    schedule();
    document.addEventListener('visibilitychange',schedule);
    const ctx=context.current;
    let cancelled=false,source:AudioBufferSourceNode|undefined;
    if(ctx?.state==='running'&&(!extendedAndroidAlertsSupported()||!document.hidden)){
      const play=async()=>{
        try{
          const tone=getCallRingtone(userId);
          let buffer:AudioBuffer;
          if(tone==='custom'){
            const file=await readCustomRingtone(userId);
            if(!file||cancelled)return;
            buffer=await ctx.decodeAudioData(await file.arrayBuffer());
          }else buffer=makeRingBuffer(ctx,false,tone);
          if(cancelled||ctx.state!=='running')return;
          source=ctx.createBufferSource();source.buffer=buffer;
          source.connect(ctx.destination);
          source.onended=()=>source?.disconnect();
          source.start();
          source.stop(ctx.currentTime+Math.min(buffer.duration, tone==='custom'?3:2.2));
        }catch{/* The visual alert remains available if audio is blocked. */}
      };
      void play();
    }
    return()=>{
      cancelled=true;
      if(timer!==undefined)window.clearTimeout(timer);
      document.removeEventListener('visibilitychange',schedule);
      if(source){try{source.stop();}catch{}source.disconnect();}
    };
  },[current,userId]);

  if(!current)return null;
  function open(){
    if(!current)return;
    void api.markWorkspaceFileRead(current.id).then(()=>window.dispatchEvent(new Event('workspace-read-state-changed'))).catch(()=>{});
    setQueue(items=>items.slice(1));
    onOpen();
  }
  return <WorkspaceToast><aside className="file-shared-toast" role="status" aria-live="polite">
    <span className="file-shared-toast-icon" aria-hidden="true"><FileText size={21}/></span>
    <button type="button" className="file-shared-toast-body" onClick={open} title={current.name}>
      <strong>File shared</strong>
      <span>{current.uploaded_by.full_name||'A workspace member'} shared a file with you.</span>
    </button>
    <span className="file-shared-toast-time">Just now</span>
    <button type="button" className="file-shared-toast-close" aria-label="Dismiss file notification" onClick={()=>setQueue(items=>items.slice(1))}><X size={17}/></button>
  </aside></WorkspaceToast>;
}
