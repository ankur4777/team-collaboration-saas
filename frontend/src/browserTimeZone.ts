/** Browser local time for display, captured IANA zone for persistent schedules. */
export const browserTimeZone=()=>Intl.DateTimeFormat().resolvedOptions().timeZone||'Etc/UTC';

export function timeZoneOptions(selected:string){
  const intl=Intl as unknown as {supportedValuesOf?:(key:'timeZone')=>string[]};
  return [...new Set([selected,browserTimeZone(),...(intl.supportedValuesOf?.('timeZone')||[])])].filter(Boolean).sort();
}

export function browserDateTime(value:string){
  const date=new Date(value);
  return Number.isFinite(date.getTime())?date.toLocaleString(undefined,{year:'numeric',month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'}):'—';
}
