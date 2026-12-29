import {lastPageKey,readLastPage,saveLastPage} from './lastPage';
import {useLogoutConfirmation} from './LogoutConfirmation';
import { useAutoDismissMessage } from './useAutoDismissMessage';
import {useCallback,useEffect,useRef,useState,type FormEvent} from 'react';
import {Building2,Users,ShieldCheck,LogOut,Home,SlidersHorizontal,CalendarClock,Receipt,ChartNoAxesCombined,Headset,Wallet,Menu,X,Package,Settings,Bell,ClipboardList,DatabaseBackup,Trash2} from 'lucide-react';
import {api,type Session,type CompanyLicense,type PlatformCompany,type PlatformAudit,type LicenseStatus,type PlatformConfiguration,type SubscriptionPlan} from './api';
import './PlatformAdmin.css';
import Brand from './Brand';
import CompanyBrandingEditor from './CompanyBrandingEditor';
import {CompanyDirectory,UserDirectory,type DirectoryMode} from './ProviderDirectory';
import RenewalPanel from './RenewalPanel';
import {browserTimeZone} from './browserTimeZone';
import {ScheduleTimeZone} from './ScheduleTimeZone';
import BillingPanel from './BillingPanel';
import {ProviderSubscriptionRequests} from './WorkspaceBillingTools';
import {CompanyUsagePanel,RevenuePanel} from './ProviderReports';
import SupportPanel from './SupportPanel';
import ProviderOverview from './ProviderOverview';
import SubscriptionPlans from './SubscriptionPlans';
import PlatformSettings from './PlatformSettings';
import PlatformNotifications from './PlatformNotifications';
import PlatformSecurity from './PlatformSecurity';
import PlatformAuditLogs from './PlatformAuditLogs';
import PlatformBackups from './PlatformBackups';
import CompanyAccessPanel from './CompanyAccessPanel';
import ModuleAccessEditor,{moduleOptions,modulePolicyChanged,moduleChangeMessage} from './ModuleAccessEditor';
import DeletedGroupsPanel from './DeletedGroupsPanel';
import PlatformReportsHome from './PlatformReportsHome';
import CompanyAdminDashboardPreview from './CompanyAdminDashboardPreview';

