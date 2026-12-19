import {useEffect,useRef} from 'react';

export const WORKSPACE_LIVE_REFRESH='workspace-live-refresh';

/** Refresh visible data in place after a live signal, with a polling fallback. */
export function useWorkspaceLiveRefresh(refresh:()=>void|Promise<unknown>,enabled=true,intervalMs=15000){
  const callback=useRef(refresh);
  callback.current=refresh;
  useEffect(()=>{
    if(!enabled)return;
    let stopped=false,busy=false,queued=false;
    async function run(){
      if(stopped||document.hidden||!navigator.onLine)return;
      if(busy){queued=true;return;}
      busy=true;
      try{await callback.current();}catch{/* Individual views retain their last successful data. */}
      finally{busy=false;if(queued){queued=false;void run();}}
    }
    const trigger=()=>{void run();};
    const timer=window.setInterval(trigger,intervalMs);
    window.addEventListener(WORKSPACE_LIVE_REFRESH,trigger);
    window.addEventListener('focus',trigger);
    window.addEventListener('online',trigger);
    document.addEventListener('visibilitychange',trigger);
    return()=>{
      stopped=true;window.clearInterval(timer);
      window.removeEventListener(WORKSPACE_LIVE_REFRESH,trigger);
      window.removeEventListener('focus',trigger);
      window.removeEventListener('online',trigger);
      document.removeEventListener('visibilitychange',trigger);
    };
  },[enabled,intervalMs]);
}
