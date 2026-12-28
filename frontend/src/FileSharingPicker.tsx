import EmployeeIdentity from './EmployeeIdentity';
import { useEffect, useRef, useState } from 'react';
import { Search, X } from 'lucide-react';
import { api, type FileRecipients, type FileSharingInput, type WorkspaceFile } from './api';

export const workspaceSharing = ():FileSharingInput => ({scope:'workspace',member_ids:[],department_ids:[]});

export function FileSharingPicker({value,onChange,disabled=false,departmentName}:{value:FileSharingInput;onChange:(value:FileSharingInput)=>void;disabled?:boolean;departmentName?:string}) {
  const [recipients,setRecipients] = useState<FileRecipients|null>(null);
  const [error,setError] = useState('');
  const [search,setSearch] = useState('');
  const [attempt,setAttempt] = useState(0);
  useEffect(() => {
    if (value.scope !== 'selected') return;
    let active=true;
    setError('');
    api.workspaceFileRecipients().then(data=>{if(active)setRecipients(data);})
      .catch(reason=>{if(active)setError(reason instanceof Error?reason.message:'Could not load recipients.');});
    return ()=>{active=false;};
  },[value.scope,attempt]);
  function toggle(kind:'member_ids'|'department_ids',id:string) {
    const current=value[kind];
    onChange({...value,[kind]:current.includes(id)?current.filter(item=>item!==id):[...current,id]});
  }
  const query=search.trim().toLowerCase();
  const members=recipients?.members.filter(m=>[m.name,m.email,m.department].some(v=>v.toLowerCase().includes(query)))||[];
  const departments=recipients?.departments.filter(d=>d.name.toLowerCase().includes(query))||[];
  return <fieldset className="file-sharing-picker" disabled={disabled}>
    <legend>Share with</legend>
    <div className="file-sharing-scopes">
      <label><input type="radio" name="file-sharing-scope" checked={value.scope==='workspace'}
        onChange={()=>{onChange(workspaceSharing());setSearch('');}}/> {departmentName?'Entire department: '+departmentName:'Entire workspace'}</label>
      <label><input type="radio" name="file-sharing-scope" checked={value.scope==='selected'}
        onChange={()=>onChange({...value,scope:'selected'})}/> {departmentName?'Selected employees in your department':'Selected employees or departments'}</label>
    </div>
    {value.scope==='selected'&&<>
      <label className="file-sharing-search"><Search size={16}/><input value={search} onChange={e=>setSearch(e.target.value)} placeholder="Search employees or departments" aria-label="Search file recipients"/></label>
      {error?<p role="alert">{error} <button type="button" onClick={()=>setAttempt(n=>n+1)}>Retry</button></p>:
        !recipients?<p role="status">Loading recipients…</p>:
        <div className="file-sharing-options">
          <strong>Departments</strong>
          {departments.map(d=><label key={d.id}><input type="checkbox" checked={value.department_ids.includes(d.id)} onChange={()=>toggle('department_ids',d.id)}/>{d.name}</label>)}
          {!departments.length&&<small>No matching departments</small>}
          <strong>Employees</strong>
          {members.map(m=><label key={m.id}><input type="checkbox" checked={value.member_ids.includes(m.id)} onChange={()=>toggle('member_ids',m.id)}/><span><EmployeeIdentity person={m.person||{full_name:m.name}}/> <small>{m.department||m.email}</small></span></label>)}
          {!members.length&&<small>No matching employees</small>}
        </div>}
      <small>{value.member_ids.length} employees and {value.department_ids.length} departments selected</small>
      {!value.member_ids.length&&!value.department_ids.length&&<small>Select at least one recipient.</small>}
    </>}
  </fieldset>;
}

export function sharingReady(value:FileSharingInput) {
  return value.scope==='workspace'||value.member_ids.length>0||value.department_ids.length>0;
}

export function FileSharingDialog({file,onClose,onSave,saving,error}:{file:WorkspaceFile;onClose:()=>void;
  onSave:(value:FileSharingInput)=>void;saving:boolean;error:string}) {
  const [value,setValue]=useState<FileSharingInput>({scope:file.share_scope||'workspace',
    member_ids:file.member_ids||[],department_ids:file.department_ids||[]});
  const dialog=useRef<HTMLDialogElement>(null);
  useEffect(()=>{
    const element=dialog.current!;
    const focus=document.activeElement;
    element.showModal();
    return ()=>{element.close();if(focus instanceof HTMLElement&&focus.isConnected)focus.focus();};
  },[]);
  return <dialog ref={dialog} className="file-sharing-dialog" aria-label={'Share '+file.name}
    onCancel={e=>{e.preventDefault();if(!saving)onClose();}}>
    <header><h2>Share file</h2><button type="button" aria-label="Close sharing" disabled={saving} onClick={onClose}><X size={18}/></button></header>
    <p>{file.name}</p>
    <FileSharingPicker value={value} onChange={setValue} disabled={saving}/>
    {error&&<p role="alert">{error}</p>}
    <footer><button type="button" className="outline-button" disabled={saving} onClick={onClose}>Cancel</button>
      <button type="button" className="primary-button" disabled={saving||!sharingReady(value)} onClick={()=>onSave(value)}>{saving?'Saving…':'Save sharing'}</button></footer>
  </dialog>;
}