const modules=moduleOptions;
const statuses=['unassigned','trial','active','suspended','cancelled'];
const countryDialingCodes=[
  {country:'Afghanistan',code:'+93'},{country:'Albania',code:'+355'},{country:'Algeria',code:'+213'},{country:'Andorra',code:'+376'},{country:'Angola',code:'+244'},
  {country:'Argentina',code:'+54'},{country:'Armenia',code:'+374'},{country:'Australia',code:'+61'},{country:'Austria',code:'+43'},{country:'Azerbaijan',code:'+994'},
  {country:'Bahrain',code:'+973'},{country:'Bangladesh',code:'+880'},{country:'Belarus',code:'+375'},{country:'Belgium',code:'+32'},{country:'Bhutan',code:'+975'},
  {country:'Bolivia',code:'+591'},{country:'Bosnia and Herzegovina',code:'+387'},{country:'Botswana',code:'+267'},{country:'Brazil',code:'+55'},{country:'Brunei',code:'+673'},
  {country:'Bulgaria',code:'+359'},{country:'Cambodia',code:'+855'},{country:'Cameroon',code:'+237'},{country:'Canada / United States',code:'+1'},{country:'Chile',code:'+56'},
  {country:'China',code:'+86'},{country:'Colombia',code:'+57'},{country:'Costa Rica',code:'+506'},{country:'Croatia',code:'+385'},{country:'Cyprus',code:'+357'},
  {country:'Czechia',code:'+420'},{country:'Denmark',code:'+45'},{country:'Ecuador',code:'+593'},{country:'Egypt',code:'+20'},
  {country:'Estonia',code:'+372'},{country:'Ethiopia',code:'+251'},{country:'Finland',code:'+358'},{country:'France',code:'+33'},{country:'Georgia',code:'+995'},
  {country:'Germany',code:'+49'},{country:'Ghana',code:'+233'},{country:'Greece',code:'+30'},{country:'Hong Kong',code:'+852'},{country:'Hungary',code:'+36'},
  {country:'Iceland',code:'+354'},{country:'India',code:'+91'},{country:'Indonesia',code:'+62'},{country:'Iran',code:'+98'},{country:'Iraq',code:'+964'},
  {country:'Ireland',code:'+353'},{country:'Israel',code:'+972'},{country:'Italy',code:'+39'},{country:'Japan',code:'+81'},{country:'Jordan',code:'+962'},
  {country:'Kazakhstan / Russia',code:'+7'},{country:'Kenya',code:'+254'},{country:'Kuwait',code:'+965'},{country:'Lebanon',code:'+961'},{country:'Malaysia',code:'+60'},
  {country:'Maldives',code:'+960'},{country:'Malta',code:'+356'},{country:'Mauritius',code:'+230'},{country:'Mexico',code:'+52'},{country:'Monaco',code:'+377'},
  {country:'Mongolia',code:'+976'},{country:'Morocco',code:'+212'},{country:'Myanmar',code:'+95'},{country:'Nepal',code:'+977'},{country:'Netherlands',code:'+31'},
  {country:'New Zealand',code:'+64'},{country:'Nigeria',code:'+234'},{country:'North Macedonia',code:'+389'},{country:'Norway',code:'+47'},{country:'Oman',code:'+968'},
  {country:'Pakistan',code:'+92'},{country:'Panama',code:'+507'},{country:'Peru',code:'+51'},{country:'Philippines',code:'+63'},{country:'Poland',code:'+48'},
  {country:'Portugal',code:'+351'},{country:'Qatar',code:'+974'},{country:'Romania',code:'+40'},{country:'Saudi Arabia',code:'+966'},{country:'Singapore',code:'+65'},
  {country:'Slovakia',code:'+421'},{country:'Slovenia',code:'+386'},{country:'South Africa',code:'+27'},{country:'South Korea',code:'+82'},{country:'Spain',code:'+34'},
  {country:'Sri Lanka',code:'+94'},{country:'Sweden',code:'+46'},{country:'Switzerland',code:'+41'},{country:'Taiwan',code:'+886'},{country:'Tanzania',code:'+255'},
  {country:'Thailand',code:'+66'},{country:'Tunisia',code:'+216'},{country:'Turkey',code:'+90'},{country:'Ukraine',code:'+380'},{country:'United Arab Emirates',code:'+971'},
  {country:'United Kingdom',code:'+44'},{country:'Uruguay',code:'+598'},{country:'Uzbekistan',code:'+998'},{country:'Venezuela',code:'+58'},{country:'Vietnam',code:'+84'},
] as const;
const countryFlags:Record<string,string>={
  'Afghanistan':'🇦🇫','Albania':'🇦🇱','Algeria':'🇩🇿','Andorra':'🇦🇩','Angola':'🇦🇴','Argentina':'🇦🇷','Armenia':'🇦🇲','Australia':'🇦🇺','Austria':'🇦🇹','Azerbaijan':'🇦🇿',
  'Bahrain':'🇧🇭','Bangladesh':'🇧🇩','Belarus':'🇧🇾','Belgium':'🇧🇪','Bhutan':'🇧🇹','Bolivia':'🇧🇴','Bosnia and Herzegovina':'🇧🇦','Botswana':'🇧🇼','Brazil':'🇧🇷','Brunei':'🇧🇳',
  'Bulgaria':'🇧🇬','Cambodia':'🇰🇭','Cameroon':'🇨🇲','Canada / United States':'🇨🇦 / 🇺🇸','Chile':'🇨🇱','China':'🇨🇳','Colombia':'🇨🇴','Costa Rica':'🇨🇷','Croatia':'🇭🇷','Cyprus':'🇨🇾',
  'Czechia':'🇨🇿','Denmark':'🇩🇰','Ecuador':'🇪🇨','Egypt':'🇪🇬','Estonia':'🇪🇪','Ethiopia':'🇪🇹','Finland':'🇫🇮','France':'🇫🇷','Georgia':'🇬🇪','Germany':'🇩🇪','Ghana':'🇬🇭','Greece':'🇬🇷',
  'Hong Kong':'🇭🇰','Hungary':'🇭🇺','Iceland':'🇮🇸','India':'🇮🇳','Indonesia':'🇮🇩','Iran':'🇮🇷','Iraq':'🇮🇶','Ireland':'🇮🇪','Israel':'🇮🇱','Italy':'🇮🇹','Japan':'🇯🇵','Jordan':'🇯🇴',
  'Kazakhstan / Russia':'🇰🇿 / 🇷🇺','Kenya':'🇰🇪','Kuwait':'🇰🇼','Lebanon':'🇱🇧','Malaysia':'🇲🇾','Maldives':'🇲🇻','Malta':'🇲🇹','Mauritius':'🇲🇺','Mexico':'🇲🇽','Monaco':'🇲🇨',
  'Mongolia':'🇲🇳','Morocco':'🇲🇦','Myanmar':'🇲🇲','Nepal':'🇳🇵','Netherlands':'🇳🇱','New Zealand':'🇳🇿','Nigeria':'🇳🇬','North Macedonia':'🇲🇰','Norway':'🇳🇴','Oman':'🇴🇲','Pakistan':'🇵🇰',
  'Panama':'🇵🇦','Peru':'🇵🇪','Philippines':'🇵🇭','Poland':'🇵🇱','Portugal':'🇵🇹','Qatar':'🇶🇦','Romania':'🇷🇴','Saudi Arabia':'🇸🇦','Singapore':'🇸🇬','Slovakia':'🇸🇰','Slovenia':'🇸🇮',
  'South Africa':'🇿🇦','South Korea':'🇰🇷','Spain':'🇪🇸','Sri Lanka':'🇱🇰','Sweden':'🇸🇪','Switzerland':'🇨🇭','Taiwan':'🇹🇼','Tanzania':'🇹🇿','Thailand':'🇹🇭','Tunisia':'🇹🇳','Turkey':'🇹🇷',
  'Ukraine':'🇺🇦','United Arab Emirates':'🇦🇪','United Kingdom':'🇬🇧','Uruguay':'🇺🇾','Uzbekistan':'🇺🇿','Venezuela':'🇻🇪','Vietnam':'🇻🇳',
};
const fresh=():CompanyLicense=>({contact_email:'',country:'',country_code:'',phone:'',website:'',tax_number:'',address:'',plan:'',status:'unassigned',seat_limit:null,starts_on:null,ends_on:null,starts_time:null,ends_time:null,time_zone:browserTimeZone(),billing_cycle:'monthly',modules:modules.map(([key])=>key),enforce_modules:true});
const message=(e:unknown)=>e instanceof Error?e.message:'Request failed';
const title=(s:string)=>s.charAt(0).toUpperCase()+s.slice(1);
const localDateTime=(zone:string)=>{
  const parts=new Intl.DateTimeFormat('en-GB',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(new Date());
  const part=(type:string)=>parts.find(row=>row.type===type)?.value||'00';
  return {date:`${part('year')}-${part('month')}-${part('day')}`,time:`${part('hour')}:${part('minute')}`};
};
const addBillingCycle=(date:string,cycle:'monthly'|'yearly')=>{
  if(!date)return '';
  const [year,month,day]=date.split('-').map(Number);
  const targetMonth=month+(cycle==='yearly'?12:1);
  const first=new Date(Date.UTC(year,targetMonth-1,1));
  const lastDay=new Date(Date.UTC(first.getUTCFullYear(),first.getUTCMonth()+1,0)).getUTCDate();
  return `${first.getUTCFullYear()}-${String(first.getUTCMonth()+1).padStart(2,'0')}-${String(Math.min(day,lastDay)).padStart(2,'0')}`;
};


export default function PlatformAdmin({session,onSession}:{session:Session|null;onSession:(s:Session|null)=>void}){
  const [email,setEmail]=useState(''),[password,setPassword]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState('');
  async function login(e:FormEvent){e.preventDefault();setBusy(true);setError('');try{const next=await api.login(email,password);setPassword('');onSession(next);}catch(e){setError(message(e));}finally{setBusy(false);}}
  const {requestLogout:logout,logoutDialog}=useLogoutConfirmation(()=>onSession(null));
  if(session?.user.is_platform_admin)return <><Dashboard key={session.user.id} session={session} onLogout={logout}/>{logoutDialog}</>;
  return <main className="pa-login"><div className="pa-login-card"><Brand/><div className="pa-mark"><ShieldCheck/></div><div className="pa-eyebrow">TEAMWORKSPACE / PLATFORM ADMINISTRATION</div><h1>Super Admin sign in</h1><p>Restricted to authorized platform administrators.</p>{error&&<p className="pa-error" role="alert">{error}</p>}
  {session?<><p role="alert">This is a company workspace account, not a Super Admin account. Sign out and use the account created with createsuperuser.</p><button className="primary-button" disabled={busy} onClick={()=>void logout()}>Sign out</button><a href="/">Return to workspace</a></>:<form onSubmit={login}><label>Administrator email<input type="email" value={email} autoComplete="username" onChange={e=>setEmail(e.target.value)} required/></label><label>Password<input type="password" value={password} autoComplete="current-password" onChange={e=>setPassword(e.target.value)} required/></label><button className="primary-button" disabled={busy}>{busy?'Signing in…':'Sign in'}</button><a href="/forgot-password">Forgot password?</a><a href="/">Company workspace sign in</a></form>}</div>{logoutDialog}</main>;
}
type EditorTab='profile'|'subscription'|'modules'|'renewal'|'requests'|'billing'|'usage'|'access'|'audit';
type Section='overview'|'reports'|DirectoryMode|'users'|'support'|'revenue'|'plans'|'settings'|'notifications'|'security'|'audit'|'backups'|'deleted-groups';
const navigation=[{id:'overview',label:'Overview',icon:Home},{id:'companies',label:'Companies',icon:Building2},{id:'users',label:'Users',icon:Users},{id:'modules',label:'Module settings',icon:SlidersHorizontal},{id:'plans',label:'Subscription plans',icon:Package},{id:'subscriptions',label:'Subscriptions',icon:CalendarClock},{id:'billing',label:'Billing & invoices',icon:Receipt},{id:'usage',label:'Usage analytics',icon:ChartNoAxesCombined},{id:'support',label:'Support tickets',icon:Headset},{id:'revenue',label:'Revenue reports',icon:Wallet},{id:'deleted-groups',label:'Deleted chats & groups',icon:Trash2},{id:'notifications',label:'Notifications',icon:Bell},{id:'security',label:'Security management',icon:ShieldCheck},{id:'audit',label:'Audit logs',icon:ClipboardList},{id:'reports',label:'Reports',icon:ChartNoAxesCombined},{id:'backups',label:'Backup & recovery',icon:DatabaseBackup},{id:'settings',label:'Platform settings',icon:Settings}] as const;
const navigationGroups:{label:string;ids:Section[]}[]=[
  {label:'Workspace management',ids:['overview','companies','users','modules']},
  {label:'Subscriptions & finance',ids:['plans','subscriptions','billing']},
  {label:'Reports & support',ids:['reports','usage','revenue','support']},
  {label:'Security & maintenance',ids:['notifications','security','audit','deleted-groups','backups','settings']},
];
const sectionTabs:Record<DirectoryMode,EditorTab>={companies:'profile',modules:'modules',subscriptions:'subscription',billing:'billing',usage:'usage'};
const editorSections:{label:string;tabs:{id:EditorTab;label:string;description:string}[]}[]=[
  {label:'Company',tabs:[{id:'profile',label:'Profile',description:'Business identity and contact information.'},{id:'access',label:'Admin access',description:'Company administrator accounts and invitations.'},{id:'modules',label:'Module access',description:'Control which workspace modules the company can use.'}]},
  {label:'Subscription & billing',tabs:[{id:'subscription',label:'Subscription',description:'Manage the plan, seat limit, license status and validity.'},{id:'renewal',label:'Renewal',description:'Extend subscription validity. No payment is collected here.'},{id:'requests',label:'Requests',description:'Review requests to renew, change plans or add seats.'},{id:'billing',label:'Billing',description:'Create invoices, verify payments and manage recurring billing.'}]},
  {label:'Activity',tabs:[{id:'usage',label:'Usage',description:'Review company usage and employee activity.'},{id:'audit',label:'Audit',description:'Review recorded administrative changes.'}]},
];

function Dashboard({session,onLogout}:{session:Session;onLogout:()=>void}){
  const pageKey=lastPageKey(session.user.id,null,true);
  const [section,setSection]=useState<Section>(()=>readLastPage(pageKey,page=>navigation.some(item=>item.id===page)) as Section),[mobile,setMobile]=useState(false),[version,setVersion]=useState(0);
  useEffect(()=>{saveLastPage(pageKey,section);},[pageKey,section]);
  const [editor,setEditor]=useState<{company:PlatformCompany|null;tab:EditorTab}|null>(null),[notice,setNotice]=useState('');
  useAutoDismissMessage(notice, setNotice);
  const [previewCompany,setPreviewCompany]=useState<PlatformCompany|null>(null);
  const [configuration,setConfiguration]=useState<PlatformConfiguration|null>(null);
  useEffect(()=>{let active=true;api.platformSettings().then(r=>{if(active)setConfiguration(r);}).catch(()=>{});return()=>{active=false;};},[]);
  useEffect(()=>{
    if(!mobile)return;
    const closeOnEscape=(event:KeyboardEvent)=>{if(event.key==='Escape')setMobile(false);};
    window.addEventListener('keydown',closeOnEscape);
    return()=>window.removeEventListener('keydown',closeOnEscape);
  },[mobile]);
  const defaultCurrency=configuration?.default_currency||'CAD';
  const refresh=()=>setVersion(v=>v+1);
  const current=navigation.find(n=>n.id===section)!;
  const open=(company:PlatformCompany,tab:EditorTab)=>{setNotice('');setEditor({company,tab});};
  return <div className="pa-layout pa-admin-shell">
    <header className="pa-global-header"><div className="pa-global-brand"><button className="pa-mobile-menu" type="button" aria-label={mobile?"Close navigation":"Open navigation"} aria-expanded={mobile} aria-controls="provider-sidebar" onClick={()=>setMobile(v=>!v)}>{mobile?<X size={20}/>:<Menu size={20}/>}</button><strong>Admin Workspace</strong><Brand name={configuration?.platform_name}/></div><div className="pa-global-user"><span>{session.user.full_name}</span><span className="pa-avatar" aria-label="Platform administrator">{session.user.full_name.split(/\s+/).slice(0,2).map(s=>s[0]?.toUpperCase()).join('')||'SA'}</span><button type="button" className="outline-button" onClick={onLogout}><LogOut size={15}/> Sign out</button></div></header>
    <aside id="provider-sidebar" className={'pa-sidebar '+(mobile?'mobile-open':'')} aria-label="Super Admin sidebar">
      <div className="pa-sidebar-scroll">
        <div className="pa-sidebar-context">
          <span className="pa-sidebar-context-icon"><ShieldCheck size={19}/></span>
          <div><strong>{configuration?.platform_name||'TeamWorkspace'}</strong><small>Super Admin workspace</small></div>
        </div>
        <nav className="pa-section-nav pa-grouped-nav" aria-label="Provider navigation">{navigationGroups.map(group=><div className="pa-nav-group" key={group.label}><div className="pa-sidebar-label">{group.label}</div>{group.ids.map(id=>navigation.find(item=>item.id===id)!).map(item=><button key={item.id} type="button" className={'pa-nav '+(section===item.id?'selected':'')} aria-current={section===item.id?'page':undefined} onClick={()=>{setSection(item.id);setPreviewCompany(null);setNotice('');setMobile(false);}}><item.icon size={18}/><span>{item.label}</span></button>)}</div>)}</nav>
        <div className="pa-sidebar-note"><span>Powered by</span><strong className="pa-powered-brand">SHABDD <b>TECHNOLOGY</b></strong><small>{configuration?.platform_name||'TeamWorkspace'} · Provider console</small><small>Deleted group history is retained for platform audit.</small></div>
      </div>
      <div className="pa-sidebar-account">
        <span className="pa-sidebar-context-icon" aria-hidden="true"><ShieldCheck size={18}/></span>
        <div><strong>{session.user.full_name}</strong><small>{session.user.email}</small></div>
        <button type="button" className="pa-sidebar-signout" onClick={onLogout} aria-label="Sign out" title="Sign out"><LogOut size={17}/></button>
      </div>
    </aside>
    {mobile&&<button type="button" className="pa-sidebar-shade" aria-label="Close navigation overlay" onClick={()=>setMobile(false)}/>}
    <main className="pa-main"><section className="pa-content"><div className="pa-breadcrumb">Administration <span>›</span> {previewCompany?'Companies › Admin dashboard':current.label}</div>{notice&&<div role="status" aria-live="polite" className="pa-success-toast"><span>{notice}</span><button type="button" aria-label="Dismiss confirmation" onClick={()=>setNotice('')}><X size={16}/></button></div>}
    {previewCompany?<CompanyAdminDashboardPreview company={previewCompany} onClose={()=>setPreviewCompany(null)}/>
    :section==='overview'?<ProviderOverview key={version} onNavigate={setSection} onNew={()=>{setSection('companies');setEditor({company:null,tab:'profile'});}} onManage={row=>open(row,'profile')} onRenewals={()=>setSection('subscriptions')}/>
    :section==='users'?<UserDirectory key={version}/>
    :section==='reports'?<PlatformReportsHome onNavigate={setSection}/>
    :section==='support'?<SupportPanel provider/>
    :section==='revenue'?<RevenuePanel/>
    :section==='plans'?<SubscriptionPlans defaultCurrency={defaultCurrency}/>
    :section==='settings'?<PlatformSettings onSaved={setConfiguration}/>
    :section==='notifications'?<PlatformNotifications onNavigate={setSection}/>
    :section==='security'?<PlatformSecurity/>
    :section==='audit'?<PlatformAuditLogs/>
    :section==='backups'?<PlatformBackups/>
    :section==='deleted-groups'?<DeletedGroupsPanel platform/>
    :<CompanyDirectory key={section+':'+version} mode={section} onNew={()=>setEditor({company:null,tab:'profile'})} onManage={row=>open(row,sectionTabs[section])} onViewDashboard={row=>setPreviewCompany(row)}/>}
    </section></main>
    {editor&&<CompanyEditor key={(editor.company?.id||'new')+editor.tab} company={editor.company} initialTab={editor.tab} defaultCurrency={defaultCurrency} configuration={configuration} onClose={()=>{setEditor(null);refresh();}} onSaved={msg=>{setNotice(msg);setEditor(null);refresh();}}/>}
  </div>;
}
function CompanyEditor({company,initialTab,defaultCurrency,configuration,onClose,onSaved}:{company:PlatformCompany|null;initialTab:EditorTab;defaultCurrency:string;configuration:PlatformConfiguration|null;onClose:()=>void;onSaved:(msg:string)=>void}){
  const [tab,setTab]=useState<EditorTab>(initialTab);
  const [values,setValues]=useState<CompanyLicense>(()=>company?{contact_email:company.contact_email,country:company.country||'',country_code:company.country_code||'',phone:company.phone||'',website:company.website||'',tax_number:company.tax_number||'',address:company.address||'',plan:company.plan,status:company.status,seat_limit:company.seat_limit,starts_on:company.starts_on,ends_on:company.ends_on,starts_time:company.starts_time||null,ends_time:company.ends_time||null,time_zone:company.time_zone||browserTimeZone(),billing_cycle:company.billing_cycle||'monthly',modules:company.modules,enforce_modules:company.enforce_modules??false}:fresh());
  const [name,setName]=useState(company?.name||''),[owner,setOwner]=useState(company?.pending_owner_email||company?.contact_email||''),[audit,setAudit]=useState<PlatformAudit[]>([]),[auditError,setAuditError]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState('');
  const [countryCodeOpen,setCountryCodeOpen]=useState(false),[countryCodeSearch,setCountryCodeSearch]=useState('');
  const [planOptions,setPlanOptions]=useState<SubscriptionPlan[]>([]),[plansLoading,setPlansLoading]=useState(!company),[plansError,setPlansError]=useState('');
  const countryCodePicker=useRef<HTMLDivElement>(null);
  const lock=useRef(false);
  useEffect(()=>{if(company){setPlansLoading(false);return;}let active=true;setPlansLoading(true);api.subscriptionPlans().then(result=>{if(active)setPlanOptions(result.items);}).catch(reason=>{if(active)setPlansError(message(reason));}).finally(()=>{if(active)setPlansLoading(false);});return()=>{active=false;};},[company]);
  useEffect(()=>{if(!countryCodeOpen)return;const close=(event:MouseEvent)=>{if(!countryCodePicker.current?.contains(event.target as Node)){setCountryCodeOpen(false);setCountryCodeSearch('');}};document.addEventListener('mousedown',close);return()=>document.removeEventListener('mousedown',close);},[countryCodeOpen]);
  const filteredCountryCodes=countryDialingCodes.filter(item=>item.country.toLowerCase().includes(countryCodeSearch.toLowerCase())||item.code.includes(countryCodeSearch.trim()));
  const update=<K extends keyof CompanyLicense>(key:K,value:CompanyLicense[K])=>setValues(old=>({...old,[key]:value}));
  function choosePlan(planName:string){
    const plan=planOptions.find(row=>row.name===planName);
    if(!plan){
      if(!planName&&!company){setValues(old=>({...old,plan:'',status:'unassigned',seat_limit:null,starts_on:null,ends_on:null,starts_time:null,ends_time:null,modules:modules.map(([key])=>key),enforce_modules:true}));}
      else update('plan',planName);
      return;
    }
    const zone=values.time_zone||browserTimeZone();
    const start=localDateTime(zone);
    setValues(old=>({...old,plan:plan.name,status:'active',seat_limit:plan.seat_limit,modules:plan.modules,enforce_modules:plan.enforce_modules,billing_cycle:old.billing_cycle||'monthly',starts_on:start.date,starts_time:start.time,ends_on:addBillingCycle(start.date,old.billing_cycle||'monthly'),ends_time:start.time,time_zone:zone}));
  }
  function changeBillingCycle(cycle:'monthly'|'yearly'){
    setValues(old=>{
      if(!old.plan)return {...old,billing_cycle:cycle};
      const start=old.starts_on||localDateTime(old.time_zone||browserTimeZone()).date;
      const startTime=old.starts_time||localDateTime(old.time_zone||browserTimeZone()).time;
      return {...old,billing_cycle:cycle,starts_on:start,starts_time:startTime,ends_on:addBillingCycle(start,cycle),ends_time:startTime};
    });
  }
  function changeTimeZone(zone:string){setValues(old=>({...old,time_zone:zone}));}
  const loadAudit=useCallback(()=>{if(!company)return;api.platformCompany(company.id).then(r=>setAudit(r.audit)).catch(e=>setAuditError(message(e)));},[company]);
  useEffect(loadAudit,[loadAudit]);
  async function save(e:FormEvent){e.preventDefault();if(lock.current)return;if(company&&tab==='modules'){if(!modulePolicyChanged(company,values))return;const confirmation=moduleChangeMessage(company,values);if(confirmation&&!window.confirm(confirmation))return;}if(company&&tab==='subscription'&&values.status!==company.status&&['suspended','cancelled'].includes(values.status)&&!window.confirm('This change blocks company workspace access. Existing data is retained. Continue?'))return;lock.current=true;setBusy(true);setError('');try{if(company){const payload:Partial<CompanyLicense>&{name?:string}={};if(tab==='modules'){payload.modules=values.modules;payload.enforce_modules=values.enforce_modules;}else if(tab==='subscription'){const {plan,status,seat_limit,billing_cycle,starts_on,ends_on,starts_time,ends_time,time_zone}=values;Object.assign(payload,{plan,status,seat_limit,billing_cycle,starts_on,ends_on,starts_time,ends_time,time_zone});}else{const {contact_email,country,country_code,phone,website,tax_number,address}=values;Object.assign(payload,{name:name.trim(),contact_email,country,country_code,phone,website,tax_number,address});}await api.updatePlatformCompany(company.id,payload);onSaved(tab==='modules'?'Company module permissions saved successfully.':'Company changes saved successfully.');}else{const r=await api.createPlatformCompany({...values,contact_email:values.contact_email||owner,name:name.trim(),owner_email:owner.trim()});onSaved(r.invitation_sent?`Company created successfully. Administrator invitation sent to ${owner.trim()}.`:'Company created successfully, but the administrator invitation email could not be sent. Open Manage to resend it.');}}catch(e){setError(message(e));}finally{lock.current=false;setBusy(false);}}
  return <div className="pa-overlay"><section className="pa-editor pa-company-editor" role="dialog" aria-modal="true" aria-label={company?'Manage company':'Add company'}><header><div><div className="pa-eyebrow">COMPANY RECORD</div><h2>{company?company.name:'Add company'}</h2></div><button type="button" className="outline-button" disabled={busy} onClick={onClose}>Close</button></header>{company&&<nav className="pa-editor-tabs pa-company-tabs" aria-label="Company details">{editorSections.map(group=><div className="pa-company-tab-group" key={group.label}><span>{group.label}</span><div>{group.tabs.map(t=><button type="button" disabled={busy} key={t.id} className={tab===t.id?'selected':''} aria-current={tab===t.id?'page':undefined} onClick={()=>{setError('');setTab(t.id);}}>{t.label}</button>)}</div></div>)}</nav>}
  {company&&tab!=='access'&&<div className="pa-company-summary"><div><span>Workspace status</span><strong className={'pa-status '+company.effective_status}>{title(company.effective_status)}</strong></div><div><span>Employees / seats</span><strong>{company.employee_count} / {company.seat_limit??'Unlimited'}</strong></div><div><span>Teams</span><strong>{company.team_count}</strong></div><div><span>Admin access</span><strong>{company.onboarding_status==='ready'?'Active':company.onboarding_status==='invited'?'Pending':'Needs review'}</strong></div></div>}
  {company&&<div className="pa-section-intro"><strong>{editorSections.flatMap(group=>group.tabs).find(t=>t.id===tab)?.label}</strong><p>{editorSections.flatMap(group=>group.tabs).find(t=>t.id===tab)?.description}</p></div>}
  {(tab==='profile'||tab==='subscription'||tab==='modules')&&<form onSubmit={save}>
  {error&&<p role="alert" className="pa-error">{error}</p>}
  {tab==='profile'&&<><label>Legal / company name<input autoFocus required maxLength={140} value={name} onChange={e=>setName(e.target.value)}/></label>{!company&&<label>Company administrator email<input type="email" required value={owner} onChange={e=>setOwner(e.target.value)}/></label>}
  <label>Business contact email<input type="email" value={values.contact_email} onChange={e=>update('contact_email',e.target.value)}/></label><div className="pa-fields"><label>Country<input maxLength={80} value={values.country||''} onChange={e=>update('country',e.target.value)}/></label><div className="pa-country-code-field"><span className="pa-country-code-label" id="pa-country-code-label">Country dialing code</span><div className="pa-country-code-picker" ref={countryCodePicker} onKeyDown={e=>{if(e.key==='Escape'){setCountryCodeOpen(false);setCountryCodeSearch('');}}}><button type="button" className="pa-country-code-trigger" aria-labelledby="pa-country-code-label" aria-haspopup="listbox" aria-expanded={countryCodeOpen} onClick={()=>setCountryCodeOpen(open=>!open)}><span>{values.country_code||'Select code'}</span><span className="pa-country-code-chevron" aria-hidden="true">▾</span></button>{countryCodeOpen&&<div className="pa-country-code-menu"><input className="pa-country-code-search" autoFocus aria-label="Search country or dialing code" placeholder="Search country or code" value={countryCodeSearch} onChange={e=>setCountryCodeSearch(e.target.value)}/><div className="pa-country-code-options" role="listbox" aria-labelledby="pa-country-code-label">{values.country_code&&!countryDialingCodes.some(item=>item.code===values.country_code)&&<button type="button" role="option" aria-selected="true" className="pa-country-code-option" onClick={()=>{setCountryCodeOpen(false);setCountryCodeSearch('');}}><span className="pa-country-flag">🏳️</span><span>{values.country_code}</span></button>}{filteredCountryCodes.map(item=><button type="button" role="option" aria-selected={item.code===values.country_code} title={item.country} aria-label={`${item.country} ${item.code}`} className="pa-country-code-option" key={item.country} onClick={()=>{update('country_code',item.code);setCountryCodeOpen(false);setCountryCodeSearch('');}}><span className="pa-country-flag">{countryFlags[item.country]||'🏳️'}</span><span>{item.code}</span></button>)}</div>{filteredCountryCodes.length===0&&<p className="pa-country-code-empty">No matching country or code</p>}</div>}</div></div><label>Phone number<input inputMode="numeric" maxLength={15} pattern="[0-9]{4,15}" value={values.phone||''} onChange={e=>update('phone',e.target.value.replace(/[^0-9]/g,''))}/></label><label>Website<input type="url" placeholder="https://example.com" maxLength={250} value={values.website||''} onChange={e=>update('website',e.target.value)}/></label><label>GST / Tax number<input maxLength={60} value={values.tax_number||''} onChange={e=>update('tax_number',e.target.value)}/></label></div><label>Business address<textarea maxLength={500} value={values.address||''} onChange={e=>update('address',e.target.value)}/></label></>}
  {(!company||tab==='subscription')&&<>{!company&&<h3>Initial subscription</h3>}<div className="pa-fields">
  {!company?<label>Plan name<select value={values.plan} disabled={plansLoading} onChange={e=>choosePlan(e.target.value)}><option value="">{plansLoading?'Loading plans…':planOptions.length?'No plan (unassigned)':'No saved plans yet'}</option>{planOptions.map(plan=><option key={plan.id} value={plan.name} disabled={!plan.is_active}>{plan.name}{plan.is_active?'': ' · Inactive'} · {plan.currency} {plan.monthly_price}/month · {plan.currency} {plan.yearly_price}/year</option>)}</select>{plansError&&<small className="pa-error" role="alert">{plansError}</small>}</label>:<label>Plan name<input maxLength={80} placeholder="e.g. Business" value={values.plan} onChange={e=>update('plan',e.target.value)}/></label>}
  <label>License status<select value={values.status} onChange={e=>update('status',e.target.value as LicenseStatus)}>{statuses.map(s=><option key={s} value={s}>{title(s)}</option>)}</select></label>
  <label>Allocated seats<input type="number" min={Math.max(1,company?.employee_count??0)} max={1000000} value={values.seat_limit??''} onChange={e=>update('seat_limit',e.target.value?Number(e.target.value):null)}/><small>Includes administrators and all employees. Leave blank for unlimited.</small></label>
  <label>Billing cycle<select value={values.billing_cycle||'monthly'} onChange={e=>changeBillingCycle(e.target.value as 'monthly'|'yearly')}><option value="monthly">Monthly</option><option value="yearly">Yearly</option></select></label>
  <label>Start date<input type="date" value={values.starts_on||''} onChange={e=>update('starts_on',e.target.value||null)}/></label>
  <label>Start time<input type="time" value={values.starts_time?.slice(0,5)||''} onChange={e=>update('starts_time',e.target.value||null)}/></label>
  <label>End date<input type="date" min={values.starts_on||undefined} value={values.ends_on||''} onChange={e=>update('ends_on',e.target.value||null)}/></label>
  <label>End time<input type="time" value={values.ends_time?.slice(0,5)||''} onChange={e=>update('ends_time',e.target.value||null)}/><small>Leave blank for validity through the end of the selected date.</small></label>
  {(values.starts_on||values.ends_on)&&<ScheduleTimeZone id="subscription-time-zones" value={values.time_zone||browserTimeZone()} onChange={changeTimeZone} disabled={busy}/>}
  </div></>}
  {(!company||tab==='modules')&&<ModuleAccessEditor value={values} disabled={busy} onChange={policy=>setValues(old=>({...old,...policy}))}/>}
  <button type="submit" className="primary-button" disabled={busy||Boolean(company&&tab==='modules'&&!modulePolicyChanged(company,values))}>{busy?'Saving…':company?(tab==='modules'?'Save module permissions':tab==='subscription'?'Save subscription':'Save company profile'):'Create company & invite administrator'}</button></form>}
  {company&&tab==='profile'&&<section className="pa-company-branding"><CompanyBrandingEditor key={company.id} companyId={company.id} onSaved={()=>loadAudit()}/></section>}
   {company&&tab==='requests'&&<ProviderSubscriptionRequests companyId={company.id}/>}{company&&tab==='renewal'&&<RenewalPanel company={company} busy={busy} onRenewed={msg=>onSaved(msg)}/>}{company&&tab==='billing'&&<BillingPanel key={company.id} companyId={company.id} companyName={company.name} companyEmail={company.contact_email} companyPhone={company.phone?[company.country_code,company.phone].filter(Boolean).join(' '):''} companyAddress={company.address||''} companyTaxId={company.tax_number||''} companyContactName={company.owner_names?.length===1?company.owner_names[0]:''} companyCountry={company.country||''} companyWebsite={company.website||''} issuerEmail={configuration?.support_email||''} issuerWebsite={configuration?.business_website||''} issuerName={configuration?.effective_issuer_name||''} defaultCurrency={defaultCurrency} onChanged={loadAudit}/>} {company&&tab==='usage'&&<CompanyUsagePanel companyId={company.id}/>} {company&&tab==='access'&&<CompanyAccessPanel company={company} onChanged={()=>{loadAudit();}}/>}{company&&tab==='audit'&&<section><h3>Recent administrative activity</h3>{auditError&&<p role="alert">{auditError}</p>}{!audit.length&&!auditError&&<p>No recorded changes yet.</p>}{audit.map((row,i)=><div className="pa-audit" key={row.created_at+i}><strong>{row.action.replace(/_/g,' ')}</strong><small>{row.actor} · {new Date(row.created_at).toLocaleString()}</small><small>Fields: {Object.keys(row.changes).join(', ')||'—'}</small></div>)}</section>}</section></div>;
}
