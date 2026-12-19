import {useCallback,useEffect,useRef,useState} from 'react';

export type CallRingtone='bell'|'melody'|'digital'|'custom'|'classic'|'chime'|'pulse';
export const callRingtoneKey=(userId:string)=>`teamworkspace:call-ringtone:${userId}`;
export const callRingtones:Array<{value:CallRingtone;label:string;description:string}>= [
  {value:'bell',label:'Bell',description:'Familiar notification bell'},
  {value:'melody',label:'Melody',description:'Gentle ascending notes'},
  {value:'digital',label:'Digital',description:'Crisp electronic ring'},
];
export function getCallRingtone(userId:string):CallRingtone{
  try{const value=localStorage.getItem(callRingtoneKey(userId));if(value==='custom'||value==='bell'||value==='melody'||value==='digital')return value; if(value==='classic'||value==='chime'||value==='pulse')return 'bell';}catch{}
  return 'bell';
}

function ringtoneDb():Promise<IDBDatabase>{
  return new Promise((resolve,reject)=>{
    const request=indexedDB.open('teamworkspace-ringtones',1);
    request.onupgradeneeded=()=>request.result.createObjectStore('tones');
    request.onsuccess=()=>resolve(request.result);
    request.onerror=()=>reject(request.error);
  });
}
export async function readCustomRingtone(userId:string):Promise<File|undefined>{
  const db=await ringtoneDb();
  try{return await new Promise((resolve,reject)=>{
    const request=db.transaction('tones','readonly').objectStore('tones').get(userId);
    request.onsuccess=()=>resolve(request.result as File|undefined);
    request.onerror=()=>reject(request.error);
  });}finally{db.close();}
}
export async function saveCustomRingtone(userId:string,file:File):Promise<void>{
  const db=await ringtoneDb();
  try{await new Promise<void>((resolve,reject)=>{
    const transaction=db.transaction('tones','readwrite');
    transaction.objectStore('tones').put(file,userId);
    transaction.oncomplete=()=>resolve();
    transaction.onerror=()=>reject(transaction.error);
    transaction.onabort=()=>reject(transaction.error);
  });}finally{db.close();}
}

function ringSamples(rate:number,outgoing:boolean,tone:CallRingtone):Float32Array<ArrayBuffer>{
  const seconds=outgoing?3:2.2;
  const samples=new Float32Array(Math.ceil(rate*seconds));
  for(let i=0;i<samples.length;i++){
    const t=i/rate;
    if(outgoing){
      if(t>=1)break;
      const envelope=Math.min(1,t/.04,(1-t)/.08);
      samples[i]=.08*envelope*(Math.sin(2*Math.PI*440*t)+Math.sin(2*Math.PI*480*t));
      continue;
    }
    const notes=tone==='bell'?[880,1174.66]:tone==='melody'?[523.25,659.25,783.99]:[740,740,988];
    const spacing=tone==='bell'?0.34:tone==='melody'?0.24:0.20;
    const duration=tone==='bell'?0.85:tone==='melody'?0.36:0.14;
    for(let n=0;n<notes.length;n++){
      const dt=t-n*spacing;
      if(dt<0||dt>=duration)continue;
      const f=notes[n],attack=Math.min(1,dt/.008);
      const envelope=attack*Math.exp(-dt*(tone==='bell'?5:8))*Math.min(1,(duration-dt)/.035);
      const wave=Math.sin(2*Math.PI*f*dt)+.38*Math.sin(2*Math.PI*f*2*dt)+(tone==='bell'?0.2*Math.sin(2*Math.PI*f*3.01*dt):0);
      samples[i]+=.20*envelope*wave;
    }
  }
  return samples;
}
export function makeRingBuffer(context:AudioContext,outgoing:boolean,tone:CallRingtone):AudioBuffer{
  const samples=ringSamples(context.sampleRate,outgoing,tone);
  const buffer=context.createBuffer(1,samples.length,context.sampleRate);
  buffer.copyToChannel(samples,0);
  return buffer;
}
// A WAV fallback lets the media element play the selected preset when Web Audio is unavailable.
function presetUrl(tone:CallRingtone):string{
  const rate=22050,samples=ringSamples(rate,false,tone);
  const bytes=new ArrayBuffer(44+samples.length*2),view=new DataView(bytes);
  const write=(offset:number,text:string)=>{for(let i=0;i<text.length;i++)view.setUint8(offset+i,text.charCodeAt(i));};
  write(0,'RIFF');view.setUint32(4,36+samples.length*2,true);write(8,'WAVE');write(12,'fmt ');
  view.setUint32(16,16,true);view.setUint16(20,1,true);view.setUint16(22,1,true);
  view.setUint32(24,rate,true);view.setUint32(28,rate*2,true);view.setUint16(32,2,true);view.setUint16(34,16,true);
  write(36,'data');view.setUint32(40,samples.length*2,true);
  for(let i=0;i<samples.length;i++)view.setInt16(44+i*2,Math.max(-1,Math.min(1,samples[i]))*32767,true);
  return URL.createObjectURL(new Blob([bytes],{type:'audio/wav'}));
}

