import {useState} from 'react';
import {BarChart3,CalendarDays,CheckSquare,ClipboardList,FileText,NotebookPen,ShieldCheck} from 'lucide-react';
import {api,type ChatMessage} from './api';

export default function ChatCardContent({chatId,message,userId,onUpdated,onOpenModule}:{chatId:string;message:ChatMessage;userId:string;onUpdated:(message:ChatMessage)=>void;onOpenModule?:(module:'tasks'|'meetings'|'files',recordId?:string)=>void}){
  const card=message.card;
  const [busy,setBusy]=useState(false),[error,setError]=useState(''),[editing,setEditing]=useState(false),[draft,setDraft]=useState(''),[revision,setRevision]=useState(0);
  async function change(data:{index:number}|{text:string;revision:number}|{status:'approved'|'declined'}){
    if(busy)return;setBusy(true);setError('');
    try{onUpdated(await api.updateChatCard(chatId,message.id,data));setEditing(false);}catch(e){setError(e instanceof Error?e.message:'Could not update this card.');}finally{setBusy(false);}
  }
  if(!card)return <>{message.body}</>;
  if(card.kind==='activity'){
    const module=card.module||(card.heading.startsWith('Meeting')?'meetings':card.heading.startsWith('Task')?'tasks':card.heading.startsWith('File')?'files':null);
    const Icon=module==='meetings'?CalendarDays:module==='tasks'?CheckSquare:FileText;
    const lines=message.body.split('\n').slice(1);
    const body=<><header><Icon size={20}/><strong>{card.heading}</strong></header><div className="chat-activity-lines">{lines.join('\n')}</div></>;
    if(module&&onOpenModule&&card.heading!=='Task removed')return <button type="button" className="chat-collaboration-card chat-activity-link" onClick={()=>onOpenModule(module,card.record_id)}>{body}<span className="chat-card-open">{card.record_id?(module==='meetings'?'View meeting details':module==='tasks'?'View task details':'Preview file'):(module==='files'?'Open Shared files':module==='tasks'?'Open Tasks':'Open Meetings')} →</span></button>;
    return <div className="chat-collaboration-card">{body}</div>;
  }
  const Icon=card.kind==='poll'?BarChart3:card.kind==='checklist'?ClipboardList:card.kind==='note'?NotebookPen:ShieldCheck;
  const label=card.kind==='poll'?'Poll':card.kind==='checklist'?'Shared checklist':card.kind==='note'?'Shared note':'Approval request';
  return <div className="chat-collaboration-card"><header><Icon size={19}/><strong>{label}</strong></header><h4>{card.title}</h4>
    {card.kind==='poll'&&<><small>One vote per person · tap again to remove</small>{card.items.map((item,index)=>{
      const total=Object.keys(card.votes).length,count=Object.values(card.votes).filter(v=>v===index).length,mine=card.votes[userId]===index;
      return <button type="button" key={index} className={'chat-card-option'+(mine?' selected':'')} aria-pressed={mine} disabled={busy} onClick={()=>void change({index})}><span>{item}</span><b>{count}</b><span className="chat-card-meter"><i style={{width:(total?count/total*100:0)+'%'}}/></span></button>;
    })}<small>{Object.keys(card.votes).length} votes</small></>}
    {card.kind==='checklist'&&<><small>{card.checked.length} of {card.items.length} completed</small>{card.items.map((item,index)=><label className="chat-card-check" key={index}><input type="checkbox" disabled={busy} checked={card.checked.includes(index)} onChange={()=>void change({index})}/><span className={card.checked.includes(index)?'done':''}>{item}</span></label>)}</>}
    {card.kind==='note'&&(editing?<><textarea aria-label="Edit shared note" maxLength={2500} value={draft} onChange={e=>setDraft(e.target.value)} rows={4}/><div className="chat-card-buttons"><button type="button" disabled={busy} onClick={()=>{setEditing(false);setError('');}}>Cancel</button><button type="button" disabled={busy} onClick={()=>void change({text:draft,revision})}>Save note</button></div></>:<><div className="chat-activity-lines">{card.text||'Empty note'}</div><button type="button" className="chat-card-open" onClick={()=>{setDraft(card.text);setRevision(card.revision);setEditing(true);setError('');}}>Edit shared note</button></>)}
    {card.kind==='approval'&&<><div className="chat-activity-lines">{card.text}</div><strong className="chat-approval-status">{card.status==='pending'?'Pending approval':card.status==='approved'?'Approved':'Declined'}</strong>{card.status==='pending'&&card.approver_id===userId&&<div className="chat-card-buttons"><button type="button" disabled={busy} onClick={()=>void change({status:'declined'})}>Decline</button><button type="button" disabled={busy} onClick={()=>void change({status:'approved'})}>Approve</button></div>}</>}
    {error&&<small className="chat-card-error" role="alert">{error}</small>}
  </div>;
}
