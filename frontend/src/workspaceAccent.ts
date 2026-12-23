export const DEFAULT_WORKSPACE_ACCENT='#f00018';
export const WORKSPACE_ACCENT_SYNC='workspace-accent-sync';
export const WORKSPACE_ACCENT_CHANGED='workspace-accent-changed';
export const workspaceAccentStorageKey=(workspaceId:string)=>`teamworkspace:workspace-accent:${workspaceId}`;
export const isWorkspaceAccent=(value:string|null|undefined):value is string=>Boolean(value&&/^#[0-9a-f]{6}$/i.test(value));

export function accentForeground(color:string){
  const rgb=[1,3,5].map(i=>parseInt(color.slice(i,i+2),16)/255)
    .map(v=>v<=0.04045?v/12.92:((v+0.055)/1.055)**2.4);
  const luminance=0.2126*rgb[0]+0.7152*rgb[1]+0.0722*rgb[2];
  const dark=0.015; // Relative luminance of the dark foreground.
  return (luminance+0.05)/(dark+0.05)>1.05/(luminance+0.05)?'#172033':'#ffffff';
}

export function applyWorkspaceAccent(color:string,workspaceId?:string){
  if(!isWorkspaceAccent(color))return;
  const value=color.toLowerCase(), style=document.documentElement.style;
  const previous=style.getPropertyValue('--workspace-accent').trim().toLowerCase();
  style.setProperty('--workspace-accent',value);
  style.setProperty('--workspace-on-accent',accentForeground(value));
  if(workspaceId){try{localStorage.setItem(workspaceAccentStorageKey(workspaceId),value);}catch{}}
  if(previous!==value)window.dispatchEvent(new CustomEvent(WORKSPACE_ACCENT_CHANGED,{detail:{color:value,workspaceId}}));
}

export function clearWorkspaceAccent(){
  document.documentElement.style.removeProperty('--workspace-accent');
  document.documentElement.style.removeProperty('--workspace-on-accent');
}

let pendingEdits=0,editVersion=0;
export const workspaceAccentEditVersion=()=>editVersion;
export const isWorkspaceAccentEditing=()=>pendingEdits>0;

// A save can be queued behind another save while the color picker is moving.
export function beginWorkspaceAccentEdit(){
  pendingEdits++;editVersion++;
  let finished=false;
  return ()=>{
    if(finished)return;
    finished=true;pendingEdits--;editVersion++;
    if(!pendingEdits)window.dispatchEvent(new Event(WORKSPACE_ACCENT_SYNC));
  };
}
