import {EmployeeMeta} from './EmployeeIdentity';
import {DEFAULT_WORKSPACE_ACCENT,WORKSPACE_ACCENT_CHANGED,isWorkspaceAccent,applyWorkspaceAccent,beginWorkspaceAccentEdit,isWorkspaceAccentEditing} from './workspaceAccent';
import { useEffect, useRef, useState, type FormEvent, type CSSProperties } from 'react';
import { Bell, CheckCircle2, KeyRound, LockKeyhole, MailCheck, ShieldCheck, Laptop, RefreshCw, Palette, Trash2, ArrowRight, Receipt, Eye, EyeOff } from 'lucide-react';
import { api, type AccountDeviceSession, type NotificationPreferences, type Person, type SubscriptionAccess } from './api';

import {SubscriptionSummary} from './SubscriptionSummary';
import SupportPanel from './SupportPanel';
import BackgroundCallsSettings from './BackgroundCallsSettings';
import './AccountSettingsLayout.css';
import {isAndroidWorkspaceApp} from './androidAlerts';

function PasswordField({label,value,onChange,autoComplete,minLength}:{label:string;value:string;onChange:(value:string)=>void;autoComplete:'current-password'|'new-password';minLength?:number}){
  const [visible,setVisible]=useState(false);
  useEffect(()=>{if(!value)setVisible(false);},[value]);
  return <label>{label}<span style={{position:'relative',display:'block'}}>
    <input type={visible?'text':'password'} autoComplete={autoComplete} required minLength={minLength} value={value} onChange={e=>onChange(e.target.value)} style={{paddingRight:42,width:'100%',boxSizing:'border-box'}}/>
    <button type="button" aria-label={`${visible?'Hide':'Show'} ${label.toLowerCase()}`} aria-pressed={visible} title={visible?'Hide password':'Show password'} onClick={()=>setVisible(v=>!v)} style={{position:'absolute',right:6,top:'50%',transform:'translateY(-50%)',display:'inline-flex',alignItems:'center',justifyContent:'center',width:30,height:30,padding:0,border:0,background:'transparent',color:'inherit',cursor:'pointer'}}>{visible?<EyeOff size={17}/>:<Eye size={17}/>}</button>
  </span></label>;
}

const initialPrefs:NotificationPreferences={direct_chats:true,group_chats:true,team_channels:true,task_notifications:true,meeting_notifications:true,sound_enabled:false,desktop_notifications:false};
const options: Array<{key:keyof NotificationPreferences;title:string;description:string}>=[
  {key:'direct_chats',title:'Direct messages',description:'Show unread direct conversations in the notification bell.'},
  {key:'group_chats',title:'Group chats',description:'Show unread group conversations in the notification bell.'},
  {key:'team_channels',title:'Team channels',description:'Show unread team channels in the notification bell.'},
  {key:'task_notifications',title:'Task updates',description:'Show new task assignments and task view updates.'},
  {key:'meeting_notifications',title:'Meeting updates',description:'Show meeting invitations, changes, cancellations and reminders.'},
  {key:'sound_enabled',title:'Notification sound',description:'Play a brief sound when a new workspace alert arrives.'},
  {key:'desktop_notifications',title:'Desktop notifications',description:'Show system notifications when you switch away from TeamWorkspace or minimize it.'},
];

interface Props{
  workspaceId:string|null;
  workspaceName:string;
  workspaceLogoUrl?:string|null;
  onBrandingSaved:(logoUrl:string|null)=>void;
  subscription?:SubscriptionAccess;
  user:Person;
  onPreferencesSaved:()=>void;
  canManageTheme:boolean;
  onOpenDeletedGroupHistory:()=>void;
  onOpenInvoiceHistory?:()=>void;
}
function errorText(err:unknown) {return err instanceof Error?err.message:'Something went wrong';}
function deviceName(agent:string){
  const browser = /Edg\//.test(agent)?'Edge':/Firefox\//.test(agent)?'Firefox':/Chrome\//.test(agent)?'Chrome':/Safari\//.test(agent)?'Safari':'Browser';
  const platform = /Windows/.test(agent)?'Windows':/Macintosh/.test(agent)?'macOS':/Android/.test(agent)?'Android':/iPhone|iPad/.test(agent)?'iOS':'Unknown device';
  return `${browser} · ${platform}`;
}
function dateTime(value:string){return new Date(value).toLocaleString();}

