import {useEffect,useRef} from 'react';

export const WORKSPACE_LIVE_REFRESH='workspace-live-refresh';

/** One serialized, in-place refresh per subscriber; also recover after reconnect. */
export function subscribeWorkspaceRefresh(refresh:()=>void|Promise<unknown>,intervalMs=15000){
  let stopped=false,busy=false,queued=false;
  async function run(){
    if(stopped||navigator.onLine===false)return;
    if(busy){queued=true;return;}
    busy=true;
    try{await refresh();}catch{/* Keep last successful data. */}
    finally{busy=false;if(queued){queued=false;void run();}}
  }
  const trigger=()=>{void run();};
  const visible=()=>{if(!document.hidden)trigger();};
  const timer=window.setInterval(trigger,intervalMs);
  window.addEventListener(WORKSPACE_LIVE_REFRESH,trigger);
  window.addEventListener('focus',trigger);
  window.addEventListener('online',trigger);
  document.addEventListener('visibilitychange',visible);
  return()=>{
    stopped=true;window.clearInterval(timer);
    window.removeEventListener(WORKSPACE_LIVE_REFRESH,trigger);
    window.removeEventListener('focus',trigger);
    window.removeEventListener('online',trigger);
    document.removeEventListener('visibilitychange',visible);
  };
}

export function useWorkspaceLiveRefresh(refresh:()=>void|Promise<unknown>,enabled=true,intervalMs=15000){
  const callback=useRef(refresh);
  callback.current=refresh;
  useEffect(()=>enabled?subscribeWorkspaceRefresh(()=>callback.current(),intervalMs):undefined,[enabled,intervalMs]);
}
