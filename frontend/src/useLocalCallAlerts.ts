import {useEffect} from 'react';

export const callAlertKey=(userId:string)=>'teamworkspace:desktop-call-alerts:'+userId;
export function localCallAlertsEnabled(userId:string){
  try{return localStorage.getItem(callAlertKey(userId))==='true';}catch{return false;}
}

// Desktop notifications can sound through the OS when another window has focus.
// Web Push handles closed tabs when separately configured.
export function useLocalCallAlerts(callId:string|undefined,userId:string,enabled:boolean){
  useEffect(()=>{
    if(window.teamWorkspaceDesktop?.isDesktop||!enabled||!callId||!('Notification'in window)||Notification.permission!=='granted'||!localCallAlertsEnabled(userId))return;
    let live=true,shown=false,notification:Notification|undefined;
    const background=()=>document.hidden||!document.hasFocus();
    async function show(){
      if(!live||shown||!background())return;
      // The push worker already displays an alert for subscribed browsers.
      try{
        const response=await fetch('/api/call-push-subscription/',{credentials:'same-origin',cache:'no-store'});
        if(response.ok&&(await response.json()).subscribed)return;
      }catch{/* Local alerts still work if the push status cannot be checked. */}
      if(!live||shown||!background())return;
      try{
        notification=new Notification('Incoming TeamWorkspace call',{
          body:'Open TeamWorkspace to answer.',tag:'teamworkspace-call-'+callId,silent:false
        });
        shown=true;
        notification.onclick=()=>{window.focus();notification?.close();};
      }catch{/* Some mobile browsers require a service worker and Web Push. */}
    }
    const focus=()=>{notification?.close();};
    window.addEventListener('blur',show);
    window.addEventListener('focus',focus);
    document.addEventListener('visibilitychange',show);
    void show();
    return()=>{live=false;notification?.close();window.removeEventListener('blur',show);
      window.removeEventListener('focus',focus);document.removeEventListener('visibilitychange',show);};
  },[callId,userId,enabled]);
}
