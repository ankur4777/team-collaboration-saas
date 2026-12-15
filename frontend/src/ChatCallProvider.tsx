import {createContext,useContext,useEffect,useRef,useState,type ReactNode} from 'react';
import {Video,PhoneOff,Volume2,X} from 'lucide-react';
import {chatCallsApi,type ChatVideoCall,type MeetingRecord} from './api';
import CallRoom from './CallRoom';
// @ts-expect-error CSS imports are handled by the bundler.
import './ChatCalls.css';

type Controls={start:(id:string)=>Promise<void>;busy:boolean;version:number};
const Context=createContext<Controls|null>(null);
export function useChatCalls(){return useContext(Context);}
const final=(call:ChatVideoCall)=>['completed','declined','missed'].includes(call.state);
const errorText=(e:unknown)=>e instanceof Error?e.message:'Call failed. Please try again.';

export default function ChatCallProvider({enabled,userId,children}:{enabled:boolean;userId:string;children:ReactNode}){
  const [incoming,setIncoming]=useState<ChatVideoCall|null>(null),[active,setActive]=useState<ChatVideoCall|null>(null),[room,setRoom]=useState<MeetingRecord|null>(null);
  const [busy,setBusy]=useState(false),[error,setError]=useState(''),[version,setVersion]=useState(0);
  const [soundReady,setSoundReady]=useState(false);
  const audio=useRef<AudioContext|null>(null),lock=useRef(false),alive=useRef(true);
  const activeId=active?.id;
  async function unlockSound(){
    try{if(!audio.current)audio.current=new AudioContext();await audio.current.resume();if(alive.current)setSoundReady(audio.current.state==='running');}catch{/* Browser may require interaction. */}
  }
  useEffect(()=>{
    alive.current=true;
    const unlock=()=>{if(!audio.current||audio.current.state!=='running')void unlockSound();};
    window.addEventListener('pointerdown',unlock);window.addEventListener('keydown',unlock);
    return()=>{alive.current=false;window.removeEventListener('pointerdown',unlock);window.removeEventListener('keydown',unlock);void audio.current?.close().catch(()=>{});audio.current=null;};
  },[]);
  useEffect(()=>{
    if(!enabled||activeId)return;
    let live=true,inFlight=false;
    async function poll(){
      if(!live||inFlight)return;inFlight=true;
      try{const result=await chatCallsApi.incoming();if(live&&!lock.current)setIncoming(result.results[0]||null);}
      catch{if(live)setIncoming(null);}finally{inFlight=false;}
    }
    void poll();const timer=window.setInterval(()=>void poll(),3000);
    return()=>{live=false;window.clearInterval(timer);};
  },[enabled,activeId]);
  useEffect(()=>{
    if(!incoming?.id||activeId||!soundReady||!enabled)return;
    const nodes=new Set<OscillatorNode>();
    function ring(){
      const ctx=audio.current;if(!ctx||ctx.state!=='running')return;
      const now=ctx.currentTime;
      for(const delay of [0,.35]){
        const tone=ctx.createOscillator(),gain=ctx.createGain();
        tone.type='sine';tone.frequency.value=delay?660:520;
        gain.gain.setValueAtTime(0,now+delay);
        gain.gain.linearRampToValueAtTime(.13,now+delay+.025);
        gain.gain.setValueAtTime(.13,now+delay+.18);
        gain.gain.linearRampToValueAtTime(0,now+delay+.28);
        tone.connect(gain);gain.connect(ctx.destination);nodes.add(tone);
        tone.onended=()=>{nodes.delete(tone);tone.disconnect();gain.disconnect();};
        tone.start(now+delay);tone.stop(now+delay+.3);
      }
    }
    ring();const timer=window.setInterval(ring,2200);
    return()=>{window.clearInterval(timer);nodes.forEach(node=>{try{node.stop();}catch{/* Already ended. */}});nodes.clear();};
  },[incoming?.id,activeId,soundReady,enabled]);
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
  async function start(id:string){
    if(!enabled||lock.current||activeId||incoming)return;
    lock.current=true;setBusy(true);setError('');
    try{const call=await chatCallsApi.start(id);if(alive.current){setActive(call);setVersion(v=>v+1);}}
    catch(e){if(alive.current)setError(errorText(e));}
    finally{lock.current=false;if(alive.current)setBusy(false);}
  }
  async function answer(action:'accept'|'decline'){
    if(!incoming||lock.current)return;
    lock.current=true;setBusy(true);setError('');
    try{
      const call=await chatCallsApi.respond(incoming.id,action);
      if(alive.current){setIncoming(null);if(action==='accept'){setActive(call);if(call.meeting)setRoom(call.meeting);}setVersion(v=>v+1);}
    }catch(e){if(alive.current){setIncoming(null);setError(errorText(e));}}
    finally{lock.current=false;if(alive.current)setBusy(false);}
  }
  async function end(){
    if(!active||lock.current)return;
    lock.current=true;setBusy(true);setError('');
    const id=active.id;setRoom(null);setActive(null);
    try{await chatCallsApi.respond(id,'end');}catch(e){if(alive.current)setError(errorText(e));}
    finally{lock.current=false;if(alive.current){setBusy(false);setVersion(v=>v+1);}}
  }
  return <Context.Provider value={{start,busy:busy||!!active||!!incoming||!enabled,version}}>
    {children}
    {enabled&&incoming&&!active&&<section className="chat-call-popup" role="dialog" aria-label="Incoming video call">
      <span className="chat-call-popup-icon"><Video size={25}/></span>
      <div className="chat-call-popup-copy"><strong>Incoming video call</strong><p>{incoming.caller} is calling you.</p>
      {!soundReady&&<button type="button" className="chat-call-sound" onClick={()=>void unlockSound()}><Volume2 size={15}/> Enable ringtone</button>}
      <div className="chat-call-popup-actions"><button type="button" className="chat-call-decline" disabled={busy} onClick={()=>void answer('decline')}><PhoneOff size={17}/> Decline</button><button type="button" className="chat-call-accept" disabled={busy} onClick={()=>void answer('accept')}><Video size={17}/> Accept</button></div></div>
    </section>}
    {enabled&&active&&!room&&<section className="chat-call-popup" role="status">
      <span className="chat-call-popup-icon"><Video size={25}/></span><div className="chat-call-popup-copy"><strong>{active.state==='ringing'?'Calling…':'Connecting…'}</strong><p>Waiting for an employee to answer.</p><button type="button" className="chat-call-decline" disabled={busy} onClick={()=>void end()}><PhoneOff size={17}/> Cancel call</button></div>
    </section>}
    {enabled&&room&&<CallRoom key={room.id} meeting={room} userId={userId} initialVideo onLeave={()=>void end()}/>}
    {error&&<section className="chat-call-popup chat-call-error-popup" role="alert"><div className="chat-call-popup-copy"><strong>Video call</strong><p>{error}</p></div><button type="button" className="icon-button" aria-label="Dismiss call error" onClick={()=>setError('')}><X size={18}/></button></section>}
  </Context.Provider>;
}
