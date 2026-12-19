export const nativeRecorderSupported=()=>/TeamWorkspaceAndroid\/(?:1\.(?:[3-9]|[1-9]\d+)|[2-9]\d*\.\d+)(?:\s|$)/.test(navigator.userAgent);
export const inlineNativeRecorderSupported=()=>/TeamWorkspaceAndroid\/(?:1\.(?:[6-9]|[1-9]\d+)|[2-9]\d*\.\d+)(?:\s|$)/.test(navigator.userAgent);
export function nativeVoiceAction(id:string,action:'start'|'stop'|'cancel'){
  const params=new URLSearchParams({id,action});
  if(inlineNativeRecorderSupported())params.set('inline','1');
  window.location.assign('/__teamworkspace_android_voice?'+params.toString());
}
