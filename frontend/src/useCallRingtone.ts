import {useCallback,useEffect,useRef,useState} from 'react';

// A looping audio buffer keeps ringing even when background timers are throttled.
function makeRingBuffer(context:AudioContext,outgoing:boolean):AudioBuffer{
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
    const offset=t<.32?t:t>=.4&&t<.72?t-.4:-1;
    if(offset<0)continue;
    const envelope=Math.min(1,offset/.025,Math.max(0,(.32-offset)/.065));
    const frequency=t<.32?520:660;
    samples[i]=.12*envelope*(Math.sin(2*Math.PI*frequency*offset)+.18*Math.sin(4*Math.PI*frequency*offset));
  }
  return buffer;
}

export function useCallRingtone(callId:string|undefined,userId:string,enabled:boolean,outgoing=false){
  const context=useRef<AudioContext|null>(null);
  const [soundReady,setSoundReady]=useState(false);
  const unlockSound=useCallback(async()=>{
    try{
      const AudioContextClass=window.AudioContext||
        (window as typeof window&{webkitAudioContext?:typeof AudioContext}).webkitAudioContext;
      if(!AudioContextClass)return;
      let ctx=context.current;
      if(!ctx||ctx.state==='closed'){
        ctx=new AudioContextClass();context.current=ctx;
        const current=ctx;
        ctx.onstatechange=()=>{if(context.current===current)setSoundReady(current.state==='running');};
      }
      if(ctx.state!=='running')await ctx.resume();
      if(context.current===ctx)setSoundReady(ctx.state==='running');
    }catch{/* Browsers can require a user gesture before allowing sound. */}
  },[]);

  useEffect(()=>{
    const gesture=()=>{if(context.current?.state!=='running')void unlockSound();};
    const resume=()=>{
      if(!document.hidden&&navigator.userActivation?.hasBeenActive)gesture();
    };
    window.addEventListener('pointerdown',gesture,true);
    window.addEventListener('keydown',gesture,true);
    window.addEventListener('touchend',gesture,true);
    window.addEventListener('focus',resume);
    document.addEventListener('visibilitychange',resume);
    if(navigator.userActivation?.hasBeenActive)gesture();
    return()=>{
      window.removeEventListener('pointerdown',gesture,true);
      window.removeEventListener('keydown',gesture,true);
      window.removeEventListener('touchend',gesture,true);
      window.removeEventListener('focus',resume);
      document.removeEventListener('visibilitychange',resume);
      const ctx=context.current;context.current=null;
      if(ctx){ctx.onstatechange=null;void ctx.close().catch(()=>{});}
    };
  },[unlockSound]);

  useEffect(()=>{
    if(!enabled||!callId)return;
    const ctx=context.current;
    if(!soundReady||!ctx||ctx.state!=='running'){
      if(navigator.userActivation?.hasBeenActive)void unlockSound();
      return;
    }
    let stopped=false,source:AudioBufferSourceNode|null=null,release:(()=>void)|undefined;
    const controller=new AbortController();
    const play=()=>{
      if(stopped||ctx.state!=='running')return;
      source=ctx.createBufferSource();source.buffer=makeRingBuffer(ctx,outgoing);source.loop=true;
      source.connect(ctx.destination);source.start();
    };
    const stop=()=>{
      if(source){try{source.stop();}catch{/* Already stopped. */}source.disconnect();source=null;}
    };
    // Only one same-origin tab rings for a given call. Other tabs wait in case
    // the playing tab closes while the call is still ringing.
    if(navigator.locks){
      void navigator.locks.request('teamworkspace:ring:'+userId+':'+callId,{signal:controller.signal},async()=>{
        if(stopped)return;
        play();
        await new Promise<void>(resolve=>{release=resolve;});
        stop();
      }).catch(()=>{if(!stopped){play();}});
    }else play();
    return()=>{stopped=true;controller.abort();stop();release?.();};
  },[callId,userId,enabled,soundReady,unlockSound,outgoing]);

  return {soundReady,unlockSound};
}
