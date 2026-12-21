import {useRef,useState} from 'react';
import {LogOut} from 'lucide-react';
import {api} from './api';
import WorkspaceDialog from './WorkspaceDialog';
import {useAndroidBack} from './useAndroidBack';
import './OrganizationWork.css';
import './LogoutConfirmation.css';

export function LogoutConfirmation({onCancel,onSignedOut}:{onCancel:()=>void;onSignedOut:()=>void}){
  const [busy,setBusy]=useState(false),[error,setError]=useState('');
  const pending=useRef(false);
  function cancel(){if(!pending.current)onCancel();}
  useAndroidBack(1000,()=>{cancel();return true;});
  async function confirm(){
    if(pending.current)return;
    pending.current=true;setBusy(true);setError('');
    try{await api.logout();}
    catch(reason){pending.current=false;setBusy(false);setError(reason instanceof Error?reason.message:'Could not log out. Please try again.');return;}
    onSignedOut();
  }
  return <WorkspaceDialog title="Confirm logout" onClose={cancel} busy={busy}>
    <div className="logout-confirmation">
      <div className="logout-confirmation-content">
        <span className="logout-confirmation-icon" aria-hidden="true"><LogOut size={23}/></span>
        <div><strong>Are you sure you want to log out?</strong><p>You will need to sign in again to access your workspace.</p></div>
      </div>
      {error&&<p className="org-work-error" role="alert">{error}</p>}
      <div className="org-work-actions logout-confirmation-actions">
        <button type="button" className="outline-button" autoFocus disabled={busy} onClick={cancel}>Cancel</button>
        <button type="button" className="primary-button" disabled={busy} onClick={()=>void confirm()}>{busy?'Logging out…':'Log out'}</button>
      </div>
    </div>
  </WorkspaceDialog>;
}

export function useLogoutConfirmation(onSignedOut:()=>void){
  const [open,setOpen]=useState(false);
  return {
    requestLogout:()=>setOpen(true),
    logoutDialog:open?<LogoutConfirmation onCancel={()=>setOpen(false)} onSignedOut={()=>{setOpen(false);onSignedOut();}}/>:null,
  };
}
