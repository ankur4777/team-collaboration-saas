import {useEffect,useRef,useState,type FormEvent} from 'react';
import {BarChart3,CalendarDays,CheckSquare,ClipboardList,Code,Contact,FileUp,MapPin,NotebookPen,ShieldCheck} from 'lucide-react';
import {api,meetingsApi,type ChatThread,type ChatMessage,type FileRecipients,type ChatCardInput} from './api';
import WorkspaceDialog from './WorkspaceDialog';
import EmployeeIdentity from './EmployeeIdentity';

type Kind='poll'|'checklist'|'note'|'approval'|'task'|'meeting'|'file'|'contact'|'code'|'location';
const items=[
  {id:'poll',label:'Poll',icon:BarChart3},{id:'checklist',label:'Checklist',icon:ClipboardList},
  {id:'note',label:'Shared note',icon:NotebookPen},{id:'approval',label:'Approval request',icon:ShieldCheck},
  {id:'task',label:'Assign task',icon:CheckSquare},{id:'meeting',label:'Schedule meeting / event',icon:CalendarDays},
  {id:'file',label:'Share file privately',icon:FileUp},{id:'contact',label:'Contact card',icon:Contact},
  {id:'code',label:'Code snippet',icon:Code},{id:'location',label:'Location',icon:MapPin},
] as const;
export default function ChatCreateDialog({chat,userId,tasksEnabled,meetingsEnabled,filesEnabled,onClose,onCreated}:{chat:ChatThread;userId:string;tasksEnabled:boolean;meetingsEnabled:boolean;filesEnabled:boolean;onClose:()=>void;onCreated:(message?:ChatMessage)=>void}){
  const peers=chat.participants.filter(p=>p.user.id!==userId);
  const approvers=peers.filter(p=>p.is_workspace_admin||p.user.workspace_role==='admin'||Boolean(p.user.hod_department));
  const [kind,setKind]=useState<Kind|null>(null),[title,setTitle]=useState(''),[text,setText]=useState(''),[lines,setLines]=useState(''),[due,setDue]=useState(''),[start,setStart]=useState(''),[end,setEnd]=useState(''),[priority,setPriority]=useState<'low'|'normal'|'high'>('normal'),[selected,setSelected]=useState<string[]>([]),[file,setFile]=useState<File|null>(null),[canAssign,setCanAssign]=useState(false),[recipients,setRecipients]=useState<FileRecipients|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState('');
  const sending=useRef(false);
  useEffect(()=>{let live=true;if(tasksEnabled)api.employeeTasks().then(r=>{if(live)setCanAssign(r.can_assign);}).catch(()=>{});if(filesEnabled)api.workspaceFileRecipients().then(r=>{if(live)setRecipients(r);}).catch(()=>{});return()=>{live=false;};},[tasksEnabled,filesEnabled]);
  const allowedFiles=peers.filter(p=>recipients?.members.some(m=>m.person?.id===p.user.id||m.email.toLowerCase()===p.user.email.toLowerCase()));
  const candidates=kind==='approval'?approvers:kind==='file'?allowedFiles:peers;
  const chooseRecipients=kind==='task'||kind==='meeting'||kind==='file'||kind==='approval'||kind==='contact';
  const one=kind==='approval'||kind==='contact';
  const options=items.filter(i=>i.id==='task'?canAssign&&peers.length:i.id==='meeting'?meetingsEnabled&&peers.length:i.id==='file'?filesEnabled&&allowedFiles.length:i.id==='approval'?approvers.length:i.id==='contact'?peers.length:true);
  function choose(value:Kind){
    setKind(value);setTitle('');setText('');setLines('');setFile(null);setError('');setSelected([]);
    const target=value==='approval'?approvers:value==='file'?allowedFiles:peers;
    if(chat.kind==='direct'&&target.length===1)setSelected([target[0].user.id]);
  }
  async function submit(event:FormEvent){
    event.preventDefault();if(!kind||sending.current)return;
    if(chooseRecipients&&!selected.length){setError('Select at least one employee.');return;}
    if(selected.some(id=>!candidates.some(p=>p.user.id===id))){setError('A selected employee is no longer available.');return;}
    if(kind==='file'&&!file){setError('Choose a file.');return;}
    sending.current=true;setBusy(true);setError('');
    try{
      if(kind==='task'){
        await api.createEmployeeTask({title:title.trim(),description:text.trim(),assignee_ids:selected,priority,due_date:due||null});
        onCreated();
      }else if(kind==='meeting'){
        await meetingsApi.create({title:title.trim(),agenda:text.trim(),starts_at:new Date(start).toISOString(),ends_at:new Date(end).toISOString(),time_zone:Intl.DateTimeFormat().resolvedOptions().timeZone||'UTC',attendee_ids:selected,channel_id:null,invite_channel:false});
        onCreated();
      }else if(kind==='file'&&file){
        const ids=selected.map(id=>{const peer=peers.find(p=>p.user.id===id);return recipients?.members.find(m=>m.person?.id===id||m.email.toLowerCase()===peer?.user.email.toLowerCase())?.id;});
        if(ids.some(id=>!id))throw new Error('Some selected employees cannot receive this file.');
        await api.uploadWorkspaceFile(file,{scope:'selected',member_ids:ids as string[],department_ids:[]});onCreated();
      }else if(kind==='poll'||kind==='checklist'||kind==='note'||kind==='approval'){
        const data:ChatCardInput={kind,title:title.trim()};
        if(kind==='poll'||kind==='checklist')data.items=lines.split('\n').map(line=>line.trim()).filter(Boolean);
        else data.text=text.trim();
        if(kind==='approval')data.recipient_id=selected[0];
        const result=await api.createChatCard(chat.id,data);onCreated(result.message);
      }else{
        let body='';
        if(kind==='contact'){
          const person=peers.find(p=>p.user.id===selected[0])!.user;
          body=['Contact card',person.full_name,person.job_title,person.hod_department?'HOD ('+person.hod_department+')':person.workspace_role==='admin'?'Workspace Admin':person.workspace_role==='senior'?'Senior Employee':'Employee',person.email].filter(Boolean).join('\n');
        }else if(kind==='code')body='Code snippet: '+title.trim()+'\n'+text;
        else if(kind==='location')body='Location: '+title.trim()+'\n'+text.trim();
        if(!body.trim())throw new Error('Enter content to share.');
        onCreated(await api.sendChatMessage(chat.id,body));
      }
    }catch(e){setError(e instanceof Error?e.message:'Could not create or share.');}
    finally{sending.current=false;setBusy(false);}
  }
  const heading=items.find(i=>i.id===kind)?.label||'Create or share';
  const privateDelivery=kind==='task'||kind==='meeting'||kind==='file'||kind==='approval';
  return <WorkspaceDialog title={heading} busy={busy} onClose={onClose}>
    {!kind?<div className="chat-create-grid">{options.map(({id,label,icon:Icon})=><button key={id} type="button" onClick={()=>choose(id)}><Icon size={22}/><span>{label}</span></button>)}</div>:
    <form className="chat-create-form" onSubmit={event=>void submit(event)}>
      <p className="chat-create-hint">{privateDelivery?'Only selected recipients receive personal-chat activity messages. No group-wide message is sent.':kind==='contact'?'Choose the contact to share in this conversation.':'This item is shared within the current conversation.'}</p>
      {kind!=='file'&&kind!=='contact'&&<label>{kind==='poll'?'Question':kind==='code'?'Language or title':'Title'}<input required maxLength={kind==='task'?200:180} value={title} onChange={e=>setTitle(e.target.value)}/></label>}
      {(kind==='poll'||kind==='checklist')?<label>{kind==='poll'?'Options (one per line, 2–12)':'Items (one per line, up to 12)'}<textarea required rows={4} maxLength={2400} value={lines} onChange={e=>setLines(e.target.value)}/></label>:kind!=='file'&&kind!=='contact'&&<label>{kind==='meeting'?'Agenda':kind==='code'?'Code':kind==='location'?'Address or map link':kind==='task'?'Description':'Details'}<textarea rows={4} required={kind==='code'||kind==='location'} maxLength={kind==='meeting'?10000:kind==='task'?4000:2500} value={text} onChange={e=>setText(e.target.value)}/></label>}
      {kind==='task'&&<div className="chat-create-pair"><label>Priority<select value={priority} onChange={e=>setPriority(e.target.value as typeof priority)}><option value="low">Low</option><option value="normal">Normal</option><option value="high">High</option></select></label><label>Due date<input type="date" value={due} onChange={e=>setDue(e.target.value)}/></label></div>}
      {kind==='meeting'&&<div className="chat-create-pair"><label>Start<input type="datetime-local" required value={start} onChange={e=>setStart(e.target.value)}/></label><label>End<input type="datetime-local" required value={end} onChange={e=>setEnd(e.target.value)}/></label></div>}
      {kind==='file'&&<label>Choose file<input type="file" required onChange={e=>setFile(e.target.files?.[0]||null)}/></label>}
      {chooseRecipients&&<fieldset className="chat-create-recipients"><legend>{kind==='contact'?'Contact':kind==='approval'?'Approver':'Recipients'} ({selected.length} selected)</legend>{!one&&candidates.length>1&&<button type="button" className="outline-button" onClick={()=>setSelected(selected.length===candidates.length?[]:candidates.map(p=>p.user.id))}>{selected.length===candidates.length?'Clear selection':'Select all in this chat'}</button>}{candidates.map(p=><label key={p.user.id}><input type={one?'radio':'checkbox'} name={one?'recipient':undefined} checked={selected.includes(p.user.id)} onChange={()=>setSelected(old=>one?[p.user.id]:old.includes(p.user.id)?old.filter(id=>id!==p.user.id):[...old,p.user.id])}/><EmployeeIdentity person={p.user}/></label>)}</fieldset>}
      {error&&<p className="chat-file-error" role="alert">{error}</p>}
      <div className="chat-create-footer"><button type="button" className="outline-button" disabled={busy} onClick={()=>{setKind(null);setError('');}}>Back</button><button type="submit" className="primary-button" disabled={busy}>{busy?'Sending…':kind==='task'?'Assign task':kind==='meeting'?'Create meeting':kind==='file'?'Share file':'Send'}</button></div>
    </form>}
  </WorkspaceDialog>;
}
