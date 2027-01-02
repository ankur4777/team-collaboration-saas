// System alerts are separate from the in-workspace toast stack.
// Never request permission from a background event.
export function workspaceInBackground(){
  return document.hidden || !document.hasFocus();
}
export type DesktopAlertKind='message'|'meeting'|'task'|'file'|'mention'|'announcement'|'general';
export const desktopAlertIcons:Record<DesktopAlertKind,string>={
  message:'/notification-message.svg',
  meeting:'/notification-meeting.svg',
  task:'/notification-task.svg',
  file:'/notification-file.svg',
  mention:'/notification-mention.svg',
  announcement:'/notification-announcement.svg',
  general:'/notification-general.svg',
};

// Keep one system alert per category per refresh, rather than using a
// misleading camera icon for a mixed batch. Call alerts have their own path.
export function desktopAlertBatches(freshKeys:readonly string[],newChatCount:number){
  const counts:Record<DesktopAlertKind,number>={message:newChatCount,meeting:0,task:0,file:0,mention:0,announcement:0,general:0};
  for(const key of freshKeys){
    const prefix=key.split(':')[0];
    const kind:DesktopAlertKind=prefix==='channel'||prefix==='chat'?'message':
      prefix==='meeting'||prefix==='task'||prefix==='mention'||prefix==='file'||prefix==='announcement'?prefix:'general';
    counts[kind]++;
  }
  const labels:Record<DesktopAlertKind,string>={message:'message',meeting:'meeting update',task:'task update',file:'shared file',mention:'mention',announcement:'announcement',general:'workspace alert'};
  return (Object.keys(counts) as DesktopAlertKind[]).filter(kind=>counts[kind]>0).map(kind=>({
    kind,body:`You have ${counts[kind]} new ${labels[kind]}${counts[kind]===1?'':'s'}.`,
  }));
}
let sequence=0;
export async function showDesktopAlert(body:string,isCurrent:()=>boolean=()=>true,kind:DesktopAlertKind='general'):Promise<boolean>{
  if(!isCurrent()||!workspaceInBackground())return false;
  const native=window.teamWorkspaceDesktop?.showWorkspaceAlert;
  if(native){
    try{if(await native(body))return true;}catch{/* Old app or unavailable native API: try browser delivery. */}
  }
  if(!isCurrent()||!workspaceInBackground()||!('Notification' in window)||Notification.permission!=='granted')return false;
  const tag='teamworkspace-alert-'+Date.now()+'-'+(++sequence)+'-'+Math.random().toString(36).slice(2);
  const options:NotificationOptions={body,tag,icon:desktopAlertIcons[kind]||desktopAlertIcons.general,silent:true};
  if('serviceWorker' in navigator){
    try{
      // Reuse the existing call worker; do not wait indefinitely for activation.
      const worker=await navigator.serviceWorker.getRegistration();
      if(!isCurrent()||!workspaceInBackground())return false;
      if(worker?.active){
        await worker.showNotification('TeamWorkspace',options);
        return true;
      }
      if(!worker)void navigator.serviceWorker.register('/call-push-sw.js',{scope:'/'}).catch(()=>{});
    }catch{/* Browser constructor fallback. */}
  }
  if(!isCurrent()||!workspaceInBackground())return false;
  try{
    const notice=new Notification('TeamWorkspace',options);
    notice.onclick=()=>{window.focus();notice.close();};
    return true;
  }catch{return false;}
}
