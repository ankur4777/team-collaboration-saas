import {useEffect,useState} from 'react';
import {BellRing,Smartphone} from 'lucide-react';
import {isAndroidWorkspaceApp,androidAlertsSupported,extendedAndroidAlertsSupported,queueAndroidAlert,androidNotificationSettingsSupported,backgroundAndroidAlertsSupported} from './androidAlerts';
import './BackgroundCallsSettings.css';
import {useChatCalls} from './ChatCallProvider';
import {callAlertKey,localCallAlertsEnabled} from './useLocalCallAlerts';
import {callRingtoneKey,callRingtones,getCallRingtone,readCustomRingtone,saveCustomRingtone,type CallRingtone} from './useCallRingtone';

function verifyAudio(file:File):Promise<void>{
  return new Promise((resolve,reject)=>{
    const url=URL.createObjectURL(file),audio=new Audio();
    const finish=(error?:Error)=>{
      window.clearTimeout(timer);audio.onloadedmetadata=null;audio.onerror=null;
      audio.removeAttribute('src');audio.load();URL.revokeObjectURL(url);
      if(error)reject(error);else resolve();
    };
    const timer=window.setTimeout(()=>finish(Error('Could not read this audio file.')),8000);
    audio.onloadedmetadata=()=>Number.isFinite(audio.duration)&&audio.duration>0?finish():finish(Error('Invalid audio duration.'));
    audio.onerror=()=>finish(Error('This browser cannot play the selected audio file.'));
    audio.src=url;
  });
}

