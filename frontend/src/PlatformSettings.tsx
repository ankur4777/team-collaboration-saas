import {useEffect,useRef,useState,type FormEvent} from 'react';
import {api,type PlatformConfiguration,type PlatformConfigurationInput} from './api';
import Brand from './Brand';

const currencies=['INR','CAD','AUD','USD','GBP','EUR'];
const errorText=(e:unknown)=>e instanceof Error?e.message:'Request failed';
function editable(r:PlatformConfiguration):PlatformConfigurationInput{
  return {platform_name:r.platform_name,issuer_name:r.issuer_name,support_email:r.support_email,business_website:r.business_website,default_currency:r.default_currency};
}

export default function PlatformSettings({onSaved}:{onSaved:(r:PlatformConfiguration)=>void}){
  const [record,setRecord]=useState<PlatformConfiguration|null>(null),[values,setValues]=useState<PlatformConfigurationInput|null>(null),[error,setError]=useState(''),[notice,setNotice]=useState(''),[version,setVersion]=useState(0),[busy,setBusy]=useState(false);
  const lock=useRef(false);
  useEffect(()=>{let active=true;setError('');setRecord(null);setValues(null);api.platformSettings().then(r=>{if(active){setRecord(r);setValues(editable(r));}}).catch(e=>{if(active)setError(errorText(e));});return()=>{active=false;};},[version]);
  function update<K extends keyof PlatformConfigurationInput>(key:K,value:PlatformConfigurationInput[K]){setValues(v=>v?{...v,[key]:value}:null);}
  async function save(e:FormEvent){
    e.preventDefault();if(!values||lock.current)return;
    lock.current=true;setBusy(true);setError('');setNotice('');
    try{const next=await api.updatePlatformSettings(values);setRecord(next);setValues(editable(next));onSaved(next);setNotice('Platform settings saved.');}
    catch(e){setError(errorText(e));}finally{lock.current=false;setBusy(false);}
  }
  const dirty=!!(record&&values&&JSON.stringify(editable(record))!==JSON.stringify(values));
  return <section className="pa-report-panel"><div className="pa-heading"><div><div className="pa-eyebrow">SYSTEM ADMINISTRATION</div><h1>Platform settings</h1><p>Manage provider branding and commercial defaults.</p></div><button className="outline-button" type="button" disabled={busy} onClick={()=>{if(!dirty||window.confirm('Discard unsaved changes?')){setNotice('');setVersion(v=>v+1);}}}>Refresh</button></div>
  {error&&<p className="pa-error" role="alert">{error}</p>}{notice&&<p className="pa-info" role="status">{notice}</p>}{!values&&!error&&<p role="status">Loading settings…</p>}
  {record&&values&&<form onSubmit={save}><h3>Provider identity</h3><label>Platform display name<input required maxLength={80} value={values.platform_name} onChange={e=>update('platform_name',e.target.value)} disabled={busy}/><small>Shown in the Super Admin console.</small></label><div className="pa-info"><small>Brand preview</small><Brand name={values.platform_name||'TeamWorkspace'}/></div><label>Support contact email<input type="email" maxLength={254} value={values.support_email} onChange={e=>update('support_email',e.target.value)} disabled={busy}/></label><label>Business website<input type="url" maxLength={250} value={values.business_website} onChange={e=>update('business_website',e.target.value)} disabled={busy}/></label><p className="pa-renewal-description">Contact details are stored for provider reference.</p>
  <h3>Billing defaults</h3><label>Invoice issuer name<input maxLength={140} value={values.issuer_name} onChange={e=>update('issuer_name',e.target.value)} disabled={busy}/><small>Blank uses the server-configured issuer. Current effective issuer: {record.effective_issuer_name}. Existing invoices are unchanged.</small></label><label>Default currency<select value={values.default_currency} onChange={e=>update('default_currency',e.target.value)} disabled={busy}>{currencies.map(c=><option key={c}>{c}</option>)}</select><small>Preselected for new invoices and new plans; individual currencies can still be changed.</small></label>
  <h3>Server configuration</h3><p className="pa-info">Server timezone: {record.server_timezone}. Infrastructure settings, email credentials and maintenance controls remain managed on the server.</p><small>Last saved: {record.updated_at?new Date(record.updated_at).toLocaleString():'Using default configuration'}</small><div className="pa-heading-actions"><button type="submit" className="primary-button" disabled={busy||!dirty}>{busy?'Saving…':'Save settings'}</button><button type="button" className="outline-button" disabled={busy||!dirty} onClick={()=>{setValues(editable(record));setNotice('');}}>Discard changes</button></div></form>}</section>;
}
