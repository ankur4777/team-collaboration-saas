import {useEffect,useRef,useState,type FormEvent} from 'react';
import {api,type PlatformConfiguration,type PlatformConfigurationInput} from './api';
import Brand from './Brand';
import {Building2,CreditCard,RefreshCw,RotateCcw,Save,Server} from 'lucide-react';
import './PlatformSettings.css';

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
  return <section className="pa-report-panel pa-platform-settings">
    <div className="pa-heading">
      <div>
        <div className="pa-eyebrow">SYSTEM ADMINISTRATION</div>
        <h1>Platform settings</h1>
        <p>Manage provider branding and commercial defaults.</p>
      </div>
      <button className="outline-button" type="button" disabled={busy}
        onClick={()=>{if(!dirty||window.confirm('Discard unsaved changes?')){setNotice('');setVersion(v=>v+1);}}}>
        <RefreshCw size={15}/> Refresh
      </button>
    </div>

    {error&&<p className="pa-error" role="alert">{error}</p>}
    {notice&&<p className="pa-info" role="status">{notice}</p>}
    {!values&&!error&&<p className="pa-loading" role="status">Loading platform settings…</p>}

    {record&&values&&<form className="pa-settings-form" onSubmit={save}>
      <section className="pa-settings-card">
        <div className="pa-settings-section-head">
          <span className="pa-settings-section-icon"><Building2 size={19}/></span>
          <div><h2>Provider identity</h2><p>Set the name and contact details shown in the Super Admin console.</p></div>
        </div>
        <div className="pa-settings-grid">
          <label className="pa-settings-field">Platform display name
            <input required maxLength={80} value={values.platform_name} onChange={e=>update('platform_name',e.target.value)} disabled={busy}/>
            <small>Shown in the Super Admin console and brand preview.</small>
          </label>
          <label className="pa-settings-field">Support contact email
            <input type="email" maxLength={254} value={values.support_email} onChange={e=>update('support_email',e.target.value)} disabled={busy} placeholder="support@example.com"/>
            <small>Contact address for provider support.</small>
          </label>
          <label className="pa-settings-field">Business website
            <input type="url" maxLength={250} value={values.business_website} onChange={e=>update('business_website',e.target.value)} disabled={busy} placeholder="https://example.com"/>
            <small>Provider website shown with your organization details.</small>
          </label>
        </div>
        <div className="pa-settings-brand-preview"><small>Brand preview</small><Brand name={values.platform_name||'TeamWorkspace'}/></div>
        <p className="pa-settings-note">Contact details are stored for provider reference.</p>
      </section>

      <section className="pa-settings-card">
        <div className="pa-settings-section-head">
          <span className="pa-settings-section-icon"><CreditCard size={19}/></span>
          <div><h2>Billing defaults</h2><p>Choose the defaults used when creating new invoices and plans.</p></div>
        </div>
        <div className="pa-settings-grid">
          <label className="pa-settings-field">Invoice issuer name
            <input maxLength={140} value={values.issuer_name} onChange={e=>update('issuer_name',e.target.value)} disabled={busy} placeholder="Use server-configured issuer"/>
            <small>Blank uses the server-configured issuer. Current effective issuer: {record.effective_issuer_name}.</small>
          </label>
          <label className="pa-settings-field">Default currency
            <select value={values.default_currency} onChange={e=>update('default_currency',e.target.value)} disabled={busy}>
              {currencies.map(currency=><option key={currency} value={currency}>{currency}</option>)}
            </select>
            <small>Used for new invoices and plans. Individual currencies can still be changed.</small>
          </label>
        </div>
        <p className="pa-settings-note">Changes affect new invoices only; existing invoices remain unchanged.</p>
      </section>

      <section className="pa-settings-card">
        <div className="pa-settings-section-head">
          <span className="pa-settings-section-icon"><Server size={19}/></span>
          <div><h2>Server configuration</h2><p>Infrastructure-level settings are managed on the server.</p></div>
        </div>
        <p className="pa-settings-server-note"><Server size={16}/><span>Server timezone: <strong>{record.server_timezone}</strong>. Email credentials, maintenance controls and infrastructure settings remain managed on the server.</span></p>
      </section>

      <div className="pa-settings-saved">
        <span>Last saved: {record.updated_at?new Date(record.updated_at).toLocaleString():'Using default configuration'}</span>
        {dirty&&<span>Unsaved changes</span>}
      </div>
      <div className="pa-settings-actions">
        <button type="button" className="outline-button" disabled={busy||!dirty} onClick={()=>{setValues(editable(record));setNotice('');}}>
          <RotateCcw size={15}/> Discard changes
        </button>
        <button type="submit" className="primary-button" disabled={busy||!dirty}>
          <Save size={15}/>{busy?'Saving…':'Save settings'}
        </button>
      </div>
    </form>}
  </section>;
}
