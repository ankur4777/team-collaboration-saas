export type WorkspaceAlertKind='meeting'|'task'|'file'|'mention';
type AndroidAlert={kind:'message';count:number;sound:boolean}|{kind:WorkspaceAlertKind;count:number;sound:boolean}|{kind:'test'}|{kind:'call';id:string;expiresAt:number}|{kind:'call-end';id:string}|{kind:'clear'|'clear-messages'};
type AlertWindow=Window&{__twAndroidAlerts?:AndroidAlert[]};
// Older APKs have no custom user-agent token, but Android WebView supplies wv.
export function isAndroidWorkspaceApp(){
  const ua=navigator.userAgent;
  return /TeamWorkspaceAndroid\//i.test(ua)||(/Android/i.test(ua)&&/\bwv\b/i.test(ua));
}
// Treat the user-agent token as a protocol version, accepting optional APK patch numbers.
function supportsAndroidAlertVersion(minor:number){
  const match=/(?:^|\s)TeamWorkspaceAndroid\/(\d+)\.(\d+)(?:\.\d+)*(?=\s|$)/i.exec(navigator.userAgent);
  if(!match)return false;
  const major=Number(match[1]),versionMinor=Number(match[2]);
  return major>1||(major===1&&versionMinor>=minor);
}
export function androidAlertsSupported(){return supportsAndroidAlertVersion(2);}
export function androidNotificationSettingsSupported(){return supportsAndroidAlertVersion(8);}
export function extendedAndroidAlertsSupported(){return supportsAndroidAlertVersion(7);}
export function backgroundAndroidAlertsSupported(){return supportsAndroidAlertVersion(9);}
export function collectNewWorkspaceAlerts(previous:Set<string>|null,current:Set<string>){
  const result:Record<'meeting'|'task'|'mention',number>={meeting:0,task:0,mention:0};
  if(previous)for(const key of current){if(previous.has(key))continue;const kind=key.split(':')[0];if(kind==='meeting'||kind==='task'||kind==='mention')result[kind]++;}
  return result;
}
export function queueAndroidAlert(event:AndroidAlert){
  if(!androidAlertsSupported())return;
  if(['meeting','task','file','mention','test'].includes(event.kind)&&!extendedAndroidAlertsSupported())return;
  const target=window as AlertWindow;
  const queue=target.__twAndroidAlerts??(target.__twAndroidAlerts=[]);
  if(event.kind==='clear')queue.length=0;
  queue.push(event);
  if(queue.length>32)queue.splice(0,queue.length-32);
}
// A decreasing unread count means messages were read, not a new message.
// Grouping by conversation also avoids duplicate mention notifications.
export function countNewAndroidMessages(previous:Set<string>,current:Set<string>){
  const counts=(keys:Set<string>)=>{
    const result=new Map<string,number>();
    for(const key of keys){
      if(!/^(chat|channel):/.test(key))continue;
      const split=key.lastIndexOf(':');const count=Number(key.slice(split+1));
      if(Number.isFinite(count)&&count>0)result.set(key.slice(0,split),count);
    }
    return result;
  };
  const old=counts(previous);let fresh=0;
  for(const [id,count] of counts(current))fresh+=Math.max(0,count-(old.get(id)||0));
  return fresh;
}
