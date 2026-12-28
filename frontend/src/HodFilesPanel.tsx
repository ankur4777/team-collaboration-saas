import EmployeeIdentity from './EmployeeIdentity';
import {useCallback,useEffect,useRef,useState,type FormEvent} from 'react';
import {hodApi,type HodFile} from './api';
export default function HodFilesPanel(){
  const [rows,setRows]=useState<HodFile[]>([]),[busy,setBusy]=useState(false),[error,setError]=useState(''),[loading,setLoading]=useState(true);
  const input=useRef<HTMLInputElement>(null);
  const load=useCallback(async()=>{try{setRows((await hodApi.files()).results);setError('');}catch(e){setRows([]);setError(e instanceof Error?e.message:'Could not load files.');}finally{setLoading(false);}},[]);
  useEffect(()=>{void load();const timer=window.setInterval(()=>void load(),15000);return()=>window.clearInterval(timer);},[load]);
  async function mutate(action:()=>Promise<unknown>){if(busy)return;setBusy(true);setError('');try{await action();await load();}catch(e){setError(e instanceof Error?e.message:'File operation failed.');}finally{setBusy(false);}}
  function upload(e:FormEvent){e.preventDefault();const file=input.current?.files?.[0];if(file)void mutate(async()=>{await hodApi.uploadFile(file);if(input.current)input.current.value='';});}
  return <><h2>Department shared files</h2><p>Files uploaded here are visible to your department and Company Admin.</p>{error&&<p role="alert">{error}</p>}<form className="hod-task-form" onSubmit={upload}><label>Choose file<input ref={input} type="file" required disabled={busy}/></label><button className="primary-button" disabled={busy}>Upload file</button></form><div className="hod-list">{rows.map(row=><div className="hod-row" key={row.id}><div><strong>{row.name}</strong><small>{Math.ceil(row.size/1024)} KB · <EmployeeIdentity person={row.uploaded_by}/> · {new Date(row.created_at).toLocaleDateString()}</small></div><a className="outline-button" href={'/api/hod/files/'+row.id+'/download/'} download>Download</a><button className="outline-button" disabled={busy} onClick={()=>{if(window.confirm('Permanently delete '+row.name+'?'))void mutate(()=>hodApi.deleteFile(row.id));}}>Delete</button></div>)}</div>{loading?<p>Loading files…</p>:!rows.length&&<p>No department files.</p>}</>;
}
