import {afterEach,describe,expect,it,vi} from 'vitest';
import {cleanup,render} from '@testing-library/react';
import {ANDROID_BACK_EVENT,registerAndroidBack,useAndroidBack} from './useAndroidBack';
const back=()=>!window.dispatchEvent(new Event(ANDROID_BACK_EVENT,{cancelable:true}));
afterEach(()=>{cleanup();vi.restoreAllMocks();});
describe('Android back navigation',()=>{
  it('prioritizes child screens before module fallback and releases handlers',()=>{
    const root=vi.fn(()=>true),child=vi.fn(()=>true);
    const removeRoot=registerAndroidBack(0,root),removeChild=registerAndroidBack(20,child);
    try{expect(back()).toBe(true);expect(child).toHaveBeenCalledOnce();expect(root).not.toHaveBeenCalled();child.mockReturnValue(false);expect(back()).toBe(true);expect(root).toHaveBeenCalledOnce();}
    finally{removeChild();removeRoot();}
    expect(back()).toBe(false);
  });
  it('uses the latest component state and unregisters on unmount',()=>{
    const handler=vi.fn(()=>false);
    function Screen({active}:{active:boolean}){useAndroidBack(20,()=>active?true:handler());return null;}
    const ui=render(<Screen active/>);expect(back()).toBe(true);
    ui.rerender(<Screen active={false}/>);expect(back()).toBe(false);expect(handler).toHaveBeenCalledOnce();
    ui.unmount();expect(back()).toBe(false);expect(handler).toHaveBeenCalledOnce();
  });
  it('keeps the active call from navigating or exiting',()=>{
    const root=vi.fn(()=>true),remove=registerAndroidBack(0,root);
    const ui=render(<div className="call-room"/>);
    const room=ui.container.firstElementChild!;
    vi.spyOn(room,'getClientRects').mockReturnValue({length:1} as DOMRectList);
    try{expect(back()).toBe(true);expect(root).not.toHaveBeenCalled();}finally{remove();}
  });
});
