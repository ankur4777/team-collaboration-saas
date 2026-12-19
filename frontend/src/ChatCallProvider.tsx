import {WorkspaceToast} from './WorkspaceToastStack';
import {createContext,useContext,useEffect,useRef,useState,type ReactNode} from 'react';
import {Video,PhoneOff,Volume2,X} from 'lucide-react';
import {chatCallsApi,type ChatVideoCall,type MeetingRecord} from './api';
import CallRoom from './CallRoom';
import {useCallRingtone} from './useCallRingtone';
import {androidAlertsSupported,queueAndroidAlert} from './androidAlerts';
import {useLocalCallAlerts,callAlertKey,localCallAlertsEnabled} from './useLocalCallAlerts';
import './ChatCalls.css';

type Controls={start:(id:string)=>Promise<void>;busy:boolean;version:number;testSound:()=>Promise<void>};
const Context=createContext<Controls|null>(null);
export function useChatCalls(){return useContext(Context);}
const ringExpired=(call:ChatVideoCall)=>Date.now()-Date.parse(call.started_at)>=45000;
const final=(call:ChatVideoCall)=>['completed','declined','missed'].includes(call.state);
const errorText=(e:unknown)=>e instanceof Error?e.message:'Call failed. Please try again.';

export default function ChatCallProvider({enabled,userId,refreshVersion=0,children}:{enabled:boolean;userId:string;refreshVersion?:number;children:ReactNode}){
  const [incoming,setIncoming]=useState<ChatVideoCall|null>(null),[active,setActive]=useState<ChatVideoCall|null>(null),[room,setRoom]=useState<MeetingRecord|null>(null);
  const [busy,setBusy]=useState(false),[error,setError]=useState(''),[version,setVersion]=useState(0);
  const [alertVersion,setAlertVersion]=useState(0);
  const lock=useRef(false),alive=useRef(true);
  const activeId=active?.id;
  const outgoingRinging=active?.state==='ringing';
  const ringingId=outgoingRinging?'outgoing:'+active.id:!activeId?incoming?.id:undefined;
  const {soundReady,unlockSound,testSound}=useCallRingtone(ringingId,userId,enabled,outgoingRinging);
  useLocalCallAlerts(!activeId?incoming?.id:undefined,userId,enabled,incoming?.caller,alertVersion);
  useEffect(()=>{
    if(!androidAlertsSupported()||!enabled||activeId||!incoming||ringExpired(incoming))return;
    const id=incoming.id;
    queueAndroidAlert({kind:'call',id,expiresAt:Date.parse(incoming.started_at)+45000});
    return()=>queueAndroidAlert({kind:'call-end',id});
  },[enabled,activeId,incoming?.id,incoming?.started_at,userId]);
  useEffect(()=>{
    const desktop=window.teamWorkspaceDesktop;
    if(!desktop?.isDesktop)return;
    desktop.workspaceReady(enabled);
    return()=>desktop.workspaceReady(false);
  },[enabled]);
  useEffect(()=>{
    const desktop=window.teamWorkspaceDesktop;
    if(!desktop?.isDesktop||!enabled||activeId||!incoming)return;
    desktop.incomingCall(incoming.id,incoming.caller);
    return()=>desktop.clearCall(incoming.id);
  },[enabled,activeId,incoming?.id,incoming?.caller]);
  useEffect(()=>{alive.current=true;return()=>{alive.current=false;};},[]);
  useEffect(()=>{
    if(!enabled||activeId)return;
    let live=true,inFlight=false,refreshAgain=false;
    async function poll(){
      if(!live)return;
      if(inFlight){refreshAgain=true;return;}
      inFlight=true;
      try{const result=await chatCallsApi.incoming();if(live&&!lock.current){const call=result.results[0];setIncoming(call&&!ringExpired(call)?call:null);}}
      catch{if(live)setIncoming(call=>call&&ringExpired(call)?null:call);}
      finally{inFlight=false;if(live&&refreshAgain){refreshAgain=false;void poll();}}
    }
    const resume=()=>{if(!document.hidden)void poll();};
    void poll();const timer=window.setInterval(()=>void poll(),3000);
    window.addEventListener('focus',resume);window.addEventListener('online',resume);
    window.addEventListener('pageshow',resume);document.addEventListener('visibilitychange',resume);
    return()=>{
      live=false;window.clearInterval(timer);
      window.removeEventListener('focus',resume);window.removeEventListener('online',resume);
      window.removeEventListener('pageshow',resume);document.removeEventListener('visibilitychange',resume);
    };
  },[enabled,activeId,refreshVersion]);
  useEffect(()=>{
    if(!enabled||!activeId)return;
    let live=true,inFlight=false,failures=0;
    async function poll(){
      if(!live||inFlight||lock.current)return;inFlight=true;
      try{
        const call=await chatCallsApi.detail(activeId!);
        if(!live||lock.current)return;failures=0;
        if(final(call)){setActive(null);setRoom(null);setVersion(v=>v+1);return;}
        setActive(call);
        if(call.meeting)setRoom(old=>old?.id===call.meeting?.id?old:call.meeting!);
      }catch(e){if(live&&++failures>=3){setActive(null);setRoom(null);setError(errorText(e));setVersion(v=>v+1);}}
      finally{inFlight=false;}
    }
    void poll();const timer=window.setInterval(()=>void poll(),2000);
    return()=>{live=false;window.clearInterval(timer);};
  },[activeId,enabled]);
  async function enableAlerts(){
    if(!('Notification' in window))return;
    try{
      const permission=await Notification.requestPermission();
      if(permission==='granted'){
        localStorage.setItem(callAlertKey(userId),'true');
        setAlertVersion(v=>v+1);
      }else setError('Allow notifications in your browser site settings to receive desktop call alerts.');
    }catch{setError('Desktop notifications could not be enabled.');}
  }
  async function start(id:string){
    if(!enabled||lock.current||activeId||incoming)return;
    lock.current=true;setBusy(true);setError('');
    try{const call=await chatCallsApi.start(id);if(alive.current){setActive(call);setVersion(v=>v+1);}}
    catch(e){if(alive.current)setError(errorText(e));}
    finally{lock.current=false;if(alive.current)setBusy(false);}
  }
  async function answer(action:'accept'|'decline', requestedId?:string){
    const id=requestedId || incoming?.id;
    if(!id||!enabled||activeId||lock.current)return;
    lock.current=true;setBusy(true);setError('');
    try{
      if(requestedId){
        const pending=await chatCallsApi.incoming();
        if(!pending.results.some(call=>call.id===id&&!ringExpired(call)))return;
      }
      const call=await chatCallsApi.respond(id,action);
      if(alive.current){setIncoming(null);if(action==='accept'){setActive(call);if(call.meeting)setRoom(call.meeting);}setVersion(v=>v+1);}
    }catch(e){if(alive.current){setIncoming(null);setError(errorText(e));}}
    finally{lock.current=false;if(alive.current)setBusy(false);}
  }
  useEffect(()=>{
    if(!enabled)return;
    const receive=(id:unknown,action:unknown)=>{
      if(typeof id!=='string'||!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)|| (action!=='accept'&&action!=='decline'))return false;
      void answer(action,id);return true;
    };
    const message=(event:MessageEvent)=>{
      if(event.data?.type==='teamworkspace-call-action'&&receive(event.data.callId,event.data.action))event.ports[0]?.postMessage('received');
    };
    navigator.serviceWorker?.addEventListener('message',message);
    const unsubscribe=window.teamWorkspaceDesktop?.onCallAction?.(payload=>receive(payload.callId,payload.action));
    const url=new URL(window.location.href);
    if(url.searchParams.has('callAction')&&url.searchParams.has('callId')){
      const action=url.searchParams.get('callAction'),id=url.searchParams.get('callId');
      url.searchParams.delete('callAction');url.searchParams.delete('callId');
      window.history.replaceState(window.history.state,'',url);
      receive(id,action);
    }
    return()=>{navigator.serviceWorker?.removeEventListener('message',message);unsubscribe?.();};
  },[enabled,activeId]);
  async function end(){
    if(!active||lock.current)return;
    lock.current=true;setBusy(true);setError('');
    const id=active.id;setRoom(null);setActive(null);
    try{await chatCallsApi.respond(id,'end');}catch(e){if(alive.current)setError(errorText(e));}
    finally{lock.current=false;if(alive.current){setBusy(false);setVersion(v=>v+1);}}
  }
  return <Context.Provider value={{start,busy:busy||!!active||!!incoming||!enabled,version,testSound}}>
    {children}
    {enabled&&incoming&&!active&&<WorkspaceToast><section className="chat-call-popup chat-call-incoming" role="dialog" aria-label="Incoming video call">
      <span className="chat-call-popup-icon" aria-hidden="true">{incoming.caller?.trim().split(/\s+/).slice(0,2).map(w=>w[0]).join('').toUpperCase()||<Video size={24}/>}</span>
      <div className="chat-call-popup-copy"><span className="chat-call-brand">TeamWorkspace</span>
        <strong>{incoming.caller||'A colleague'}</strong><p><Video size={15}/> Incoming video call</p>
        <div className="chat-call-popup-actions"><button type="button" className="chat-call-accept" disabled={busy} onClick={()=>void answer('accept')}>Accept</button><button type="button" className="chat-call-decline" disabled={busy} onClick={()=>void answer('decline')}>Decline</button></div>
        {!soundReady&&<button type="button" className="chat-call-sound" onClick={()=>void unlockSound()}><Volume2 size={15}/> Enable ringtone</button>}
        {'Notification' in window&&!androidAlertsSupported()&&!window.teamWorkspaceDesktop?.isDesktop&&Notification.permission!=='denied'&&(!localCallAlertsEnabled(userId)||!alertVersion&&Notification.permission!=='granted')&&
          <button type="button" className="chat-call-sound" onClick={()=>void enableAlerts()}>Enable desktop alerts</button>}
      </div>
    </section></WorkspaceToast>}
    {enabled&&active&&!room&&<WorkspaceToast><section className="chat-call-popup" role="status">
      <span className="chat-call-popup-icon"><Video size={25}/></span><div className="chat-call-popup-copy"><strong>{active.state==='ringing'?'Calling…':'Connecting…'}</strong><p>Waiting for an employee to answer.</p><button type="button" className="chat-call-decline" disabled={busy} onClick={()=>void end()}><PhoneOff size={17}/> Cancel call</button></div>
    </section></WorkspaceToast>}
    {enabled&&room&&<CallRoom key={room.id} meeting={room} userId={userId} initialVideo onLeave={()=>void end()}/>}
    {error&&<WorkspaceToast><section className="chat-call-popup chat-call-error-popup" role="alert"><div className="chat-call-popup-copy"><strong>Video call</strong><p>{error}</p></div><button type="button" className="icon-button" aria-label="Dismiss call error" onClick={()=>setError('')}><X size={18}/></button></section></WorkspaceToast>}
  </Context.Provider>;
}
