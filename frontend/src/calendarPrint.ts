import type {MeetingRecord} from './api';

const escapeHtml=(value:string)=>value.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!));
const dateTime=(value:string)=>new Date(value).toLocaleString(undefined,{year:'numeric',month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'});
const dateOnly=(value:Date)=>value.toLocaleDateString(undefined,{year:'numeric',month:'short',day:'numeric'});
export function buildCalendarPrintHtml(label:string,mode:string,from:Date,to:Date,events:MeetingRecord[],userId:string){
  const rows=events.filter(m=>new Date(m.starts_at)<to&&new Date(m.ends_at)>from).sort((a,b)=>Date.parse(a.starts_at)-Date.parse(b.starts_at));
  const zone=Intl.DateTimeFormat().resolvedOptions().timeZone||'UTC';
  const last=new Date(to);last.setDate(last.getDate()-1);
  const status=(m:MeetingRecord)=>m.cancelled?'Cancelled':m.call_ended||Date.parse(m.ends_at)<=Date.now()?'Ended':m.my_response==='declined'?'Declined':m.organizer.id===userId?'Organized by you':m.my_response==='accepted'?'Accepted':m.my_response==='tentative'?'Tentative':'Invited';
  const body=rows.map(m=>'<tr><td><strong>'+escapeHtml(m.title)+'</strong></td><td>'+escapeHtml(dateTime(m.starts_at))+'</td><td>'+escapeHtml(dateTime(m.ends_at))+'</td><td>'+escapeHtml(status(m))+'</td></tr>').join('');
  return '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'"><title>TeamWorkspace Calendar</title><style>body{font:12px Arial,sans-serif;color:#172033;margin:24px}h1{font-size:22px;margin:0 0 5px;color:#172033}h2{font-size:17px;margin:14px 0 6px}p{color:#526174;line-height:1.5;margin:5px 0}table{width:100%;border-collapse:collapse;margin-top:16px;table-layout:fixed}th,td{padding:9px 7px;border:1px solid #dfe4eb;text-align:left;vertical-align:top;overflow-wrap:anywhere}th{background:#f5f7fa;color:#172033}th:first-child{width:37%}th:last-child{width:17%}thead{display:table-header-group}tr{break-inside:avoid;page-break-inside:avoid}strong{font-weight:600}</style></head><body><h1>TeamWorkspace</h1><h2>'+escapeHtml(label)+' · '+escapeHtml(mode)+'</h2><p>'+escapeHtml(dateOnly(from))+' – '+escapeHtml(dateOnly(last))+' · '+escapeHtml(zone)+'</p><p>'+rows.length+' meeting'+(rows.length===1?'':'s')+' in this view (current filters applied)</p><table><thead><tr><th>Meeting</th><th>Starts</th><th>Ends</th><th>Status</th></tr></thead><tbody>'+(body||'<tr><td colspan="4">No meetings in this view.</td></tr>')+'</tbody></table></body></html>';
}
type PrintWindow=Window&{__twCalendarPrint?:{id:string;html:string}};
export function requestCalendarPrint(html:string):'native'|'browser'|'upgrade'{
  const ua=navigator.userAgent;
  if(/TeamWorkspaceAndroid\/(?:1\.(?:[4-9]|[1-9]\d+)|[2-9]\d*\.\d+)(?:\s|$)/.test(ua)){
    const id=crypto.randomUUID(),target=window as PrintWindow;
    target.__twCalendarPrint={id,html};
    window.setTimeout(()=>{if(target.__twCalendarPrint?.id===id)delete target.__twCalendarPrint;},15000);
    window.location.assign('/__teamworkspace_android_print?'+new URLSearchParams({id}).toString());
    return 'native';
  }
  if(/TeamWorkspaceAndroid\//.test(ua)||/Android.*\bwv\b/i.test(ua))return 'upgrade';
  window.print();return 'browser';
}
