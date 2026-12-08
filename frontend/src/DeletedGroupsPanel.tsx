import {useEffect,useState} from 'react';
import {ArrowLeft,Clock3,MessageCircle,ShieldAlert,Users} from 'lucide-react';
import {api,type DeletedGroupRecord} from './api';

export default function DeletedGroupsPanel({platform=false,onBack}:{platform?:boolean;onBack?:()=>void}){
  const [items,setItems]=useState<DeletedGroupRecord[]>([]);
  const [selected,setSelected]=useState<string|null>(null);
  const [loading,setLoading]=useState(true);
  const [error,setError]=useState('');
  useEffect(()=>{let active=true;setLoading(true);setError('');(platform?api.platformDeletedGroups():api.deletedGroups()).then(r=>{if(active){setItems(r.items);setSelected(r.items[0]?.id||null);}}).catch(e=>{if(active)setError(e instanceof Error?e.message:'Could not load group history');}).finally(()=>{if(active)setLoading(false);});return()=>{active=false;};},[platform]);
  const record=items.find(row=>row.id===selected)||null;
  return <section className={platform?'pa-deleted-groups':'deleted-groups-page'}>
    <div className="dg-heading"><div>{onBack&&<button type="button" className="outline-button" onClick={onBack}><ArrowLeft size={15}/> Settings</button>}<div className="dg-eyebrow">{platform?'PLATFORM AUDIT':'ADMIN ONLY'}</div><h1>Deleted chats &amp; groups</h1><p>Read-only copies of direct chats and groups deleted in this workspace.</p></div><span className="dg-count">{items.length} records</span></div>
    {error&&<p className="dg-error" role="alert">{error}</p>}
    {loading?<p className="dg-empty">Loading deleted conversation history…</p>:!items.length?<div className="dg-empty"><ShieldAlert size={24}/><strong>No deleted conversations yet</strong><span>Deleted chats and groups that you’re allowed to review will appear here.</span></div>:<div className="dg-layout">
      <div className="dg-list" aria-label="Deleted groups">{items.map(row=><button type="button" key={row.id} className={'dg-list-row '+(selected===row.id?'selected':'')} onClick={()=>setSelected(row.id)}><strong>{row.group_title||'Untitled conversation'}</strong><small>{row.kind==='direct'?'Direct chat':'Group'}</small>{platform&&<span>{row.workspace}</span>}<small>Deleted by {row.deleted_by} · {new Date(row.deleted_at).toLocaleString()}</small></button>)}</div>
      {record&&<article className="dg-detail"><header><div><h2>{record.group_title||'Untitled conversation'}</h2><p><Clock3 size={14}/> Deleted {new Date(record.deleted_at).toLocaleString()} by {record.deleted_by} ({record.deleted_by_role})</p></div><span className="dg-readonly">{record.kind==='direct'?'Direct chat':'Group'} · Read only</span></header>
        <section><h3><Users size={16}/> Participants ({record.participants.length})</h3><div className="dg-members">{record.participants.map((person,index)=><span key={person.email+index}>{person.name}<small>{person.email}</small></span>)}</div></section>
        <section><h3><MessageCircle size={16}/> Messages ({record.messages.length})</h3>{record.messages.length?<div className="dg-messages">{record.messages.map((message,index)=><div className="dg-message" key={message.id||index}><strong>{message.sender}</strong><time>{new Date(message.created_at).toLocaleString()}</time><p>{message.deleted_at?'This message was deleted.':message.body}</p>{message.attachment&&<small>Attachment: {message.attachment.name}</small>}</div>)}</div>:<p className="dg-empty-inline">This conversation had no messages.</p>}</section>
      </article>}
    </div>}
  </section>;
}
