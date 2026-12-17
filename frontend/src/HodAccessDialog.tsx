import {useEffect,useState,type FormEvent} from 'react';
import {hodApi,type HodAccess,type HodModule} from './api';
import WorkspaceDialog from './WorkspaceDialog';

const MODULES:{id:HodModule;label:string}[]=[
  {id:'employees',label:'Department employees'},
  {id:'tasks',label:'Department tasks'},
  {id:'reports',label:'Department reports'},
  {id:'meetings',label:'Department meetings'},
  {id:'calendar',label:'Department calendar'},
  {id:'files',label:'Department shared files'},
  {id:'invitations',label:'Employee invitations'},
  {id:'chats',label:'Department chats and groups'},
];

export default function HodAccessDialog({departmentId,departmentName,onClose,onSaved}:{departmentId:string;departmentName:string;onClose:()=>void;onSaved:()=>void}){
  const [data,setData]=useState<HodAccess|null>(null),[member,setMember]=useState(''),[modules,setModules]=useState<HodModule[]>([]);
  const [busy,setBusy]=useState(false),[error,setError]=useState('');
  useEffect(()=>{
    let active=true;
    hodApi.access(departmentId).then(row=>{if(active){setData(row);setMember(row.member_id||'');setModules(row.member_id?row.modules:row.available_modules);}}).catch(e=>{if(active)setError(e instanceof Error?e.message:'Could not load HOD access.');});
    return()=>{active=false;};
  },[departmentId]);
  async function save(e:FormEvent){
    e.preventDefault();if(busy||!data)return;
    setBusy(true);setError('');
    try{await hodApi.configure(departmentId,member||null,member?modules:[]);onSaved();}
    catch(e){setError(e instanceof Error?e.message:'Could not save HOD access.');}
    finally{setBusy(false);}
  }
  return <WorkspaceDialog title={'HOD access · '+departmentName} busy={busy} onClose={onClose}>
    {error&&<p className="department-dialog-error" role="alert">{error}</p>}
    {!data&&!error&&<p>Loading HOD access…</p>}
    {data&&<form className="department-dialog-form" onSubmit={save}>
      <label>Head of Department account<select value={member} onChange={e=>setMember(e.target.value)} disabled={busy}>
        <option value="">No HOD account</option>{data.employees.map(row=><option key={row.id} value={row.id}>{row.name} ({row.email})</option>)}
      </select></label>
      <p className="muted">Only employees assigned directly to this department can become its HOD. Assign employees to the department first.</p>
      <fieldset disabled={!member||busy} style={{border:'1px solid #dfe4eb',borderRadius:10,padding:12}}>
        <legend>Delegated management modules</legend>
        {MODULES.map(item=><label key={item.id} style={{display:'flex',alignItems:'center',gap:10,padding:'7px 0'}}><input type="checkbox" style={{width:'auto'}} checked={modules.includes(item.id)&&data.available_modules.includes(item.id)} disabled={!data.available_modules.includes(item.id)} onChange={e=>setModules(old=>e.target.checked?[...new Set([...old,item.id])]:old.filter(id=>id!==item.id))}/>{item.label}{!data.available_modules.includes(item.id)&&<small>Unavailable in company plan</small>}</label>)}
      </fieldset>
      <p className="muted">These switches control HOD management and corresponding workspace modules. Disabled features cannot be opened through Employee workspace.</p>
      <div className="department-dialog-actions"><button type="button" className="outline-button" onClick={onClose} disabled={busy}>Cancel</button><button className="primary-button" disabled={busy}>{busy?'Saving…':'Save HOD access'}</button></div>
    </form>}
  </WorkspaceDialog>;
}
