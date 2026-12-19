// Only the native TeamWorkspace 1.1+ client intercepts this same-origin
// navigation. Other browsers retain their usual download and preview behavior.
export const isAndroidClient=()=>/TeamWorkspaceAndroid\/1\.1(?:\s|$)/.test(navigator.userAgent)||/TeamWorkspaceAndroid\/(?:1\.[2-9]|[2-9]\.)/.test(navigator.userAgent);
export function nativeFileAction(url:string,name:string,mime:string,action:'download'|'preview'):boolean {
  if(!isAndroidClient())return false;
  const params=new URLSearchParams({blob:url,name,mime,action});
  window.location.assign('/__teamworkspace_android_file?'+params.toString());
  return true;
}
export function downloadBlob(blob:Blob,name:string,mime=blob.type) {
  const url=URL.createObjectURL(new Blob([blob],{type:mime||blob.type}));
  if(!nativeFileAction(url,name,mime,'download')){
    const link=document.createElement('a');link.href=url;link.download=name;document.body.appendChild(link);link.click();link.remove();
  }
  window.setTimeout(()=>URL.revokeObjectURL(url),60000);
}
