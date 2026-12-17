import {useEffect,useState} from 'react';
import {ShieldCheck} from 'lucide-react';
import {hodApi,type HodEmployee,type HodModule} from './api';

const labels:Partial<Record<HodModule,string>>={tasks:'Tasks',chats:'Chats & Groups',meetings:'Meetings',calendar:'Calendar',files:'Shared files',reports:'Reports'};

export default function HodModuleAccessPanel({modules,userId,onChanged}:{modules:HodModule[];userId:string;onChanged:()=>void}) {
  const [employees,setEmployees]=useState<HodEmployee[]>([]),[selected,setSelected]=useState('');
  const [values,setValues]=useState<Partial<Record<HodModule,boolean>>>({}),[error,setError]=useState(''),[saved,setSaved]=useState(''),[busy,setBusy]=useState(false);
  const available=modules.filter(m=>Boolean(labels[m]));
  useEffect(()=>{let active=true;hodApi.employees().then(r=>{if(active)setEmployees(r.results.filter(e=>e.user_id!==userId));})
    .catch(e=>{if(active)setError(e instanceof Error?e.message:'Could not load employees.');});return()=>{active=false;};},[userId]);
  function choose(id:string) {
    setSelected(id);setError('');setSaved('');
    const row=employees.find(e=>e.id===id);
    setValues(Object.fromEntries(available.map(m=>[m,row?.module_overrides?.[m]!==false])));
  }
  async function save() {
    if(!selected||busy)return;
    setBusy(true);setError('');setSaved('');
    try{const row=await hodApi.updateModules(selected,values);setEmployees(old=>old.map(e=>e.id===row.id?row:e));setSaved('Module access saved.');onChanged();}
    catch(e){setError(e instanceof Error?e.message:'Could not save module access.');}
    finally{setBusy(false);}
  }
  return <section className="hod-card hod-access-panel"><h2><ShieldCheck size={20}/> Department module access</h2>
    <p>Manage supported modules for employees in your department. Company permissions still apply.</p>
    <label>Employee<select value={selected} disabled={busy} onChange={e=>choose(e.target.value)}><option value="">Select employee</option>
      {employees.map(e=><option key={e.id} value={e.id}>{e.name}{e.job_title?' · '+e.job_title:''}</option>)}</select></label>
    {selected&&<><div className="hod-access-switches">{available.map(m=><label key={m}><span>{labels[m]}</span>
      <input type="checkbox" checked={values[m]!==false} disabled={busy} onChange={e=>{setValues(v=>({...v,[m]:e.target.checked}));setSaved('');}}/></label>)}</div>
      {!available.length&&<p>No supported modules have been delegated to this department.</p>}
      <button type="button" className="primary-button" disabled={busy||!available.length} onClick={()=>void save()}>{busy?'Saving…':'Save access'}</button></>}
    {error&&<p role="alert">{error}</p>}{saved&&<p role="status">{saved}</p>}
  </section>;
}
