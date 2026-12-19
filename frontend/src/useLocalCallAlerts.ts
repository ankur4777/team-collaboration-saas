import {useEffect} from 'react';
import {androidAlertsSupported} from './androidAlerts';

export const callAlertKey=(userId:string)=>'teamworkspace:desktop-call-alerts:'+userId;
export function localCallAlertsEnabled(userId:string){
  try{return localStorage.getItem(callAlertKey(userId))==='true';}catch{return false;}
}

// The browser/OS owns notifications outside the workspace tab. The in-page
// call card remains available when permission or background delivery is blocked.
export function useLocalCallAlerts(callId:string|undefined,userId:string,enabled:boolean,caller?:string,settingsVersion=0){
  useEffect(()=>{
    if(androidAlertsSupported()||window.teamWorkspaceDesktop?.isDesktop||!enabled||!callId||!('Notification'in window)||Notification.permission!=='granted')return;
    let live=true,revision=0,notification:Notification|undefined,registration:ServiceWorkerRegistration|undefined;
    const tag='teamworkspace-call-'+callId;
    const unfocused=()=>document.hidden||!document.hasFocus();
    async function close(){
      notification?.close();notification=undefined;
      if(registration)try{for(const alert of await registration.getNotifications({tag}))alert.close();}catch{}
    }
    async function update(){
      const attempt=++revision;
      if(!unfocused()){void close();return;}
      let optedIn=localCallAlertsEnabled(userId);
      if(!optedIn&&'serviceWorker'in navigator){
        try{
          const existing=await navigator.serviceWorker.getRegistration('/call-push-sw.js');
          optedIn=!!(await existing?.pushManager.getSubscription());
        }catch{}
      }
      if(!live||attempt!==revision||!optedIn||!unfocused())return;
      if('serviceWorker'in navigator){
        try{
          registration=await navigator.serviceWorker.register('/call-push-sw.js',{scope:'/'});
          const ready=await navigator.serviceWorker.ready;
          if(!live||attempt!==revision||!unfocused())return;
          registration=ready;
          // Local and push delivery share a tag, so the OS replaces the alert.
          await ready.showNotification(caller||'TeamWorkspace',{
            body:'Incoming video call',icon:'/call-notification.svg',badge:'/call-notification.svg',tag,renotify:false,requireInteraction:true,
            actions:[{action:'accept',title:'Accept'},{action:'decline',title:'Decline'}],
            data:{callId}
          } as NotificationOptions);
          if(!live||attempt!==revision||!unfocused())void close();
          return;
        }catch{/* Fall back to the browser's basic notification. */}
      }
      if(!live||attempt!==revision||!unfocused())return;
      try{
        notification?.close();
        notification=new Notification(caller||'TeamWorkspace',{body:'Incoming video call',icon:'/call-notification.svg',tag});
        notification.onclick=()=>{window.focus();notification?.close();};
      }catch{}
    }
    const onChange=()=>{void update();};
    window.addEventListener('blur',onChange);
    window.addEventListener('focus',onChange);
    document.addEventListener('visibilitychange',onChange);
    onChange();
    return()=>{
      live=false;revision++;
      window.removeEventListener('blur',onChange);
      window.removeEventListener('focus',onChange);
      document.removeEventListener('visibilitychange',onChange);
      void close();
    };
  },[callId,userId,enabled,caller,settingsVersion]);
}
