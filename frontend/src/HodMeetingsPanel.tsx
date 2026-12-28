import EmployeeIdentity from './EmployeeIdentity';
import {useEffect,useState,type FormEvent} from 'react';
import {hodApi,type HodEmployee,type HodMeeting,type HodMeetingInput,type HodMeetingAdmin} from './api';

const toLocal=(value:string)=>{const date=new Date(value);return new Date(date.getTime()-date.getTimezoneOffset()*60000).toISOString().slice(0,16);};
const initial=()=>{const start=new Date(Date.now()+3600000);start.setSeconds(0,0);return {title:'',agenda:'',starts_at:toLocal(start.toISOString()),ends_at:toLocal(new Date(start.getTime()+3600000).toISOString()),attendee_ids:[] as string[]};};

export default function HodMeetingsPanel({calendar,departmentId,onOpenMeeting,userId}:{calendar:boolean;departmentId:string;onOpenMeeting?:(id:string)=>void;userId?:string}){
  const [rows,setRows]=useState<HodMeeting[]>([]),[employees,setEmployees]=useState<HodEmployee[]>([]),[admins,setAdmins]=useState<HodMeetingAdmin[]>([]),[draft,setDraft]=useState(initial),[editing,setEditing]=useState<HodMeeting|null>(null);
  const [error,setError]=useState(''),[busy,setBusy]=useState(false),[loading,setLoading]=useState(true);
  useEffect(()=>{
    let active=true;
    async function refresh(){
      try{if(calendar){const data=await hodApi.calendar();if(active){setRows(data.results);setEmployees([]);setAdmins([]);setError('');}}else{const data=await hodApi.meetings();if(active){setRows(data.results);setEmployees(data.employees);setAdmins(data.admins||[]);setError('');}}}
      catch(e){if(active){setRows([]);setEmployees([]);setAdmins([]);setError(e instanceof Error?e.message:'Could not load meetings.');}}
      finally{if(active)setLoading(false);}
    }
    setRows([]);setEmployees([]);setAdmins([]);setLoading(true);void refresh();
    const timer=window.setInterval(()=>void refresh(),15000);
    return()=>{active=false;window.clearInterval(timer);};
  },[calendar,departmentId]);
  async function mutate(action:()=>Promise<unknown>){
    if(busy)return;setBusy(true);setError('');
    try{await action();const data=await hodApi.meetings();setRows(data.results);setEmployees(data.employees);setAdmins(data.admins||[]);}
    catch(e){setError(e instanceof Error?e.message:'Could not save meeting.');}
    finally{setBusy(false);}
  }
  function submit(e:FormEvent){
    e.preventDefault();
    if(!draft.title.trim())return;
    const data:HodMeetingInput={...draft,title:draft.title.trim(),starts_at:new Date(draft.starts_at).toISOString(),ends_at:new Date(draft.ends_at).toISOString(),time_zone:Intl.DateTimeFormat().resolvedOptions().timeZone||'UTC'};
    void mutate(async()=>{if(editing)await hodApi.updateMeeting(editing.id,{...data,revision:editing.revision});else await hodApi.createMeeting(data);setEditing(null);setDraft(initial());});
  }
  return <><h2>{calendar?'Department calendar · Agenda':'Department meetings'}</h2>
    {error&&<p role="alert" className="error-banner">{error}</p>}
    {!calendar&&<form className="department-dialog-form" onSubmit={submit}>
      <label>Meeting title<input required maxLength={180} value={draft.title} onChange={e=>setDraft(d=>({...d,title:e.target.value}))}/></label>
      <label>Agenda<textarea maxLength={10000} value={draft.agenda} onChange={e=>setDraft(d=>({...d,agenda:e.target.value}))}/></label>
      <div className="hod-task-form"><label>Starts<input type="datetime-local" required value={draft.starts_at} onChange={e=>setDraft(d=>({...d,starts_at:e.target.value}))}/></label><label>Ends<input type="datetime-local" required value={draft.ends_at} onChange={e=>setDraft(d=>({...d,ends_at:e.target.value}))}/></label></div>
      <fieldset><legend>Department attendees and workspace admins</legend>{[...employees,...admins].map(person=><label key={person.id} style={{display:'flex',alignItems:'center',gap:8}}><input type="checkbox" style={{width:'auto'}} checked={draft.attendee_ids.includes(person.user_id)} onChange={e=>setDraft(d=>({...d,attendee_ids:e.target.checked?[...d.attendee_ids,person.user_id]:d.attendee_ids.filter(id=>id!==person.user_id)}))}/><EmployeeIdentity person={person.person||{full_name:person.name,workspace_role:admins.some(admin=>admin.id===person.id)?'admin':'member'}}/></label>)}</fieldset>
      <div className="department-dialog-actions">{editing&&<button type="button" className="outline-button" onClick={()=>{setEditing(null);setDraft(initial());}}>Cancel edit</button>}<button className="primary-button" disabled={busy||loading}>{editing?'Save meeting':'Schedule meeting'}</button></div>
    </form>}
    <div className="hod-list">{rows.map(row=><div className="hod-row" key={row.id}><div><strong>{row.title}</strong><small>{new Date(row.starts_at).toLocaleString()} – {new Date(row.ends_at).toLocaleString()}</small><small>{row.cancelled?'Cancelled':new Date(row.ends_at).getTime()<=Date.now()?'Ended':'Scheduled'} · {row.attendee_ids.length} attendees</small></div>
      {onOpenMeeting&&userId&&row.attendee_ids.includes(userId)&&!row.cancelled&&new Date(row.ends_at).getTime()>Date.now()&&<button type="button" className="outline-button" onClick={()=>onOpenMeeting(row.id)}>Open meeting</button>}
      {!calendar&&!row.cancelled&&new Date(row.ends_at).getTime()>Date.now()&&<><button type="button" className="outline-button" disabled={busy} onClick={()=>{setEditing(row);setDraft({title:row.title,agenda:row.agenda,starts_at:toLocal(row.starts_at),ends_at:toLocal(row.ends_at),attendee_ids:row.attendee_ids});}}>Edit</button><button type="button" className="outline-button" disabled={busy} onClick={()=>{if(window.confirm('Cancel this department meeting?'))void mutate(()=>hodApi.cancelMeeting(row.id,row.revision));}}>Cancel meeting</button></>}
      {!calendar&&(row.cancelled||new Date(row.ends_at).getTime()<=Date.now())&&<button type="button" className="outline-button" disabled={busy} onClick={()=>{if(window.confirm('Delete this meeting?'))void mutate(()=>hodApi.deleteMeeting(row.id));}}>Delete</button>}
    </div>)}</div>{loading?<p>Loading meetings…</p>:!rows.length&&<p>No department meetings scheduled.</p>}</>;
}
