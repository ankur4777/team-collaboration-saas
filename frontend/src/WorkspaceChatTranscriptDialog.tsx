import {useEffect,useState} from 'react';
import {Download,MessageCircle,X} from 'lucide-react';
import {api,type WorkspaceReportConversation,type WorkspaceAdminChatTranscript} from './api';

export default function WorkspaceChatTranscriptDialog({conversation,onClose}:{conversation:WorkspaceReportConversation;onClose:()=>void}){
  const [data,setData]=useState<WorkspaceAdminChatTranscript|null>(null);
  const [loading,setLoading]=useState(true);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  useEffect(()=>{
    let active=true;
    setLoading(true);setError('');setData(null);
    api.workspaceChatTranscript(conversation.id).then(result=>{if(active)setData(result);})
      .catch(reason=>{if(active)setError(reason instanceof Error?reason.message:'Could not load this conversation');})
      .finally(()=>{if(active)setLoading(false);});
    return()=>{active=false;};
  },[conversation.id]);
  async function download(){
    if(busy)return;
    setBusy(true);setError('');
    try{await api.downloadWorkspaceChat(conversation.id);}
    catch(reason){setError(reason instanceof Error?reason.message:'Could not download chat transcript');}
    finally{setBusy(false);}
  }
  return <div className="wr-chat-overlay" role="presentation" onMouseDown={event=>{if(event.target===event.currentTarget)onClose();}}>
    <section className="wr-chat-dialog" role="dialog" aria-modal="true" aria-label="Active chat transcript">
      <header className="wr-chat-dialog-head">
        <div className="wr-chat-dialog-icon"><MessageCircle size={19}/></div>
        <div className="wr-chat-dialog-title"><span>ACTIVE CONVERSATION</span><h2>{conversation.title}</h2><p>{conversation.kind==='direct'?'Direct chat':'Group chat'} · {conversation.participants} participants</p></div>
        <button type="button" className="wr-chat-dialog-close" aria-label="Close transcript" onClick={onClose}><X size={19}/></button>
      </header>
      {data&&<div className="wr-chat-participants"><strong>Participants</strong><span>{data.conversation.participants.map(person=>person.name+' ('+person.email+')').join(' · ')||'No active participants'}</span></div>}
      {error&&<p className="wr-chat-error" role="alert">{error}</p>}
      <div className="wr-chat-transcript" aria-live="polite">
        {loading?<div className="wr-empty">Loading messages…</div>:data?.items.length?<>
          {data.has_more&&<p className="wr-chat-truncated">Showing the latest 200 messages. Download the CSV for the complete transcript.</p>}
          {data.items.map(message=><article className={'wr-chat-message'+(message.deleted_at?' deleted':'')} key={message.id}>
            <header><strong>{message.sender.full_name}{message.sender.job_title?' · '+message.sender.job_title:''}</strong><time>{new Date(message.created_at).toLocaleString()}</time></header>
            <p>{message.deleted_at?'[Message deleted]':message.body||message.attachment?.name||'[Attachment]'}</p>
            {!message.deleted_at&&message.attachment&&<small className="wr-chat-attachment">Attachment: {message.attachment.name}</small>}
          </article>)}
        </>:!error&&<div className="wr-empty">This conversation has no messages yet.</div>}
      </div>
      <footer className="wr-chat-dialog-footer">
        <p>Workspace admins can review employee conversations in this workspace. The download includes the full message history.</p>
        <button type="button" className="primary-button" disabled={busy||loading} onClick={()=>void download()}><Download size={15}/>{busy?'Preparing…':'Download chat'}</button>
      </footer>
    </section>
  </div>;
}
