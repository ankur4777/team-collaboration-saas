import {act,fireEvent,renderHook,waitFor,cleanup} from '@testing-library/react';
import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {useCallRingtone} from './useCallRingtone';

const sources:{start:ReturnType<typeof vi.fn>;stop:ReturnType<typeof vi.fn>;loop:boolean}[]=[];
const mediaPlayers:TestMedia[]=[];
class TestMedia{
  preload='';loop=false;currentTime=0;
  play=vi.fn(async()=>{});
  pause=vi.fn();
  removeAttribute=vi.fn();
  load=vi.fn();
  constructor(){mediaPlayers.push(this);}
}
class TestAudioContext{
  sampleRate=8000;
  currentTime=0;
  state='suspended';
  destination={};
  onstatechange:(()=>void)|null=null;
  async resume(){this.state='running';this.onstatechange?.();}
  async close(){this.state='closed';}
  createBuffer(_channels:number,length:number){const data=new Float32Array(length);return {getChannelData:()=>data};}
  createBufferSource(){
    const source={buffer:null,loop:false,connect:vi.fn(),disconnect:vi.fn(),start:vi.fn(),stop:vi.fn()};
    sources.push(source);return source;
  }
}
beforeEach(()=>{sources.length=0;mediaPlayers.length=0;vi.stubGlobal('Audio',TestMedia);vi.stubGlobal('AudioContext',TestAudioContext);});
afterEach(()=>{cleanup();vi.unstubAllGlobals();});
describe('call ringtone',()=>{
  it('rings after a gesture and stops when the call ends',async()=>{
    const {rerender}=renderHook(({id})=>useCallRingtone(id,'user',true),{initialProps:{id:'call-1' as string|undefined}});
    expect(sources).toHaveLength(0);
    await act(async()=>{fireEvent.pointerDown(window);});
    await waitFor(()=>expect(sources[0]?.start).toHaveBeenCalledOnce());
    expect(sources[0].loop).toBe(true);
    rerender({id:undefined});
    expect(sources[0].stop).toHaveBeenCalledOnce();
  });
  it('uses the media player when Web Audio cannot resume',async()=>{
    class SuspendedContext extends TestAudioContext{async resume(){throw Error('blocked');}}
    vi.stubGlobal('AudioContext',SuspendedContext);
    const {rerender}=renderHook(({id})=>useCallRingtone(id,'user',true),{initialProps:{id:'call-1' as string|undefined}});
    await act(async()=>{fireEvent.pointerDown(window);});
    await waitFor(()=>expect(mediaPlayers[0]?.play).toHaveBeenCalledTimes(2));
    expect(mediaPlayers[0].loop).toBe(true);
    rerender({id:undefined});
    expect(mediaPlayers[0].pause).toHaveBeenCalled();
  });
  it('starts without a browser gesture in the desktop app',async()=>{
    vi.stubGlobal('teamWorkspaceDesktop',{isDesktop:true});
    renderHook(()=>useCallRingtone('call-1','user',true));
    await waitFor(()=>expect(sources[0]?.start).toHaveBeenCalledOnce());
  });
  it('does not ring when disabled',async()=>{
    renderHook(()=>useCallRingtone('call-1','user',false));
    await act(async()=>{fireEvent.pointerDown(window);});
    expect(sources).toHaveLength(0);
  });
});
