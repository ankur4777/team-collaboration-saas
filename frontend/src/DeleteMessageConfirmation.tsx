import {useRef,useState} from 'react';
import {Trash2} from 'lucide-react';
import WorkspaceDialog from './WorkspaceDialog';
import './OrganizationWork.css';
import './DeleteMessageConfirmation.css';

export default function DeleteMessageConfirmation({onClose,onConfirm}:{onClose:()=>void;onConfirm:()=>Promise<void>}){
  const [busy,setBusy]=useState(false),[error,setError]=useState('');
  const pending=useRef(false);
  function cancel(){if(!pending.current)onClose();}
  async function confirm(){
    if(pending.current)return;
    pending.current=true;setBusy(true);setError('');
    try{await onConfirm();onClose();}
    catch(reason){pending.current=false;setBusy(false);setError(reason instanceof Error?reason.message:'Could not delete message. Please try again.');}
  }
  return <WorkspaceDialog title="Delete message" onClose={cancel} busy={busy}>
    <div className="delete-message-confirmation">
      <div className="delete-message-description">
        <span className="delete-message-icon" aria-hidden="true"><Trash2 size={23}/></span>
        <div><strong>Delete this message for everyone?</strong><p>This message will be removed for all participants in the chat. This action cannot be undone.</p></div>
      </div>
      {error&&<p className="org-work-error" role="alert">{error}</p>}
      <div className="org-work-actions delete-message-actions">
        <button type="button" className="outline-button" autoFocus disabled={busy} onClick={cancel}>Cancel</button>
        <button type="button" className="delete-message-confirm" disabled={busy} onClick={()=>void confirm()}>{busy?'Deleting…':'Delete for everyone'}</button>
      </div>
    </div>
  </WorkspaceDialog>;
}
