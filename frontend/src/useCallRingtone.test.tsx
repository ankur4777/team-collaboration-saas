import {act,fireEvent,renderHook,waitFor,cleanup} from '@testing-library/react';
import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {useCallRingtone} from './useCallRingtone';

const sources:{start:ReturnType<typeof vi.fn>;stop:ReturnType<typeof vi.fn>;loop:boolean}[]=[];
class TestAudioContext{
  sampleRate=8000;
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
beforeEach(()=>{sources.length=0;vi.stubGlobal('AudioContext',TestAudioContext);});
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
  it('does not ring when disabled',async()=>{
    renderHook(()=>useCallRingtone('call-1','user',false));
    await act(async()=>{fireEvent.pointerDown(window);});
    expect(sources).toHaveLength(0);
  });
});
