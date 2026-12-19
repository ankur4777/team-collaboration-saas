import {useEffect,useRef,useState} from 'react';
import {Mic,Square,Trash2} from 'lucide-react';

import {nativeRecorderSupported,inlineNativeRecorderSupported,nativeVoiceAction as nativeAction} from './androidVoice';

function microphoneError(reason:unknown){
  const name=reason instanceof Error?reason.name:'',message=reason instanceof Error?reason.message:'';
  if(name==='NotAllowedError'||name==='PermissionDeniedError')return 'Allow microphone access in phone or browser settings and try again.';
  if(name==='NotReadableError'||name==='AbortError'||/could not start audio source/i.test(message))return 'Microphone unavailable. Close other calls or recording apps, check microphone permission and retry.';
  if(name==='NotFoundError')return 'No microphone detected.';
  return message||'Microphone access was denied.';
}

export default function VoiceNoteRecorder({disabled=false,onReady,onRecordingChange}:{disabled?:boolean;onReady:(file:File)=>void;onRecordingChange?:(active:boolean)=>void}){
  const [recording,setRecording]=useState(false),[starting,setStarting]=useState(false),[seconds,setSeconds]=useState(0),[error,setError]=useState('');
  const nativeRequest=useRef<string|null>(null);
  const inlineNative=inlineNativeRecorderSupported();
  const [levels,setLevels]=useState<number[]>(()=>Array(16).fill(0));
  const [finishing,setFinishing]=useState(false);
  const nativeTimer=useRef<ReturnType<typeof setTimeout>|undefined>(undefined);
  const nativeCallbacks=useRef({onReady,onRecordingChange});nativeCallbacks.current={onReady,onRecordingChange};
  useEffect(()=>{
    if(!nativeRecorderSupported())return;
    const receive=(event:Event)=>{
      const result=(event as CustomEvent<{id:string;state:string;data?:string;error?:string;level?:number}>).detail;
      if(!result||!nativeRequest.current||result.id!==nativeRequest.current)return;
      if(result.state==='started'){
        clearTimeout(nativeTimer.current);startingRef.current=false;setStarting(false);setSeconds(0);setRecording(true);setLevels(Array(16).fill(0));return;
      }
      if(result.state==='level'){
        if(typeof result.level==='number'&&Number.isFinite(result.level))setLevels(old=>[...old.slice(1),Math.max(0,Math.min(1,result.level!))]);
        return;
      }
      clearTimeout(nativeTimer.current);nativeRequest.current=null;startingRef.current=false;setStarting(false);setRecording(false);setFinishing(false);nativeCallbacks.current.onRecordingChange?.(false);
      if(result.state==='error'){setError(result.error||'Voice recording failed.');return;}
      if(result.state!=='ready'||!result.data)return;
      try{const raw=atob(result.data);if(!raw.length||raw.length>5*1024*1024)throw new Error('Invalid recording size');const bytes=Uint8Array.from(raw,c=>c.charCodeAt(0));nativeCallbacks.current.onReady(new File([bytes],`Voice note ${new Date().toISOString().replace(/[:.]/g,'-')}.m4a`,{type:'audio/mp4'}));}catch{setError('Could not prepare the voice note. Try again.');}
    };
    window.addEventListener('teamworkspace:android-voice',receive);
    return()=>{clearTimeout(nativeTimer.current);window.removeEventListener('teamworkspace:android-voice',receive);const id=nativeRequest.current;nativeRequest.current=null;if(id)nativeAction(id,'cancel');};
  },[]);
  const recorder=useRef<MediaRecorder|null>(null),stream=useRef<MediaStream|null>(null),cancelled=useRef(false),alive=useRef(true),startingRef=useRef(false);
  useEffect(()=>{alive.current=true;return()=>{alive.current=false;cancelled.current=true;if(recorder.current?.state==='recording')recorder.current.stop();stream.current?.getTracks().forEach(track=>track.stop());};},[]);
  useEffect(()=>{if(!recording)return;const timer=setInterval(()=>setSeconds(value=>value+1),1000);return()=>clearInterval(timer);},[recording]);
  useEffect(()=>{if(seconds>=120&&recording)recorder.current?.stop();},[seconds,recording]);
  function nativeTimeout(id:string,delay:number){
    clearTimeout(nativeTimer.current);nativeTimer.current=setTimeout(()=>{if(nativeRequest.current!==id)return;nativeRequest.current=null;startingRef.current=false;setStarting(false);setRecording(false);setFinishing(false);nativeCallbacks.current.onRecordingChange?.(false);try{nativeAction(id,'cancel');}catch{}setError('Voice recorder did not respond. Try again.');},delay);
  }
  function finishNative(action:'stop'|'cancel'){
    const id=nativeRequest.current;if(!id||finishing)return;setFinishing(true);nativeTimeout(id,15000);
    try{nativeAction(id,action);}catch{clearTimeout(nativeTimer.current);setFinishing(false);setError('Could not control the recorder. Try again.');}
  }
  async function start(){
    if(startingRef.current||disabled)return;startingRef.current=true;setStarting(true);setError('');cancelled.current=false;
    if(nativeRecorderSupported()){
      try{const id=crypto.randomUUID();nativeRequest.current=id;onRecordingChange?.(true);nativeAction(id,'start');if(inlineNative)nativeTimeout(id,90000);}catch{nativeRequest.current=null;startingRef.current=false;setStarting(false);onRecordingChange?.(false);setError('Could not open native recorder. Try again.');}
      return;
    }
    try{
      if(!navigator.mediaDevices?.getUserMedia||typeof MediaRecorder==='undefined')throw new Error('Voice recording needs microphone access in a supported browser on HTTPS or localhost.');
      const microphone=await navigator.mediaDevices.getUserMedia({audio:true});
      if(!alive.current||cancelled.current){microphone.getTracks().forEach(track=>track.stop());return;}
      stream.current=microphone;
      const mime=['audio/webm;codecs=opus','audio/ogg;codecs=opus','audio/mp4'].find(kind=>MediaRecorder.isTypeSupported(kind));
      if(!mime)throw new Error('This browser cannot record a supported voice-note format.');
      const current=new MediaRecorder(microphone,{mimeType:mime,audioBitsPerSecond:64000}),chunks:BlobPart[]=[];
      recorder.current=current;
      current.ondataavailable=event=>{if(event.data.size)chunks.push(event.data);};
      current.onerror=()=>{cancelled.current=true;if(current.state==='recording')current.stop();microphone.getTracks().forEach(track=>track.stop());if(alive.current){setRecording(false);onRecordingChange?.(false);setError('Recording failed. Please try again.');}};
      current.onstop=()=>{
        microphone.getTracks().forEach(track=>track.stop());stream.current=null;recorder.current=null;
        if(alive.current){setRecording(false);onRecordingChange?.(false);}
        if(!alive.current||cancelled.current)return;
        const type=mime.split(';')[0],extension=type==='audio/mp4'?'m4a':type==='audio/ogg'?'ogg':'webm';
        const blob=new Blob(chunks,{type});
        if(!blob.size||blob.size>5*1024*1024){setError('The voice note must be nonempty and under 5 MB.');return;}
        onReady(new File([blob],`Voice note ${new Date().toISOString().replace(/[:.]/g,'-')}.${extension}`,{type}));
      };
      current.start();setSeconds(0);setRecording(true);onRecordingChange?.(true);
    }catch(reason){stream.current?.getTracks().forEach(track=>track.stop());stream.current=null;if(alive.current)setError(microphoneError(reason));}
    finally{startingRef.current=false;if(alive.current)setStarting(false);}
  }
  const inlineActive=inlineNative&&(recording||starting||finishing);
  const cancel=()=>{if(nativeRequest.current){finishNative('cancel');return;}cancelled.current=true;recorder.current?.stop();};
  const stop=()=>{if(nativeRequest.current){finishNative('stop');return;}recorder.current?.stop();};
  return <div className={'chat-voice-recorder'+(inlineActive?' chat-inline-voice':'')}>
    {inlineActive?<div className="chat-inline-recording" role="group" aria-label="Recording voice note">
      <button type="button" className="icon-button chat-record-discard" aria-label="Cancel voice recording" title="Discard recording" disabled={finishing} onClick={cancel}><Trash2 size={20}/></button>
      <div className="chat-record-center"><div className="chat-record-status"><i className="chat-record-dot"/><span role="timer">{Math.floor(seconds/60)}:{String(seconds%60).padStart(2,'0')}</span><small>{finishing?'Preparing…':starting?'Starting…':'Recording'}</small></div>
      <div className="chat-record-wave" aria-hidden="true">{levels.map((level,index)=><i key={index} style={{height:5+Math.round(Math.sqrt(level)*25)}}/>)}</div></div>
      <button type="button" className="chat-record-stop" aria-label="Stop and preview voice note" title="Stop and preview" disabled={!recording||finishing} onClick={stop}><Square size={17} fill="currentColor"/></button>
    </div>:recording?<div className="chat-recording-controls" role="group" aria-label="Recording voice note"><button type="button" className="icon-button" aria-label="Cancel voice recording" onClick={cancel}><Trash2 size={18}/></button><span role="timer">{Math.floor(seconds/60)}:{String(seconds%60).padStart(2,'0')}</span><button type="button" className="icon-button" aria-label="Stop and preview voice note" onClick={stop}><Square size={18}/></button></div>:<button type="button" className="icon-button chat-mic-button" aria-label="Record voice note" title="Record voice note" disabled={disabled||starting} onClick={()=>void start()}><Mic size={20}/></button>}
    {error&&<p className="chat-voice-error" role="alert">{error}</p>}
  </div>;
}
