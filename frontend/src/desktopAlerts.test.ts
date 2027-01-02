import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {desktopAlertBatches,desktopAlertIcons,showDesktopAlert,type DesktopAlertKind} from './desktopAlerts';

beforeEach(()=>{
  vi.spyOn(document,'hasFocus').mockReturnValue(false);
});
afterEach(()=>{vi.unstubAllGlobals();vi.restoreAllMocks();delete window.teamWorkspaceDesktop;});
describe('Background desktop alert delivery',()=>{
  it('uses the native desktop bridge without browser permission',async()=>{
    const native=vi.fn().mockResolvedValue(true);
    window.teamWorkspaceDesktop={isDesktop:true,showWorkspaceAlert:native} as unknown as typeof window.teamWorkspaceDesktop;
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
      expect(await showDesktopAlert('New message',()=>true,'message')).toBe(true);
      expect(await showDesktopAlert('New meeting',()=>true,'meeting')).toBe(true);
      expect(showNotification).toHaveBeenCalledTimes(2);
      expect(showNotification.mock.calls[0][1].icon).toBe('/notification-message.svg');
      expect(showNotification.mock.calls[1][1].icon).toBe('/notification-meeting.svg');
      expect(showNotification.mock.calls[0][1].tag).not.toBe(showNotification.mock.calls[1][1].tag);
    }finally{
      if(previous)Object.defineProperty(navigator,'serviceWorker',previous);
      else Reflect.deleteProperty(navigator,'serviceWorker');
    }
  });
  it('does not show a system alert in the foreground or after a workspace changes',async()=>{
    const native=vi.fn().mockResolvedValue(true);
    window.teamWorkspaceDesktop={isDesktop:true,showWorkspaceAlert:native} as unknown as typeof window.teamWorkspaceDesktop;
    vi.mocked(document.hasFocus).mockReturnValue(true);
    vi.spyOn(document,'hidden','get').mockReturnValue(false);
    expect(await showDesktopAlert('New message')).toBe(false);
    expect(await showDesktopAlert('New meeting',()=>false)).toBe(false);
    expect(native).not.toHaveBeenCalled();
  });
});

it('groups mixed arrivals by category without using the incoming call icon',()=>{
  expect(desktopAlertBatches(['meeting:a:invite','task:assigned:b','channel:c:1','mention:d'],2)).toEqual([
    {kind:'message',body:'You have 3 new messages.'},
    {kind:'meeting',body:'You have 1 new meeting update.'},
    {kind:'task',body:'You have 1 new task update.'},
    {kind:'mention',body:'You have 1 new mention.'},
  ]);
  expect(desktopAlertBatches([],0)).toEqual([]);
  expect(new Set(Object.values(desktopAlertIcons)).size).toBe(7);
  expect(Object.values(desktopAlertIcons)).not.toContain('/call-notification.svg');
});
it('uses each category icon in the browser constructor fallback',async()=>{
  const Notice=vi.fn(function(this:{onclick?:()=>void}){});
  Object.assign(Notice,{permission:'granted'});
  vi.stubGlobal('Notification',Notice);
  const previous=Object.getOwnPropertyDescriptor(navigator,'serviceWorker');
  Object.defineProperty(navigator,'serviceWorker',{configurable:true,value:{getRegistration:vi.fn().mockResolvedValue({active:null})}});
  try{
    for(const kind of Object.keys(desktopAlertIcons) as DesktopAlertKind[]){
      expect(await showDesktopAlert('Example',()=>true,kind)).toBe(true);
      expect(Notice).toHaveBeenLastCalledWith('TeamWorkspace',expect.objectContaining({icon:desktopAlertIcons[kind]}));
    }
    expect(await showDesktopAlert('Unclassified')).toBe(true);
    expect(Notice).toHaveBeenLastCalledWith('TeamWorkspace',expect.objectContaining({icon:desktopAlertIcons.general}));
  }finally{
    if(previous)Object.defineProperty(navigator,'serviceWorker',previous);
    else Reflect.deleteProperty(navigator,'serviceWorker');
  }
});
