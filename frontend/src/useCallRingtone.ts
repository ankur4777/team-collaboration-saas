import {useCallback,useEffect,useRef,useState} from 'react';

export type CallRingtone='classic'|'chime'|'pulse';
export const callRingtoneKey=(userId:string)=>`teamworkspace:call-ringtone:${userId}`;
export const callRingtones:Array<{value:CallRingtone;label:string;description:string}>= [
  {value:'classic',label:'Classic',description:'Clear double ring'},
  {value:'chime',label:'Chime',description:'Soft rising tone'},
  {value:'pulse',label:'Pulse',description:'Short attention ring'},
];
export function getCallRingtone(userId:string):CallRingtone{
  try{const value=localStorage.getItem(callRingtoneKey(userId));if(value==='classic'||value==='chime'||value==='pulse')return value;}catch{}
  return 'chime';
}

function makeRingBuffer(context:AudioContext,outgoing:boolean,tone:CallRingtone):AudioBuffer{
  const rate=context.sampleRate,seconds=outgoing?3:2.2;
  const buffer=context.createBuffer(1,Math.ceil(rate*seconds),rate);
  const samples=buffer.getChannelData(0);
  for(let i=0;i<samples.length;i++){
    const t=i/rate;
    if(outgoing){
      if(t>=1)break;
      const envelope=Math.min(1,t/.04,(1-t)/.08);
      samples[i]=.08*envelope*(Math.sin(2*Math.PI*440*t)+Math.sin(2*Math.PI*480*t));
      continue;
    }
    const first=tone==='pulse'?0.18:tone==='chime'?0.22:0.32;
    const gap=tone==='pulse'?0.12:tone==='chime'?0.18:0.08;
    const secondStart=first+gap;
    const offset=t<first?t:t>=secondStart&&t<secondStart+first?t-secondStart:-1;
    if(offset<0)continue;
    const envelope=Math.min(1,offset/.025,Math.max(0,(first-offset)/.065));
    const frequency=tone==='chime'?(t<first?660:880):tone==='pulse'?740:(t<first?520:660);
    samples[i]=.12*envelope*(Math.sin(2*Math.PI*frequency*offset)+.18*Math.sin(4*Math.PI*frequency*offset));
  }
  return buffer;
}

export function useCallRingtone(callId:string|undefined,userId:string,enabled:boolean,outgoing=false){
  const context=useRef<AudioContext|null>(null),media=useRef<HTMLAudioElement|null>(null);
  const mediaPlaying=useRef(false),priming=useRef(false),testSource=useRef<AudioBufferSourceNode|null>(null);
  const testTimer=useRef<number|undefined>(undefined);
  const [ringTone,setRingTone]=useState<CallRingtone>(()=>getCallRingtone(userId));
  const [webReady,setWebReady]=useState(false),[mediaReady,setMediaReady]=useState(false);
  const stopTest=useCallback(()=>{
    if(testTimer.current!==undefined){window.clearTimeout(testTimer.current);testTimer.current=undefined;mediaPlaying.current=false;media.current?.pause();}
    if(testSource.current){try{testSource.current.stop();}catch{}testSource.current.disconnect();testSource.current=null;}
  },[]);
  useEffect(()=>{
    setRingTone(getCallRingtone(userId));
    const update=()=>setRingTone(getCallRingtone(userId));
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

  const testSound=useCallback(async()=>{
    stopTest();
    await unlockSound();
    const ctx=context.current;
    if(ctx?.state==='running'){
      const source=ctx.createBufferSource();source.buffer=makeRingBuffer(ctx,false,ringTone);source.loop=true;
      source.connect(ctx.destination);testSource.current=source;
      source.onended=()=>{source.disconnect();if(testSource.current===source)testSource.current=null;};
      source.start();source.stop(ctx.currentTime+4.4);
    }else if(media.current){
      const audio=media.current;mediaPlaying.current=true;audio.currentTime=0;
      try{
        await audio.play();
        testTimer.current=window.setTimeout(()=>{mediaPlaying.current=false;audio.pause();audio.currentTime=0;testTimer.current=undefined;},4400);
      }catch{mediaPlaying.current=false;}
    }
  },[ringTone,stopTest,unlockSound]);

  useEffect(()=>{
    if(!enabled||!callId)return;
    stopTest();
    const ctx=context.current,audio=media.current;
    const useWeb=webReady&&ctx?.state==='running';
    const useMedia=!outgoing&&!useWeb&&mediaReady&&!!audio;
    if(!useWeb&&!useMedia){
      if(window.teamWorkspaceDesktop?.isDesktop||navigator.userActivation?.hasBeenActive)void unlockSound();
      return;
    }
    let stopped=false,source:AudioBufferSourceNode|null=null,release:(()=>void)|undefined;
    const controller=new AbortController();
    const play=()=>{
      if(stopped)return;
      if(useWeb&&ctx?.state==='running'){
        source=ctx.createBufferSource();source.buffer=makeRingBuffer(ctx,outgoing,ringTone);source.loop=true;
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
  },[callId,userId,enabled,webReady,mediaReady,unlockSound,outgoing,stopTest,ringTone]);

  return {soundReady:webReady||(!outgoing&&mediaReady),unlockSound,testSound};
}
