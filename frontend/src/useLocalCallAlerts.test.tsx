import {renderHook,waitFor,cleanup,fireEvent} from '@testing-library/react';
import {afterEach,describe,expect,it,vi} from 'vitest';
import {callAlertKey,useLocalCallAlerts} from './useLocalCallAlerts';

const close=vi.fn();
const notification=vi.fn();
class TestNotification{
  static permission='granted';
  close=close;
  onclick:((event:Event)=>void)|null=null;
  constructor(title:string,options:NotificationOptions){notification(title,options);}
}
afterEach(()=>{cleanup();localStorage.clear();vi.restoreAllMocks();vi.unstubAllGlobals();vi.clearAllMocks();});
describe('desktop call alerts',()=>{
  it('shows an opted-in alert when the window is unfocused and closes it when the call ends',async()=>{
    localStorage.setItem(callAlertKey('user'),'true');
    vi.stubGlobal('Notification',TestNotification);
    vi.stubGlobal('fetch',vi.fn(async()=>({ok:true,json:async()=>({subscribed:false})})));
    vi.spyOn(document,'hasFocus').mockReturnValue(false);
    const {rerender}=renderHook(({id})=>useLocalCallAlerts(id,'user',true),{initialProps:{id:'call' as string|undefined}});
    await waitFor(()=>expect(notification).toHaveBeenCalledOnce());
    rerender({id:undefined});
    expect(close).toHaveBeenCalled();
  });
  it('does not show alerts without opt-in',async()=>{
    vi.stubGlobal('Notification',TestNotification);
    vi.spyOn(document,'hasFocus').mockReturnValue(false);
    renderHook(()=>useLocalCallAlerts('call','user',true));
    expect(notification).not.toHaveBeenCalled();
  });
  it('shows the call alert when the workspace window loses focus',async()=>{
    localStorage.setItem(callAlertKey('user'),'true');
    vi.stubGlobal('Notification',TestNotification);
    let focused=true;
    vi.spyOn(document,'hasFocus').mockImplementation(()=>focused);
    renderHook(()=>useLocalCallAlerts('call','user',true,'Arjun'));
    expect(notification).not.toHaveBeenCalled();
    focused=false;
    fireEvent(window,new Event('blur'));
    await waitFor(()=>expect(notification).toHaveBeenCalledWith('Arjun',expect.objectContaining({body:'Incoming video call'})));
  });
});
