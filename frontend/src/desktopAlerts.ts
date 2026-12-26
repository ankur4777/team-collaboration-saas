// System alerts are separate from the in-workspace toast stack.
// Never request permission from a background event.
export function workspaceInBackground(){
  return document.hidden || !document.hasFocus();
}
let sequence=0;
export async function showDesktopAlert(body:string,isCurrent:()=>boolean=()=>true):Promise<boolean>{
  if(!isCurrent()||!workspaceInBackground())return false;
  const native=window.teamWorkspaceDesktop?.showWorkspaceAlert;
  if(native){
    try{if(await native(body))return true;}catch{/* Old app or unavailable native API: try browser delivery. */}
  }
  if(!isCurrent()||!workspaceInBackground()||!('Notification' in window)||Notification.permission!=='granted')return false;
  const tag='teamworkspace-alert-'+Date.now()+'-'+(++sequence)+'-'+Math.random().toString(36).slice(2);
  const options:NotificationOptions={body,tag,icon:'/call-notification.svg',silent:true};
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
