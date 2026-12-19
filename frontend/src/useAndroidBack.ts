import {useEffect,useRef} from 'react';

export const ANDROID_BACK_EVENT='teamworkspace:android-back';
type Handler={priority:number;run:()=>boolean};
const handlers=new Set<Handler>();
const visible=(el:Element)=>el.getClientRects().length>0&&!el.closest('[hidden]');
export function handleAndroidBack():boolean{
  // Keep a live call running. Its explicit Leave/End button owns call state.
  if(Array.from(document.querySelectorAll('.call-room,.chat-call-popup')).some(visible))return true;
  const nativeDialogs=Array.from(document.querySelectorAll<HTMLDialogElement>('dialog[open]')).filter(visible);
  const native=nativeDialogs[nativeDialogs.length-1];
  if(native){
    // Match Escape behavior; WorkspaceDialog's own busy and cancellation logic is preserved.
    native.dispatchEvent(new Event('cancel',{cancelable:true}));
    return true;
  }
  const overlays=Array.from(document.querySelectorAll<HTMLElement>('[role="dialog"][aria-modal="true"],[role="alertdialog"][aria-modal="true"]')).filter(visible);
  const overlay=overlays[overlays.length-1];
  if(overlay){
    if(overlay.getAttribute('aria-busy')==='true')return true;
    const close=overlay.querySelector<HTMLButtonElement>('button[aria-label="Close dialog"],button[aria-label="Close"],button[aria-label="Close modal"],button[aria-label="Close meeting editor"]');
    if(close&&!close.disabled&&visible(close))close.click();
    // Unknown or busy dialogs must never cause accidental navigation or exit.
    return true;
  }
  for(const handler of [...handlers].sort((a,b)=>b.priority-a.priority)){
    if(handler.run())return true;
  }
  return false;
}
function dispatchBack(event:Event){
  if(handleAndroidBack())event.preventDefault();
}
export function registerAndroidBack(priority:number,run:()=>boolean){
  const handler={priority,run};
  if(handlers.size===0)window.addEventListener(ANDROID_BACK_EVENT,dispatchBack);
  handlers.add(handler);
  return()=>{handlers.delete(handler);if(handlers.size===0)window.removeEventListener(ANDROID_BACK_EVENT,dispatchBack);};
}
export function useAndroidBack(priority:number,run:()=>boolean){
  const latest=useRef(run);latest.current=run;
  useEffect(()=>registerAndroidBack(priority,()=>latest.current()),[priority]);
}
