import {useEffect} from 'react';

export const callAlertKey=(userId:string)=>'teamworkspace:desktop-call-alerts:'+userId;
export function localCallAlertsEnabled(userId:string){
  try{return localStorage.getItem(callAlertKey(userId))==='true';}catch{return false;}
}

export function useLocalCallAlerts(callId:string|undefined,userId:string,enabled:boolean,caller?:string){
  useEffect(()=>{
    if(window.teamWorkspaceDesktop?.isDesktop||!enabled||!callId||!('Notification'in window)||Notification.permission!=='granted'||!localCallAlertsEnabled(userId))return;
    let live=true,shown=false,showing=false,notification:Notification|undefined,registration:ServiceWorkerRegistration|undefined;
    const tag='teamworkspace-call-'+callId;
    const background=()=>document.hidden||!document.hasFocus();
    async function close(){
      notification?.close();
      if(registration)try{for(const alert of await registration.getNotifications({tag}))alert.close();}catch{}
    }
    async function show(){
      if(!live||shown||showing||!background())return;
      showing=true;
      try{
        try{
          const response=await fetch('/api/call-push-subscription/',{credentials:'same-origin',cache:'no-store'});
          if(response.ok&&(await response.json()).subscribed)return;
        }catch{}
        if(!live||!background())return;
        if('serviceWorker'in navigator){
          try{
            registration=await navigator.serviceWorker.register('/call-push-sw.js');
            const ready=await navigator.serviceWorker.ready;
            if(!live||!background())return;
            registration=ready;
            await ready.showNotification('Incoming video call',{
              body:(caller||'A colleague')+' is calling you.',tag,renotify:true,requireInteraction:true,
              actions:[{action:'accept',title:'Accept'},{action:'decline',title:'Decline'}],
              data:{callId}
            } as NotificationOptions);
            shown=true;
            if(!live||!background())void close();
            return;
          }catch{/* Fall back to a basic notification when actions are unsupported. */}
        }
        if(!live||!background())return;
        try{
          notification=new Notification('Incoming video call',{body:'Open TeamWorkspace to answer.',tag,silent:false});
          shown=true;notification.onclick=()=>{window.focus();notification?.close();};
        }catch{}
      }finally{showing=false;}
    }
    const focus=()=>{void close();};
    window.addEventListener('blur',show);
    window.addEventListener('focus',focus);
    document.addEventListener('visibilitychange',show);
    void show();
    return()=>{live=false;void close();window.removeEventListener('blur',show);
      window.removeEventListener('focus',focus);document.removeEventListener('visibilitychange',show);};
  },[callId,userId,enabled,caller]);
}
