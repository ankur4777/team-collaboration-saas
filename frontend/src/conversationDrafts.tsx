import {useCallback,useSyncExternalStore,type SetStateAction,type ReactNode} from 'react';

// Local-only drafts are isolated by account, workspace, conversation type and ID.
// Each conversation has its own storage entry so editing one chat cannot overwrite another.
const PREFIX='teamworkspace:conversation-draft:v1:';
const CHANGE_EVENT='teamworkspace:conversation-draft-changed';
const fallback=new Map<string,string>();

function storageKey(userId:string,workspaceId:string|null,kind:'chat'|'channel',id:string|null){
  return userId&&workspaceId&&id?PREFIX+JSON.stringify([userId,workspaceId,kind,id]):null;
}
function readDraft(key:string|null):string{
  if(!key)return '';
  if(fallback.has(key))return fallback.get(key)||'';
  try{return window.localStorage.getItem(key)||'';}catch{return '';}
}
function saveDraft(key:string,next:string){
  // Write immediately, not in an effect or debounce: navigation/reload must not lose
  // the final keystroke. Fall back to in-memory storage when device storage is blocked.
  try{
    if(next)window.localStorage.setItem(key,next);
    else window.localStorage.removeItem(key);
    fallback.delete(key);
  }catch{fallback.set(key,next);}
  window.dispatchEvent(new Event(CHANGE_EVENT));
}
function subscribe(notify:()=>void){
  const storageChanged=(event:StorageEvent)=>{
    if(event.key===null||event.key.startsWith(PREFIX))notify();
  };
  window.addEventListener(CHANGE_EVENT,notify);
  window.addEventListener('storage',storageChanged);
  return()=>{window.removeEventListener(CHANGE_EVENT,notify);window.removeEventListener('storage',storageChanged);};
}

// Retain the provider API for existing workspace consumers. Storage is now independent
// of component lifetime, so changing dashboards or remounting the provider is safe.
export function DraftProvider({children}:{children:ReactNode}){
  return <>{children}</>;
}
export function useConversationDraft(userId:string,workspaceId:string|null,kind:'chat'|'channel',id:string|null){
  const key=storageKey(userId,workspaceId,kind,id);
  const getSnapshot=useCallback(()=>readDraft(key),[key]);
  const draft=useSyncExternalStore(subscribe,getSnapshot,()=> '');
  const writeDraft=useCallback((conversation:string|null,value:SetStateAction<string>)=>{
    const target=storageKey(userId,workspaceId,kind,conversation);
    if(!target)return;
    const previous=readDraft(target);
    const next=typeof value==='function'?value(previous):value;
    if(next!==previous)saveDraft(target,next);
  },[userId,workspaceId,kind]);
  const setDraft=useCallback((value:SetStateAction<string>)=>writeDraft(id,value),[id,writeDraft]);
  return {draft,setDraft,writeDraft};
}