function keyBytes(value:string):Uint8Array<ArrayBuffer> {
  const raw=atob((value+'='.repeat((4-value.length%4)%4)).replace(/-/g,'+').replace(/_/g,'/'));
  return Uint8Array.from(raw,c=>c.charCodeAt(0));
}
async function request(method='GET',body?:unknown){
  let token='';
  if(method!=='GET'){
    const csrf=await fetch('/api/auth/csrf/',{credentials:'same-origin'});
    if(!csrf.ok)throw Error('Could not verify your session.');
    token=(await csrf.json()).csrf_token;
  }
  const response=await fetch('/api/call-push-subscription/',{method,credentials:'same-origin',
    headers:{'Content-Type':'application/json','X-CSRFToken':token},
    ...(body?{body:JSON.stringify(body)}:{})});
  const data=await response.json();
  if(!response.ok)throw Error(data.detail||'Could not update background call notifications.');
  return data as {configured:boolean;public_key:string;subscribed:boolean};
}
export default function BackgroundCallsSettings({userId}:{userId:string}){
  const calls=useChatCalls();
  const android=isAndroidWorkspaceApp();
  const nativeAlerts=androidAlertsSupported();
  const [localAlerts,setLocalAlerts]=useState(()=>localCallAlertsEnabled(userId));
  const [config,setConfig]=useState<{configured:boolean;public_key:string;subscribed:boolean}|null>(null);
  const [message,setMessage]=useState(''),[busy,setBusy]=useState(false);
  const [ringTone,setRingTone]=useState<CallRingtone>(()=>getCallRingtone(userId));
  const [customName,setCustomName]=useState('');
  useEffect(()=>{let live=true;void readCustomRingtone(userId).then(file=>{if(live)setCustomName(file?.name||'');}).catch(()=>{});return()=>{live=false;};},[userId]);
  const supported=!android&&typeof window!=='undefined'&&window.isSecureContext&&'serviceWorker'in navigator&&'PushManager'in window&&'Notification'in window;
  useEffect(()=>{let active=true;if(supported)void request().then(data=>{if(active)setConfig(data);}).catch(()=>{if(active)setMessage('Could not load background call settings.');});return()=>{active=false;};},[supported]);
  function changeRingTone(value:CallRingtone){
    setRingTone(value);
    try{localStorage.setItem(callRingtoneKey(userId),value);}catch{}
    window.dispatchEvent(new Event('teamworkspace:ringtone-changed'));
  }
  async function uploadRingtone(file:File){
    setMessage('');
    if(file.size>5*1024*1024||file.size===0){setMessage('Choose an audio file up to 5 MB.');return;}
    if(!file.type.startsWith('audio/')&&!/\.(mp3|wav|ogg|m4a|aac|webm|flac)$/i.test(file.name)){
      setMessage('Choose a supported audio file.');return;
    }
    setBusy(true);
    try{
      await verifyAudio(file);
      await saveCustomRingtone(userId,file);
      setCustomName(file.name);changeRingTone('custom');
      setMessage(android?'Custom ringtone saved in this app.':'Custom ringtone saved on this browser.');
    }catch(e){setMessage(e instanceof Error?e.message:'Could not save the ringtone.');}
    finally{setBusy(false);}
  }
  async function toggleLocal(){
    setMessage('');
    try{
      if(!localAlerts){
        if(!('Notification'in window))throw Error('Desktop notifications are unavailable in this browser.');
        if(await Notification.requestPermission()!=='granted')throw Error('Allow notifications in browser site settings.');
      }
      localStorage.setItem(callAlertKey(userId),String(!localAlerts));
      setLocalAlerts(!localAlerts);
      setMessage(!localAlerts?'Desktop call alerts enabled on this browser.':'Desktop call alerts disabled.');
    }catch(e){setMessage(e instanceof Error?e.message:'Could not update desktop alerts.');}
  }
  async function toggle(){
    if(!config||busy)return;
    setBusy(true);setMessage('');
    try{
      if(config.subscribed){
        const registration=await navigator.serviceWorker.getRegistration('/call-push-sw.js');
        const sub=await registration?.pushManager.getSubscription();
        await request('DELETE',{endpoint:sub?.endpoint||''});
        if(sub)await sub.unsubscribe();
        setConfig({...config,subscribed:false});setMessage('Background call alerts disabled.');
      }else{
        const permission=await Notification.requestPermission();
        if(permission!=='granted')throw Error('Allow notifications in browser site settings.');
        const registration=await navigator.serviceWorker.register('/call-push-sw.js',{scope:'/'});
        await navigator.serviceWorker.ready;
        const sub=await registration.pushManager.getSubscription()||await registration.pushManager.subscribe({
          userVisibleOnly:true,applicationServerKey:keyBytes(config.public_key)
        });
        await request('POST',sub.toJSON());
        setConfig({...config,subscribed:true});setMessage('Background call alerts enabled on this browser.');
      }
    }catch(e){setMessage(e instanceof Error?e.message:'Could not enable call alerts.');}
    finally{setBusy(false);}
  }
  return <section className={'settings-card'+(android?' android-call-settings':'')}><div className="settings-card-head">{android?<Smartphone size={19}/>:<BellRing size={19}/>}<div>
    <h2>{android?'Phone call alerts':'Background call alerts'}</h2><p>{android?'Manage incoming calls and notification sounds on this phone.':'Receive browser call notifications while using other apps or tabs. Enable this on each browser.'}</p>
  </div></div>
  <div className="call-ringtone-picker"><strong>Call ringtone</strong><small>{android?'Choose the ringtone played inside the app.':'Choose the sound used for incoming calls on this browser.'}</small><div className="call-ringtone-options" role="radiogroup" aria-label="Call ringtone">
    {callRingtones.map(tone=><button type="button" key={tone.value} className={ringTone===tone.value?'selected':''} role="radio" aria-checked={ringTone===tone.value} onClick={()=>changeRingTone(tone.value)}>{tone.label}<small>{tone.description}</small></button>)}
    {customName&&<button type="button" className={ringTone==='custom'?'selected':''} role="radio" aria-checked={ringTone==='custom'} onClick={()=>changeRingTone('custom')}>Custom<small>{customName}</small></button>}
  </div>
  <label style={{display:'block',marginTop:14}}>Upload your ringtone
    <input type="file" accept="audio/*,.mp3,.wav,.ogg,.m4a,.aac,.webm,.flac" disabled={busy} style={{display:'block',marginTop:6,maxWidth:'100%'}} onChange={event=>{
      const file=event.currentTarget.files?.[0];event.currentTarget.value='';if(file)void uploadRingtone(file);
    }}/>
    <small>Audio file up to 5 MB. {android?'Saved in this app.':'Saved in this browser.'}</small>
  </label></div>
  <div className="settings-actions">
    {calls&&<button type="button" className={android?'outline-button':'secondary-button'} onClick={()=>void calls.testSound()}>Test call ringtone</button>}
    {!android&&<button type="button" className="secondary-button" onClick={()=>void toggleLocal()}>{localAlerts?'Disable desktop call alerts':'Enable desktop call alerts'}</button>}
  </div>
  {android?<div className="android-call-help">
    <strong>Phone notifications</strong>
    {nativeAlerts?<><p>Open phone Settings → Apps → TeamWorkspace → Notifications. Allow notifications and enable the notification categories you need.</p>{androidNotificationSettingsSupported()&&<button type="button" className="outline-button" onClick={()=>window.location.assign('/__teamworkspace_android_notification_settings')}>Manage phone notifications</button>}<p>Android controls the notification channel's sound and vibration separately from the in-app ringtone.</p>{extendedAndroidAlertsSupported()&&<><p>Messages, calls, meetings, tasks and shared files have phone notification support. Mentions also receive alerts.</p><button type="button" className="outline-button" onClick={()=>{queueAndroidAlert({kind:'test'});setMessage('Test alert requested. Check your Android notification panel and permissions.');}}>Test phone notification</button></>}</>:<p>Update to the latest TeamWorkspace APK to enable native phone notifications.</p>}
    {backgroundAndroidAlertsSupported()?<><button type="button" className="outline-button" onClick={()=>window.location.assign('/__teamworkspace_android_background_alerts')}>Enable background phone notifications</button><small>While signed in, the native background service checks for workspace alerts even when the app is minimized. Its ongoing Android notification has a Stop action. Force stop and battery restrictions can interrupt delivery.</small></>:<small>Keep the app signed in and running. Background delivery depends on Android restrictions; closed-app push notifications are not configured.</small>}
  </div>:<>
    <p>Keep TeamWorkspace open and signed in for repeating sound. Allow browser and OS notification sounds.</p>
    {!supported?<p>Requires a supported browser on HTTPS or localhost.</p>:config&&!config.configured?<p>Background call push is not configured on the server. In-app ringing remains available.</p>:
      <button type="button" className="primary-button" disabled={!config||busy} onClick={()=>void toggle()}>{busy?'Updating…':config?.subscribed?'Disable background alerts':'Enable background alerts'}</button>}
  </>}
  {message&&<p role="status">{message}</p>}</section>;
}
