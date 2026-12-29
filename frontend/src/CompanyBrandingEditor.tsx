import {useEffect,useRef,useState,type FormEvent} from 'react';
import {api,type CompanyBranding} from './api';
import {Palette,ImagePlus} from 'lucide-react';
import Brand from './Brand';
import './CompanyBrandingEditor.css';

export default function CompanyBrandingEditor({companyId,onSaved}:{companyId?:string;onSaved?:(result:CompanyBranding)=>void}){
  const [branding,setBranding]=useState<CompanyBranding|null>(null),[color,setColor]=useState('#172033'),[file,setFile]=useState<File|null>(null),[preview,setPreview]=useState<string|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
  const live=useRef(false),lock=useRef(false),input=useRef<HTMLInputElement>(null);
  useEffect(()=>{live.current=true;let active=true;setBranding(null);setFile(null);setError('');setNotice('');
    api.companyBranding(companyId).then(result=>{if(active){setBranding(result);setColor(result.name_color||'#172033');}}).catch(e=>{if(active)setError(e instanceof Error?e.message:'Could not load company branding.');});
    return()=>{active=false;live.current=false;};
  },[companyId]);
  useEffect(()=>{if(!file){setPreview(null);return;}const url=URL.createObjectURL(file);setPreview(url);return()=>URL.revokeObjectURL(url);},[file]);
  async function save(event:FormEvent){
    event.preventDefault();if(!branding||lock.current)return;lock.current=true;setBusy(true);setError('');setNotice('');
    try{const result=await api.saveCompanyBranding(color,file||undefined,companyId);if(live.current){setBranding(result);setColor(result.name_color);setFile(null);if(input.current)input.current.value='';setNotice('Company branding saved.');onSaved?.(result);}}
    catch(e){if(live.current)setError(e instanceof Error?e.message:'Could not save company branding.');}
    finally{lock.current=false;if(live.current)setBusy(false);}
  }
  return <div className="company-branding-editor"><div className="company-branding-heading"><Palette size={19}/><div><h2>Company branding</h2><p>Customize the sidebar logo and company name color independently of the workspace theme.</p></div></div>
    {error&&<p className="settings-error" role="alert">{error}</p>}
    {branding?<form onSubmit={save}>
      <div className="company-branding-preview"><Brand name={branding.name} nameColor={color} logoUrl={preview||branding.logo_url}/></div>
      <label className="company-brand-color">Company name text color <input type="color" aria-label="Company name text color" value={color} onChange={e=>setColor(e.target.value)} disabled={busy}/><span>{color.toUpperCase()}</span></label>
      <label className="company-brand-file"><ImagePlus size={17}/>Company logo<input ref={input} type="file" accept="image/png,image/jpeg,image/webp" disabled={busy} onChange={e=>{const chosen=e.target.files?.[0]||null;if(chosen&&(!chosen.size||chosen.size>2*1024*1024)){setError('Choose an image up to 2 MB.');e.target.value='';setFile(null);return;}setFile(chosen);setError('');}}/></label>
      <small>PNG, JPEG or WebP · Up to 2 MB</small>
      {notice&&<p className="settings-success" role="status">{notice}</p>}
      <div className="company-brand-actions"><button type="button" className="outline-button" disabled={busy} onClick={()=>setColor('#172033')}>Reset name color</button><button type="submit" className="primary-button" disabled={busy}>{busy?'Saving…':'Save company branding'}</button></div>
    </form>:!error?<p role="status">Loading company branding…</p>:null}
  </div>;
}
