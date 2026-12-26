import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {showDesktopAlert} from './desktopAlerts';

beforeEach(()=>{
  vi.spyOn(document,'hasFocus').mockReturnValue(false);
});
afterEach(()=>{vi.unstubAllGlobals();vi.restoreAllMocks();delete window.teamWorkspaceDesktop;});
describe('Background desktop alert delivery',()=>{
  it('uses the native desktop bridge without browser permission',async()=>{
    const native=vi.fn().mockResolvedValue(true);
    window.teamWorkspaceDesktop={isDesktop:true,showWorkspaceAlert:native} as typeof window.teamWorkspaceDesktop;
    vi.stubGlobal('Notification',undefined);
    expect(await showDesktopAlert('New message')).toBe(true);
    expect(native).toHaveBeenCalledWith('New message');
  });
  it('uses the active service worker and distinct tags for consecutive alerts',async()=>{
    const showNotification=vi.fn().mockResolvedValue(undefined);
    const previous=Object.getOwnPropertyDescriptor(navigator,'serviceWorker');
    Object.defineProperty(navigator,'serviceWorker',{configurable:true,value:{getRegistration:vi.fn().mockResolvedValue({active:{},showNotification})}});
    vi.stubGlobal('Notification',{permission:'granted'});
    try{
      expect(await showDesktopAlert('New message')).toBe(true);
      expect(await showDesktopAlert('New meeting')).toBe(true);
      expect(showNotification).toHaveBeenCalledTimes(2);
      expect(showNotification.mock.calls[0][1].tag).not.toBe(showNotification.mock.calls[1][1].tag);
    }finally{
      if(previous)Object.defineProperty(navigator,'serviceWorker',previous);
      else Reflect.deleteProperty(navigator,'serviceWorker');
    }
  });
  it('does not show a system alert in the foreground or after a workspace changes',async()=>{
    const native=vi.fn().mockResolvedValue(true);
    window.teamWorkspaceDesktop={isDesktop:true,showWorkspaceAlert:native} as typeof window.teamWorkspaceDesktop;
    vi.mocked(document.hasFocus).mockReturnValue(true);
    vi.spyOn(document,'hidden','get').mockReturnValue(false);
    expect(await showDesktopAlert('New message')).toBe(false);
    expect(await showDesktopAlert('New meeting',()=>false)).toBe(false);
    expect(native).not.toHaveBeenCalled();
  });
});