export default function SettingsPanel({workspaceId,workspaceName,workspaceLogoUrl,onBrandingSaved,subscription,user,onPreferencesSaved,canManageTheme,onOpenDeletedGroupHistory,onOpenInvoiceHistory}:Props){
  const [prefs,setPrefs]=useState<NotificationPreferences>(initialPrefs);
  const [loading,setLoading]=useState(true);
  const [saving,setSaving]=useState(false);
  const [preferencesMessage,setPreferencesMessage]=useState('');
  const [preferencesError,setPreferencesError]=useState('');
  const [currentPassword,setCurrentPassword]=useState('');
  const [newPassword,setNewPassword]=useState('');
  const [repeatPassword,setRepeatPassword]=useState('');
  const [changing,setChanging]=useState(false);
  const [passwordMessage,setPasswordMessage]=useState('');
  const [passwordError,setPasswordError]=useState('');
  const [resending,setResending]=useState(false);
  const [verifyMessage,setVerifyMessage]=useState('');
  const [devices,setDevices]=useState<AccountDeviceSession[]>([]);
  const [devicesLoading,setDevicesLoading]=useState(true);
  const [deviceBusy,setDeviceBusy]=useState<string|null>(null);
  const [deviceMessage,setDeviceMessage]=useState('');
  const [deviceError,setDeviceError]=useState('');
  const [themeColor,setThemeColor]=useState(()=>{const applied=document.documentElement.style.getPropertyValue('--workspace-accent').trim();return isWorkspaceAccent(applied)?applied:DEFAULT_WORKSPACE_ACCENT;});
  const [themeSaving,setThemeSaving]=useState(false);
  const [themeMessage,setThemeMessage]=useState('');
  const [themeError,setThemeError]=useState('');
  const [logoSaving,setLogoSaving]=useState(false);
  const [logoMessage,setLogoMessage]=useState('');
  const [logoError,setLogoError]=useState('');
  const logoInput=useRef<HTMLInputElement>(null);

  const themeRequest=useRef(0);
  const themeQueue=useRef<Promise<void>>(Promise.resolve());
  const themeWorkspace=useRef(workspaceId);
  themeWorkspace.current=workspaceId;

  function persistTheme(color:string){
    if(!workspaceId)return;
    const target=workspaceId, requestId=++themeRequest.current;
    const finishEdit=beginWorkspaceAccentEdit();
    setThemeSaving(true);setThemeError('');setThemeMessage('');
    themeQueue.current=themeQueue.current.catch(()=>{}).then(async()=>{
      if(themeWorkspace.current!==target||requestId!==themeRequest.current)return;
      try{
        const result=await api.saveOrganizationTheme(color);
        if(themeWorkspace.current!==target||requestId!==themeRequest.current)return;
        const saved=result.primary_color.toLowerCase();
        setThemeColor(saved);
        applyWorkspaceAccent(saved,target);
        setThemeMessage('Company colors saved for this workspace.');
      }catch(e){
        if(themeWorkspace.current===target&&requestId===themeRequest.current){
          setThemeError(errorText(e));
          try{
            const current=await api.organizationTheme();
            if(themeWorkspace.current===target&&requestId===themeRequest.current&&isWorkspaceAccent(current.primary_color)){
              setThemeColor(current.primary_color.toLowerCase());
              applyWorkspaceAccent(current.primary_color,target);
            }
          }catch{/* The next workspace sync will restore the saved color. */}
        }
      }finally{
        if(themeWorkspace.current===target&&requestId===themeRequest.current)setThemeSaving(false);
      }
    }).finally(finishEdit);
  }

  async function saveCompanyLogo(file:File|null){
    if(!file)return;
    setLogoSaving(true);setLogoError('');setLogoMessage('');
    try{
      const result=await api.updateOrganizationLogo(file);
      onBrandingSaved(result.logo_url);
      setLogoMessage('Company logo saved for all workspace members.');
      if(logoInput.current)logoInput.current.value='';
    }catch(e){setLogoError(errorText(e));}
    finally{setLogoSaving(false);}
  }

  function saveTheme(e:FormEvent){
    e.preventDefault();persistTheme(themeColor);
  }

  function previewTheme(color:string){
    setThemeColor(color);
    applyWorkspaceAccent(color);
    persistTheme(color);
  }

  useEffect(()=>{
    const update=(event:Event)=>{
      const detail=(event as CustomEvent<{color:string;workspaceId?:string}>).detail;
      if(detail?.workspaceId===workspaceId&&!isWorkspaceAccentEditing()&&isWorkspaceAccent(detail.color))setThemeColor(detail.color);
    };
    window.addEventListener(WORKSPACE_ACCENT_CHANGED,update);
    return()=>window.removeEventListener(WORKSPACE_ACCENT_CHANGED,update);
  },[workspaceId]);

  useEffect(()=>{
    let active=true;
    const requestId=++themeRequest.current;
    setThemeSaving(false);setThemeError('');setThemeMessage('');
    if(workspaceId)void api.organizationTheme().then(theme=>{
      if(!active||requestId!==themeRequest.current||isWorkspaceAccentEditing()||!isWorkspaceAccent(theme.primary_color))return;
      const saved=theme.primary_color.toLowerCase();
      setThemeColor(saved);
      applyWorkspaceAccent(saved,workspaceId);
    }).catch(e=>{if(active&&requestId===themeRequest.current)setThemeError(errorText(e));});
    return()=>{active=false;};
  },[workspaceId]);

  useEffect(()=>{
    let active=true;
    setLoading(true);setPreferencesError('');setPreferencesMessage('');setPrefs(initialPrefs);
    if(!workspaceId){setLoading(false);return()=>{active=false;};}
    void api.notificationPreferences().then(data=>{if(active)setPrefs(data);})
      .catch(e=>{if(active)setPreferencesError(errorText(e));})
      .finally(()=>{if(active)setLoading(false);});
    return()=>{active=false;};
  },[workspaceId]);

  useEffect(()=>{
    let active=true;
    void api.activeSessions().then(rows=>{if(active)setDevices(rows);})
      .catch(e=>{if(active)setDeviceError(errorText(e));})
      .finally(()=>{if(active)setDevicesLoading(false);});
    return()=>{active=false;};
  },[]);

  async function refreshDevices(){
    try{
      const rows=await api.activeSessions();
      setDevices(rows);
      setDeviceError('');
    }catch(e){setDeviceError(errorText(e));}
  }
  async function endDevice(device:AccountDeviceSession){
    if(device.current||deviceBusy||!window.confirm('Sign out this device?'))return;
    setDeviceBusy(device.id);setDeviceError('');setDeviceMessage('');
    try{
      await api.signOutDevice(device.id);
      setDeviceMessage('The selected device was signed out.');
      await refreshDevices();
    }catch(e){setDeviceError(errorText(e));}
    finally{setDeviceBusy(null);}
  }
  async function endOtherDevices(){
    if(deviceBusy||!window.confirm('Sign out all other browsers and devices?'))return;
    setDeviceBusy('others');setDeviceError('');setDeviceMessage('');
    try{
      const result=await api.signOutOtherDevices();
      setDeviceMessage(result.detail);
      await refreshDevices();
    }catch(e){setDeviceError(errorText(e));}
    finally{setDeviceBusy(null);}
  }
  async function savePreferences(e:FormEvent){
    e.preventDefault();if(saving||loading)return;
    setSaving(true);setPreferencesError('');setPreferencesMessage('');
    try{
      const result=await api.saveNotificationPreferences(prefs);
      setPrefs(result);
      setPreferencesMessage('Notification settings saved for this workspace.');
      onPreferencesSaved();
    }catch(e){setPreferencesError(errorText(e));}
    finally{setSaving(false);}
  }
  async function changePassword(e:FormEvent){
    e.preventDefault();if(changing)return;
    setPasswordError('');setPasswordMessage('');
    if(newPassword!==repeatPassword){setPasswordError('New passwords do not match.');return;}
    if(newPassword.length<10){setPasswordError('Use at least 10 characters.');return;}
    setChanging(true);
    try{
      const result=await api.changePassword(currentPassword,newPassword);
      setPasswordMessage(result.detail);
      setCurrentPassword('');setNewPassword('');setRepeatPassword('');
      void refreshDevices();
    }catch(e){setPasswordError(errorText(e));}
    finally{setChanging(false);}
  }
  async function resend(){
    setResending(true);setVerifyMessage('');
    try{const result=await api.resendVerification();setVerifyMessage(result.detail);}
    catch(e){setVerifyMessage(errorText(e));}
    finally{setResending(false);}
  }
  return <div className="settings-page account-settings-page">
    <div className="settings-title"><div className="eyebrow">WORKSPACE / SETTINGS</div><h1>Account & notifications</h1>
      <p>Manage your personal security and notification choices for {workspaceName}.</p></div>
    {canManageTheme&&subscription&&<SubscriptionSummary subscription={subscription}/>}
    {canManageTheme&&onOpenInvoiceHistory&&<section className="settings-card">
      <div className="settings-card-head"><Receipt size={19}/><div><h2>Billing &amp; invoice history</h2><p>View invoices issued to this company, payment status and downloadable receipts.</p></div></div>
      <button type="button" className="outline-button" onClick={onOpenInvoiceHistory}>Open invoice history <ArrowRight size={16}/></button>
    </section>}
    {canManageTheme&&<section className="settings-card theme-settings">
      <div className="settings-card-head"><Palette size={19}/><div><h2>Company color palette</h2><p>Choose the main accent color for {workspaceName}. Changes are saved automatically for all workspace members.</p></div></div>
      <form onSubmit={saveTheme}>
        <div className="theme-palette" aria-label="Choose a company color">
          {[['#f00018','Red'],['#2563eb','Blue'],['#7c3aed','Violet'],['#059669','Green'],['#ea580c','Orange'],['#0f766e','Teal']].map(([color,label])=><button key={color} type="button" className={`theme-swatch${themeColor===color?' selected':''}`} style={{'--swatch':color} as CSSProperties} aria-label={`${label} color`} aria-pressed={themeColor===color} onClick={()=>previewTheme(color)}/>)}
        </div>
        <label className="theme-custom-color">Custom color<input type="color" value={themeColor} onChange={e=>previewTheme(e.target.value)}/><span>{themeColor.toUpperCase()}</span></label>
        {themeError&&<p className="settings-error" role="alert">{themeError}</p>}{themeMessage&&<p className="settings-success" role="status">{themeMessage}</p>}
        <button type="submit" className="primary-button" disabled={themeSaving}>{themeSaving?'Saving…':'Save company colors'}</button>
        <div className="company-logo-settings">
          <div className="company-logo-preview" aria-label="Current company logo">
            {workspaceLogoUrl?<img src={workspaceLogoUrl} alt="" onError={event=>{event.currentTarget.hidden=true;}}/>:<Palette size={20}/>}
          </div>
          <label className="company-logo-upload">Company logo
            <input ref={logoInput} type="file" accept="image/png,image/jpeg,image/webp" disabled={logoSaving} onChange={event=>void saveCompanyLogo(event.target.files?.[0]||null)}/>
          </label>
          <small>PNG, JPEG or WebP · up to 2 MB. Your logo appears beside the company name for all workspace members.</small>
        </div>
        {logoError&&<p className="settings-error" role="alert">{logoError}</p>}{logoMessage&&<p className="settings-success" role="status">{logoMessage}</p>}
      </form>
    </section>}
    {canManageTheme&&<section className="settings-card">
      <div className="settings-card-head"><Trash2 size={19}/><div><h2>Deleted chats &amp; groups</h2><p>Review read-only history for conversations deleted by employees in this workspace.</p></div></div>
      <button type="button" className="outline-button" onClick={onOpenDeletedGroupHistory}>Open deleted group history <ArrowRight size={16}/></button>
    </section>}
    {workspaceId&&<section className="settings-card support-settings"><SupportPanel key={workspaceId} provider={false} settingsLayout/></section>}
    <div className="settings-layout">
      <section className="settings-card notification-settings">
        <div className="settings-card-head"><Bell size={19}/><div><h2>In-app notifications</h2><p>Choose what appears in your notification bell.</p></div></div>
        <form onSubmit={savePreferences}>
          <div className="settings-options">{options.filter(option=>!isAndroidWorkspaceApp()||option.key!=='desktop_notifications').map(option=><label className="settings-option" key={option.key}>
            <span><strong>{option.title}</strong><small>{option.description}</small></span>
            <input type="checkbox" checked={prefs[option.key]} disabled={loading||saving}
              onChange={async e=>{const checked=e.target.checked;if(option.key==='desktop_notifications'&&checked&&!window.teamWorkspaceDesktop?.showWorkspaceAlert&&'Notification'in window&&Notification.permission==='default'){const permission=await Notification.requestPermission();if(permission!=='granted'){setPreferencesError('Allow browser notifications to enable desktop alerts.');return;}}if(option.key==='desktop_notifications'&&checked&&!window.teamWorkspaceDesktop?.showWorkspaceAlert&&(!('Notification'in window)||Notification.permission==='denied')){setPreferencesError('Desktop notifications are blocked in this browser. Allow them in browser site settings.');return;}setPrefs(p=>({...p,[option.key]:checked}));setPreferencesMessage('');setPreferencesError('');}}/>
          </label>)}</div>
          <p className="settings-help">Unread counts in chats and channels are still available even when bell alerts are hidden. This does not disable message delivery.</p>
          {preferencesError&&<p className="settings-error" role="alert">{preferencesError}</p>}
          {preferencesMessage&&<p className="settings-success" role="status">{preferencesMessage}</p>}
          <button type="submit" className="primary-button" disabled={loading||saving}>{saving?'Saving…':'Save notification settings'}</button>
        </form>
      </section>
      {workspaceId&&<BackgroundCallsSettings key={workspaceId} userId={user.id}/>}
      <section className="settings-card account-security-card">
        <div className="settings-card-head"><ShieldCheck size={19}/><div><h2>Account security</h2><p>Security settings apply across all your company workspaces.</p></div></div>
        <div className="settings-account">
          <div className="settings-account-person">
            <span className="settings-account-avatar" aria-hidden="true">{user.full_name.split(' ').filter(Boolean).slice(0,2).map(part=>part[0].toUpperCase()).join('')||'TW'}{user.avatar_url&&<img key={user.avatar_url} src={user.avatar_url} alt="" onError={event=>{event.currentTarget.hidden=true;}}/>}</span>
            <span><strong>{user.full_name}</strong><EmployeeMeta person={user}/><small>{user.email}</small></span>
          </div>
          <span className={`settings-verified ${user.email_verified?'yes':''}`}><MailCheck size={15}/>{user.email_verified?'Email verified':'Email unverified'}</span>
        </div>
        {!user.email_verified&&<div className="settings-verify">
          <p>Confirm your address with the verification link sent by email.</p>
          <button type="button" disabled={resending} className="outline-button" onClick={()=>void resend()}>{resending?'Sending…':'Resend verification'}</button>
          {verifyMessage&&<small role="status">{verifyMessage}</small>}
        </div>}
        <div className="settings-password-heading"><KeyRound size={17}/><h3>Change password</h3></div>
        <form onSubmit={changePassword} className="settings-password-form">
          <PasswordField label="Current password" autoComplete="current-password" value={currentPassword} onChange={setCurrentPassword}/>
          <PasswordField label="New password" autoComplete="new-password" minLength={10} value={newPassword} onChange={setNewPassword}/>
          <PasswordField label="Confirm new password" autoComplete="new-password" minLength={10} value={repeatPassword} onChange={setRepeatPassword}/>
          {passwordError&&<p className="settings-error" role="alert">{passwordError}</p>}
          {passwordMessage&&<p className="settings-success" role="status"><CheckCircle2 size={15}/>{passwordMessage}</p>}
          <button type="submit" className="primary-button" disabled={changing}>{changing?'Changing…':'Update password'}</button>
        </form>
        <div className="settings-help settings-security-note"><LockKeyhole size={15}/>Your current session stays signed in after updating your password. Other sessions must sign in again.</div>
      </section>
    <section className="settings-card settings-devices">
      <div className="settings-card-head"><Laptop size={19}/><div><h2>Active sessions & devices</h2>
        <p>Review browsers signed in to your account, across all company workspaces.</p></div></div>
      <div className="devices-actions">
        <button type="button" className="outline-button" onClick={()=>void refreshDevices()} disabled={deviceBusy!==null}><RefreshCw size={15}/> Refresh</button>
        <button type="button" className="outline-button" onClick={()=>void endOtherDevices()} disabled={deviceBusy!==null}>
          {deviceBusy==='others'?'Signing out…':'Sign out other devices'}
        </button>
      </div>
      {deviceError&&<p className="settings-error" role="alert">{deviceError}</p>}
      {deviceMessage&&<p className="settings-success" role="status">{deviceMessage}</p>}
      <div className="devices-list">
        {devicesLoading&&<p className="settings-help">Loading signed-in devices…</p>}
        {!devicesLoading&&devices.length===0&&<p className="settings-help">No active sessions found. Refresh after signing in.</p>}
        {devices.map(device=><div className="device-row" key={device.id}>
          <div className="device-icon"><Laptop size={18}/></div>
          <div className="device-details"><strong>{deviceName(device.user_agent)}</strong>
            {device.current&&<span className="device-current">This device</span>}
            <small>Last seen: {dateTime(device.last_seen_at)} · Signed in: {dateTime(device.created_at)}</small>
            {device.ip_address&&<small>IP: {device.ip_address}</small>}
          </div>
          {!device.current&&<button type="button" className="device-revoke" disabled={deviceBusy!==null} onClick={()=>void endDevice(device)}>
            {deviceBusy===device.id?'Signing out…':'Sign out'}
          </button>}
        </div>)}
      </div>
      <p className="settings-help">Device names are estimated from browser information. Sessions are tracked from their first use after this feature is installed. Signing out other devices invalidates previous sessions, even those not listed here.</p>
    </section>
    </div>
  </div>;
}