export function useCallRingtone(callId:string|undefined,userId:string,enabled:boolean,outgoing=false){
  const context=useRef<AudioContext|null>(null),media=useRef<HTMLAudioElement|null>(null);
  const mediaPlaying=useRef(false),priming=useRef(false),testSource=useRef<AudioBufferSourceNode|null>(null);
  const testTimer=useRef<number|undefined>(undefined);
  const [ringTone,setRingTone]=useState<CallRingtone>(()=>getCallRingtone(userId));
  const [webReady,setWebReady]=useState(false),[mediaReady,setMediaReady]=useState(false);
  const [toneRevision,setToneRevision]=useState(0);
  const [customFile,setCustomFile]=useState<File|undefined>();
  const [customBuffer,setCustomBuffer]=useState<AudioBuffer|undefined>();
  const stopTest=useCallback(()=>{
    if(testTimer.current!==undefined){window.clearTimeout(testTimer.current);testTimer.current=undefined;mediaPlaying.current=false;media.current?.pause();}
    if(testSource.current){try{testSource.current.stop();}catch{}testSource.current.disconnect();testSource.current=null;}
  },[]);
  useEffect(()=>{
    setRingTone(getCallRingtone(userId));
    const update=()=>{setRingTone(getCallRingtone(userId));setToneRevision(n=>n+1);};
    window.addEventListener('teamworkspace:ringtone-changed',update);
    return()=>window.removeEventListener('teamworkspace:ringtone-changed',update);
  },[userId]);
  const unlockSound=useCallback(async()=>{
    // Prime the same media element during the gesture for browsers that suspend Web Audio in background windows.
    const audio=media.current;
    if(audio&&!mediaPlaying.current&&!priming.current){
      priming.current=true;
      try{
        void audio.play().then(()=>{
          if(!mediaPlaying.current){audio.pause();audio.currentTime=0;}
          setMediaReady(true);
        }).catch(()=>setMediaReady(false)).finally(()=>{priming.current=false;});
      }catch{priming.current=false;}
    }
    try{
      const AudioContextClass=window.AudioContext||
        (window as typeof window&{webkitAudioContext?:typeof AudioContext}).webkitAudioContext;
      if(!AudioContextClass)return;
      let ctx=context.current;
      if(!ctx||ctx.state==='closed'){
        ctx=new AudioContextClass();context.current=ctx;
        const current=ctx;
        ctx.onstatechange=()=>{if(context.current===current)setWebReady(current.state==='running');};
      }
      if(ctx.state!=='running')await ctx.resume();
      if(context.current===ctx)setWebReady(ctx.state==='running');
    }catch{/* Browser audio permissions can require a gesture. */}
  },[]);

  useEffect(()=>{
    if(typeof Audio!=='undefined'){
      const audio=new Audio('/call-ringtone.wav');audio.preload='auto';audio.loop=true;media.current=audio;
    }
    const gesture=()=>{if(context.current?.state!=='running')void unlockSound();};
    const resume=()=>{if(window.teamWorkspaceDesktop?.isDesktop||navigator.userActivation?.hasBeenActive)gesture();};
    window.addEventListener('pointerdown',gesture,true);
    window.addEventListener('keydown',gesture,true);
    window.addEventListener('touchend',gesture,true);
    window.addEventListener('focus',resume);
    document.addEventListener('visibilitychange',resume);
    if(window.teamWorkspaceDesktop?.isDesktop||navigator.userActivation?.hasBeenActive)gesture();
    return()=>{
      window.removeEventListener('pointerdown',gesture,true);
      window.removeEventListener('keydown',gesture,true);
      window.removeEventListener('touchend',gesture,true);
      window.removeEventListener('focus',resume);
      document.removeEventListener('visibilitychange',resume);
      stopTest();
      const audio=media.current;media.current=null;
      if(audio){audio.pause();audio.removeAttribute('src');audio.load();}
      const ctx=context.current;context.current=null;
      if(ctx){ctx.onstatechange=null;void ctx.close().catch(()=>{});}
    };
  },[unlockSound,stopTest]);

  useEffect(()=>{
    let live=true,url:string|undefined;
    setCustomFile(undefined);setCustomBuffer(undefined);
    const audio=media.current;
    if(!audio)return;
    if(ringTone==='custom'){
      void readCustomRingtone(userId).then(file=>{
        if(!live||!file)return;
        url=URL.createObjectURL(file);audio.src=url;audio.load();setCustomFile(file);
      }).catch(()=>{});
    }else{
      url=presetUrl(ringTone);audio.src=url;audio.load();
    }
    return ()=>{
      live=false;
      if(url){audio.pause();audio.src='/call-ringtone.wav';audio.load();URL.revokeObjectURL(url);}
    };
  },[ringTone,userId,toneRevision]);
  useEffect(()=>{
    let live=true;
    const ctx=context.current;
    if(!customFile||!ctx||!webReady)return;
    void customFile.arrayBuffer().then(bytes=>ctx.decodeAudioData(bytes)).then(buffer=>{
      if(live)setCustomBuffer(buffer);
    }).catch(()=>{});
    return()=>{live=false;};
  },[customFile,webReady]);

  const testSound=useCallback(async()=>{
    stopTest();
    await unlockSound();
    const ctx=context.current;
    if(ctx?.state==='running'&&(ringTone!=='custom'||customBuffer)){
      const source=ctx.createBufferSource();source.buffer=ringTone==='custom'?customBuffer!:makeRingBuffer(ctx,false,ringTone);source.loop=true;
      source.connect(ctx.destination);testSource.current=source;
      source.onended=()=>{source.disconnect();if(testSource.current===source)testSource.current=null;};
      source.start();source.stop(ctx.currentTime+4.4);
    }else if(media.current&&(ringTone!=='custom'||customFile)){
      const audio=media.current;mediaPlaying.current=true;audio.currentTime=0;
      try{
        await audio.play();
        testTimer.current=window.setTimeout(()=>{mediaPlaying.current=false;audio.pause();audio.currentTime=0;testTimer.current=undefined;},4400);
      }catch{mediaPlaying.current=false;}
    }
  },[ringTone,customBuffer,customFile,stopTest,unlockSound]);

  useEffect(()=>{
    if(!enabled||!callId)return;
    stopTest();
    const ctx=context.current,audio=media.current;
    const useWeb=webReady&&ctx?.state==='running'&&(outgoing||ringTone!=='custom'||!!customBuffer);
    const useMedia=!outgoing&&!useWeb&&mediaReady&&!!audio&&(ringTone!=='custom'||!!customFile);
    if(!useWeb&&!useMedia){
      if(window.teamWorkspaceDesktop?.isDesktop||navigator.userActivation?.hasBeenActive)void unlockSound();
      return;
    }
    let stopped=false,source:AudioBufferSourceNode|null=null,release:(()=>void)|undefined;
    const controller=new AbortController();
    const play=()=>{
      if(stopped)return;
      if(useWeb&&ctx?.state==='running'){
        source=ctx.createBufferSource();source.buffer=!outgoing&&ringTone==='custom'?customBuffer!:makeRingBuffer(ctx,outgoing,ringTone);source.loop=true;
        source.connect(ctx.destination);source.start();
      }else if(useMedia&&audio){
        mediaPlaying.current=true;audio.currentTime=0;
        void audio.play().catch(()=>{mediaPlaying.current=false;setMediaReady(false);release?.();});
      }
    };
    const stop=()=>{
      if(source){try{source.stop();}catch{}source.disconnect();source=null;}
      if(useMedia&&audio&&mediaPlaying.current){mediaPlaying.current=false;audio.pause();audio.currentTime=0;}
    };
    if(navigator.locks){
      void navigator.locks.request('teamworkspace:ring:'+userId+':'+callId,{signal:controller.signal},async()=>{
        if(stopped)return;
        play();
        await new Promise<void>(resolve=>{release=resolve;});
        stop();
      }).catch(()=>{if(!stopped)play();});
    }else play();
    return()=>{stopped=true;controller.abort();stop();release?.();};
  },[callId,userId,enabled,webReady,mediaReady,unlockSound,outgoing,stopTest,ringTone,customBuffer,customFile]);

  return {soundReady:webReady||(!outgoing&&mediaReady),unlockSound,testSound};
}
