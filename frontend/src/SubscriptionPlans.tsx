import {subscribeWorkspaceRefresh} from './useWorkspaceLiveRefresh';
import {useEffect,useRef,useState,type FormEvent} from 'react';
import {api,type SubscriptionPlan,type SubscriptionPlanInput,type PlatformCompany} from './api';
import ModuleAccessEditor,{moduleOptions,effectiveModuleKeys} from './ModuleAccessEditor';
import {CompanyUserFilter} from './ProviderDirectory';

const currencies=['INR','CAD','AUD','USD','GBP','EUR'];
const fresh=(currency='CAD'):SubscriptionPlanInput=>({name:'',description:'',currency,monthly_price:'0',yearly_price:'0',seat_limit:null,storage_limit_mib:null,modules:moduleOptions.map(([key])=>key),enforce_modules:true,is_active:true});
const errorText=(e:unknown)=>e instanceof Error?e.message:'Request failed';

export default function SubscriptionPlans({defaultCurrency='CAD'}:{defaultCurrency?:string}){
  const [plans,setPlans]=useState<SubscriptionPlan[]>([]),[version,setVersion]=useState(0),[loading,setLoading]=useState(true);
  const [edit,setEdit]=useState<string|null>(null),[values,setValues]=useState<SubscriptionPlanInput>(()=>fresh(defaultCurrency));
  const [assign,setAssign]=useState<SubscriptionPlan|null>(null),[companyId,setCompanyId]=useState(''),[company,setCompany]=useState<PlatformCompany|null>(null),[cycle,setCycle]=useState<'monthly'|'yearly'>('monthly');
  const [query,setQuery]=useState(''),[filter,setFilter]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState(''),[companyError,setCompanyError]=useState('');
  const lock=useRef(false);
  const editorRef=useRef<HTMLElement>(null);
  useEffect(()=>{if(edit)editorRef.current?.scrollIntoView({block:'start'});},[edit]);
  useEffect(()=>{let active=true;setLoading(true);const refresh=async()=>{try{const r=await api.subscriptionPlans();if(active)setPlans(r.items);}catch(e){if(active)setError(errorText(e));}finally{if(active)setLoading(false);}};void refresh();const stop=subscribeWorkspaceRefresh(refresh,30000);return()=>{active=false;stop();};},[version]);
  useEffect(()=>{let active=true;setCompany(null);setCompanyError('');if(companyId)api.platformCompany(companyId).then(r=>{if(active)setCompany(r.company);}).catch(e=>{if(active)setCompanyError(errorText(e));});return()=>{active=false;};},[companyId]);
  const update=<K extends keyof SubscriptionPlanInput>(key:K,value:SubscriptionPlanInput[K])=>setValues(old=>({...old,[key]:value}));
  async function run(fn:()=>Promise<void>){if(lock.current)return;lock.current=true;setBusy(true);setError('');setNotice('');try{await fn();setVersion(v=>v+1);}catch(e){setError(errorText(e));}finally{lock.current=false;setBusy(false);}}
  function openEditor(plan?:SubscriptionPlan){setAssign(null);setError('');setNotice('');setEdit(plan?.id||'new');if(plan){const {id,created_at,updated_at,...input}=plan;void id;void created_at;void updated_at;setValues(input);}else setValues(fresh(defaultCurrency));}
  function save(e:FormEvent){e.preventDefault();if(!edit)return;void run(async()=>{const input={...values,name:values.name.trim(),description:values.description.trim()};if(edit==='new')await api.createSubscriptionPlan(input);else await api.updateSubscriptionPlan(edit,input);setEdit(null);setNotice('Subscription plan saved. Existing company subscriptions are unchanged.');});}
  function toggle(plan:SubscriptionPlan){if(!window.confirm((plan.is_active?'Deactivate':'Activate')+' '+plan.name+'? Existing company subscriptions are unchanged.'))return;void run(async()=>{await api.updateSubscriptionPlan(plan.id,{is_active:!plan.is_active});setNotice('Plan status updated.');});}
  function apply(e:FormEvent){e.preventDefault();if(!assign||!company||company.id!==companyId)return;if(!window.confirm('Apply '+assign.name+' to '+company.name+'? This replaces its seat limit and module permissions. Dates and subscription status stay unchanged. No invoice or payment is created.'))return;void run(async()=>{const result=await api.applySubscriptionPlan(company.id,assign.id,cycle);setNotice('Applied '+assign.name+' to '+result.name+'. Review subscription dates and status in Companies.');setAssign(null);setCompanyId('');});}
  const filtered=plans.filter(p=>(!filter||(filter==='active'?p.is_active:!p.is_active))&&(p.name+' '+p.description+' '+p.currency).toLowerCase().includes(query.trim().toLowerCase()));
  return <div className="pa-revenue"><div className="pa-heading"><div><div className="pa-eyebrow">SUBSCRIPTION CATALOG</div><h1>Subscription plans</h1><p>Create reusable pricing and access templates for company subscriptions.</p></div><div className="pa-heading-actions"><button type="button" className="outline-button" disabled={busy||loading} onClick={()=>{setError('');setVersion(v=>v+1);}}>Refresh</button><button type="button" className="primary-button" disabled={busy} onClick={()=>openEditor()}>New plan</button></div></div>
  {error&&!edit&&<p role="alert" className="pa-error">{error}</p>}{notice&&<p role="status" className="pa-info">{notice}</p>}
  <div className="pa-metric-grid">{[['Total plans',plans.length],['Active plans',plans.filter(p=>p.is_active).length],['Inactive plans',plans.filter(p=>!p.is_active).length]].map(([label,n])=><div className="pa-stat" key={label}><span>{label}</span><strong>{n}</strong></div>)}</div>
  <p className="pa-info">Plan changes are not retroactive. Applying a plan copies seat limits and module permissions to the selected company. Prices and storage allowance are reference values; there is no automatic billing or storage quota enforcement.</p>
  <div className="pa-report-filters"><label>Search plans<input value={query} onChange={e=>setQuery(e.target.value)} placeholder="Name, description or currency"/></label><label>Status<select value={filter} onChange={e=>setFilter(e.target.value)}><option value="">All plans</option><option value="active">Active</option><option value="inactive">Inactive</option></select></label></div>
  <section className="pa-table-card pa-table-scroll"><table><thead><tr><th>Plan</th><th>Monthly</th><th>Yearly</th><th>Seats</th><th>Storage (MiB)</th><th>Modules</th><th>Status</th><th>Actions</th></tr></thead><tbody>{filtered.map(p=><tr key={p.id}><td><strong>{p.name}</strong><small>{p.description}</small></td><td>{p.currency} {p.monthly_price}</td><td>{p.currency} {p.yearly_price}</td><td>{p.seat_limit??'Unlimited'}</td><td>{p.storage_limit_mib??'Not specified'}</td><td>{effectiveModuleKeys(p).length} / {moduleOptions.length}</td><td>{p.is_active?'Active':'Inactive'}</td><td><div className="pa-heading-actions"><button className="outline-button" disabled={busy} onClick={()=>openEditor(p)}>Edit</button><button className="outline-button" disabled={busy} onClick={()=>toggle(p)}>{p.is_active?'Deactivate':'Activate'}</button><button className="primary-button" disabled={busy||!p.is_active} onClick={()=>{setEdit(null);setCompanyId('');setCycle('monthly');setAssign(p);setError('');setNotice('');}}>Apply to company</button></div></td></tr>)}</tbody></table>{loading?<p role="status" className="pa-loading">Loading plans…</p>:!filtered.length&&<p className="pa-loading">No matching subscription plans.</p>}</section>
  {edit&&<section ref={editorRef} className="pa-report-panel pa-plan-editor" aria-labelledby="pa-plan-title">
    <header className="pa-plan-header">
      <div><div className="pa-eyebrow">PLAN CONFIGURATION</div><h2 id="pa-plan-title">{edit==='new'?'Create subscription plan':'Edit subscription plan'}</h2><p>Define pricing, employee limits and module access for this subscription template.</p></div>
      <button type="button" className="outline-button" disabled={busy} onClick={()=>{setEdit(null);setError('');}}>Cancel</button>
    </header>
    <form className="pa-plan-form" onSubmit={save} aria-busy={busy}>
      {error&&<p role="alert" className="pa-error">{error}</p>}
      <section className="pa-plan-block" aria-labelledby="pa-plan-details">
        <div className="pa-plan-section-title"><span aria-hidden="true">01</span><div><h3 id="pa-plan-details">Plan details</h3><p>Give your subscription template a clear name and description.</p></div></div>
        <div className="pa-plan-grid">
          <label className="pa-plan-field pa-plan-span">Plan name *<input required disabled={busy} maxLength={80} placeholder="e.g. Professional" value={values.name} onChange={e=>update('name',e.target.value)}/></label>
          <label className="pa-plan-field pa-plan-span">Description<textarea disabled={busy} maxLength={500} rows={3} placeholder="Describe the plan and its included benefits" value={values.description} onChange={e=>update('description',e.target.value)}/><small>{values.description.length} / 500 characters</small></label>
        </div>
      </section>
      <section className="pa-plan-block" aria-labelledby="pa-plan-pricing">
        <div className="pa-plan-section-title"><span aria-hidden="true">02</span><div><h3 id="pa-plan-pricing">Pricing</h3><p>Set the currency and reference prices for each billing cycle.</p></div></div>
        <div className="pa-plan-grid pa-plan-grid-three">
          <label className="pa-plan-field">Currency<select disabled={busy} value={values.currency} onChange={e=>update('currency',e.target.value)}>{currencies.map(c=><option key={c}>{c}</option>)}</select></label>
          <label className="pa-plan-field">Monthly price ({values.currency}) *<input disabled={busy} required type="number" min="0" max="9999999999.99" step="0.01" value={values.monthly_price} onChange={e=>update('monthly_price',e.target.value)}/></label>
          <label className="pa-plan-field">Yearly price ({values.currency}) *<input disabled={busy} required type="number" min="0" max="9999999999.99" step="0.01" value={values.yearly_price} onChange={e=>update('yearly_price',e.target.value)}/></label>
        </div>
      </section>
      <section className="pa-plan-block" aria-labelledby="pa-plan-limits">
        <div className="pa-plan-section-title"><span aria-hidden="true">03</span><div><h3 id="pa-plan-limits">Usage limits</h3><p>Configure the employee capacity and reference storage allowance.</p></div></div>
        <div className="pa-plan-grid">
          <label className="pa-plan-field">Employee seat limit<input disabled={busy} type="number" min="1" max="1000000" placeholder="Unlimited" value={values.seat_limit??''} onChange={e=>update('seat_limit',e.target.value?Number(e.target.value):null)}/><small>Leave blank for unlimited employees.</small></label>
          <label className="pa-plan-field">Storage allowance (MiB)<input disabled={busy} type="number" min="1" max="2147483647" placeholder="Not specified" value={values.storage_limit_mib??''} onChange={e=>update('storage_limit_mib',e.target.value?Number(e.target.value):null)}/><small>Reference only; blank means unspecified.</small></label>
        </div>
      </section>
      <section className="pa-plan-block pa-plan-modules" aria-labelledby="pa-plan-access">
        <div className="pa-plan-section-title"><span aria-hidden="true">04</span><div><h3 id="pa-plan-access">Module access</h3><p>Choose the permissions copied to a company when this plan is applied.</p></div></div>
        <ModuleAccessEditor value={values} disabled={busy} onChange={policy=>setValues(old=>({...old,...policy,enforce_modules:Boolean(policy.enforce_modules)}))}/>
      </section>
      <section className="pa-plan-block" aria-labelledby="pa-plan-state">
        <div className="pa-plan-section-title"><span aria-hidden="true">05</span><div><h3 id="pa-plan-state">Plan availability</h3><p>Choose whether this plan can be applied to companies.</p></div></div>
        <label className="pa-plan-status"><input type="checkbox" disabled={busy} checked={values.is_active} onChange={e=>update('is_active',e.target.checked)}/><span><strong>Active plan</strong><small>Inactive plans cannot be newly applied to companies. Existing subscriptions remain unchanged.</small></span></label>
      </section>
      <footer className="pa-plan-footer"><p>Saving a plan does not change existing company subscriptions.</p><div className="pa-plan-footer-actions"><button type="button" className="outline-button" disabled={busy} onClick={()=>{setEdit(null);setError('');}}>Cancel</button><button type="submit" className="primary-button" disabled={busy}>{busy?'Saving…':edit==='new'?'Create plan':'Save changes'}</button></div></footer>
    </form>
  </section>}
  {assign&&<section className="pa-report-panel"><div className="pa-report-head"><h2>Apply {assign.name} to a company</h2><button type="button" className="outline-button" disabled={busy} onClick={()=>setAssign(null)}>Cancel</button></div><CompanyUserFilter value={companyId} onChange={id=>{setCompany(null);setCompanyId(id);}}/>{companyError&&<p role="alert" className="pa-error">{companyError}</p>}<form onSubmit={apply}><label>Billing cycle (quote only)<select disabled={busy} value={cycle} onChange={e=>setCycle(e.target.value as 'monthly'|'yearly')}><option value="monthly">Monthly</option><option value="yearly">Yearly</option></select></label><p className="pa-info">Quoted price: {assign.currency} {cycle==='monthly'?assign.monthly_price:assign.yearly_price}. Seats: {assign.seat_limit??'Unlimited'}. Modules permitted: {effectiveModuleKeys(assign).length}.</p>{company&&company.id===companyId&&<p>Current company: {company.name} · {company.plan||'Unassigned'} · {company.employee_count} employees · {company.effective_status}.</p>}{company&&company.id===companyId&&assign.seat_limit!==null&&assign.seat_limit<company.employee_count&&<p role="alert" className="pa-error">This plan has fewer seats than the company currently uses.</p>}<button type="submit" className="primary-button" disabled={busy||!company||company.id!==companyId||(assign.seat_limit!==null&&assign.seat_limit<company.employee_count)}>Apply plan</button></form></section>}</div>;
}
