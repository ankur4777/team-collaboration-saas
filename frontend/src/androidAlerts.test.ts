import {describe,expect,it,vi} from 'vitest';
import {countNewAndroidMessages,collectNewWorkspaceAlerts,queueAndroidAlert,androidAlertsSupported,androidNotificationSettingsSupported,extendedAndroidAlertsSupported} from './androidAlerts';
describe('Android message notification deltas',()=>{
 it('counts only increasing unread conversation totals',()=>{
   expect(countNewAndroidMessages(new Set(['chat:a:3','channel:b:1']),new Set(['chat:a:2','channel:b:3','chat:c:1','mention:abc']))).toBe(3);
 });
 it('does not alert for read or removed items',()=>{
   expect(countNewAndroidMessages(new Set(['chat:a:3','chat:b:2']),new Set(['chat:a:1']))).toBe(0);
 });
});

describe('Extended Android alerts',()=>{
 it('accepts complete APK versions without enabling desktop browsers or older protocols',()=>{
   const ua=vi.spyOn(navigator,'userAgent','get');
   try{
     ua.mockReturnValue('Android TeamWorkspaceAndroid/1.8.1');expect(androidAlertsSupported()).toBe(true);expect(extendedAndroidAlertsSupported()).toBe(true);expect(androidNotificationSettingsSupported()).toBe(true);
     ua.mockReturnValue('Android TeamWorkspaceAndroid/1.6.0');expect(androidAlertsSupported()).toBe(true);expect(extendedAndroidAlertsSupported()).toBe(false);
     ua.mockReturnValue('Android TeamWorkspaceAndroid/10.0.0');expect(androidNotificationSettingsSupported()).toBe(true);
     ua.mockReturnValue('Android Chrome/120.0');expect(androidAlertsSupported()).toBe(false);
   }finally{ua.mockRestore();}
 });
 it('only counts newly arrived meeting, task and mention keys',()=>{
   const old=new Set(['meeting:a:invited','task:assigned:a','mention:old']);
   const next=new Set(['meeting:a:invited','meeting:a:reminder','task:assigned:b','task:viewed:c','mention:new','chat:x:2']);
   expect(collectNewWorkspaceAlerts(old,next)).toEqual({meeting:1,task:2,mention:1});
   expect(collectNewWorkspaceAlerts(null,next)).toEqual({meeting:0,task:0,mention:0});
   expect(collectNewWorkspaceAlerts(next,next)).toEqual({meeting:0,task:0,mention:0});
 });
 it('queues extended categories only on supporting APK versions',()=>{
   const target=window as Window&{__twAndroidAlerts?:unknown[]};
   const ua=vi.spyOn(navigator,'userAgent','get').mockReturnValue('Android TeamWorkspaceAndroid/1.6');
   try{target.__twAndroidAlerts=[];queueAndroidAlert({kind:'meeting',count:1,sound:true});expect(target.__twAndroidAlerts).toHaveLength(0);
     ua.mockReturnValue('Android TeamWorkspaceAndroid/1.7');for(const kind of ['meeting','task','file','mention'] as const)queueAndroidAlert({kind,count:1,sound:false});queueAndroidAlert({kind:'test'});expect(target.__twAndroidAlerts).toHaveLength(5);
   }finally{delete target.__twAndroidAlerts;ua.mockRestore();}
 });
});
