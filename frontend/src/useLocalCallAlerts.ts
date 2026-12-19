import {useEffect} from 'react';
import {androidAlertsSupported} from './androidAlerts';

export const callAlertKey=(userId:string)=>'teamworkspace:desktop-call-alerts:'+userId;
export function localCallAlertsEnabled(userId:string){
  try{return localStorage.getItem(callAlertKey(userId))==='true';}catch{return false;}
}

// Browser notifications are optional. The in-app call card remains available
// when permission is blocked or the operating system suppresses notifications.
export function useLocalCallAlerts(callId:string|undefined,userId:string,enabled:boolean,caller?:string,settingsVersion=0){
  useEffect(()=>{
    if(androidAlertsSupported()||window.teamWorkspaceDesktop?.isDesktop||!enabled||!callId||!('Notification'in window)||Notification.permission!=='granted'||!localCallAlertsEnabled(userId))return;
    let live=true,notification:Notification|undefined,registration:ServiceWorkerRegistration|undefined;
    const tag='teamworkspace-call-'+callId;
    async function close(){
      notification?.close();
      if(registration)try{for(const alert of await registration.getNotifications({tag}))alert.close();}catch{}
    }
    async function show(){
      try{
        const response=await fetch('/api/call-push-subscription/',{credentials:'same-origin',cache:'no-store'});
        if(response.ok&&(await response.json()).subscribed)return;
      }catch{}
      if(!live)return;
      if('serviceWorker'in navigator){
        try{
          registration=await navigator.serviceWorker.register('/call-push-sw.js');
          const ready=await navigator.serviceWorker.ready;
          if(!live)return;
          registration=ready;
          await ready.showNotification(caller||'TeamWorkspace',{
            body:'Incoming video call',icon:'/call-notification.svg',badge:'/call-notification.svg',tag,renotify:false,requireInteraction:true,
            actions:[{action:'accept',title:'Accept'},{action:'decline',title:'Decline'}],
            data:{callId}
          } as NotificationOptions);
          if(!live)void close();
          return;
        }catch{/* Use a basic browser notification if actions are unsupported. */}
      }
      if(!live)return;
      try{
        notification=new Notification(caller||'TeamWorkspace',{body:'Incoming video call',icon:'/call-notification.svg',tag});
        notification.onclick=()=>{window.focus();notification?.close();};
      }catch{}
    }
    void show();
    return()=>{live=false;void close();};
  },[callId,userId,enabled,caller,settingsVersion]);
}
