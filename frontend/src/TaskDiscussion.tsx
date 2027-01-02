import {useEffect,useState,useRef,useCallback,type FormEvent} from 'react';
import {History,MessageCircle,Reply,Send,RefreshCw,X} from 'lucide-react';
import {api,type TaskDiscussionEntry} from './api';
import EmployeeIdentity from './EmployeeIdentity';
import {useWorkspaceLiveRefresh} from './useWorkspaceLiveRefresh';

function Entry({entry,onReply,onOpen}:{entry:TaskDiscussionEntry;onReply?:(entry:TaskDiscussionEntry)=>void;onOpen?:(id:string)=>void}){
  return <article className={'task-discussion-entry '+(entry.kind==='update'?'is-update':'is-comment')}>
    <div className="task-discussion-meta"><EmployeeIdentity person={entry.author||{full_name:'Former employee'}}/><time dateTime={entry.created_at}>{new Date(entry.created_at).toLocaleString()}</time></div>
    {onOpen&&<button type="button" className="task-person-link task-update-title" onClick={()=>onOpen(entry.task_id)}>{entry.task_title} · {entry.assignee.full_name}</button>}
    {entry.parent_id&&<blockquote>{entry.parent_body}</blockquote>}
    <div className="task-discussion-text">{entry.kind==='update'&&<History size={15}/>}<p>{entry.body}</p></div>
    {entry.kind==='comment'&&onReply&&<button type="button" className="task-person-link task-reply" onClick={()=>onReply(entry)}><Reply size={15}/>Reply</button>}
  </article>;
}
function useEntries(taskId:string|null,assignee:string){
  const [rows,setRows]=useState<TaskDiscussionEntry[]>([]),[page,setPage]=useState(1),[more,setMore]=useState(false),[error,setError]=useState(''),[loading,setLoading]=useState(true);
  const version=useRef(0);
  const load=useCallback(async()=>{
    const run=++version.current;
    try{const data=taskId?await api.taskDiscussion(taskId,page):await api.taskUpdates(assignee,page);
      if(run===version.current){setRows(data.results);setMore(data.has_more);setError('');}
    }catch(e){if(run===version.current){setRows([]);setError(e instanceof Error?e.message:'Could not load task updates.');}}
    finally{if(run===version.current)setLoading(false);}
  },[taskId,assignee,page]);
  useEffect(()=>{setLoading(true);setRows([]);void load();return()=>{version.current++;};},[load]);
  useWorkspaceLiveRefresh(load,true);
  return {rows,page,setPage,more,error,loading,load};
}
function Pager({page,more,onPage}:{page:number;more:boolean;onPage:(page:number)=>void}){
  return page>1||more?<div className="task-page-controls"><button type="button" className="outline-button" disabled={page===1} onClick={()=>onPage(page-1)}>Newer</button><span>Page {page}</span><button type="button" className="outline-button" disabled={!more} onClick={()=>onPage(page+1)}>Older</button></div>:null;
}
export function TaskUpdates({assignee,onOpen}:{assignee:string;onOpen:(id:string)=>void}){
  return <UpdateList key={assignee} assignee={assignee} onOpen={onOpen}/>;
}
function UpdateList({assignee,onOpen}:{assignee:string;onOpen:(id:string)=>void}){
  const data=useEntries(null,assignee);
  return <section className="task-update-list"><div className="task-update-heading"><div><h2>Task updates</h2><p>Recent assignments, status changes and discussions. History starts when this feature is installed.</p></div><button type="button" className="outline-button" onClick={()=>void data.load()}><RefreshCw size={15}/>Refresh</button></div>{data.error&&<p role="alert">{data.error}</p>}{data.loading?<p role="status">Loading updates…</p>:!data.error&&!data.rows.length?<p>No task updates yet.</p>:data.rows.map(entry=><Entry key={entry.id} entry={entry} onOpen={onOpen}/>)}<Pager page={data.page} more={data.more} onPage={data.setPage}/></section>;
}
export function TaskDiscussion({taskId}:{taskId:string}){
  const data=useEntries(taskId,'');
  const [body,setBody]=useState(''),[reply,setReply]=useState<TaskDiscussionEntry|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState('');
  const lock=useRef(false),input=useRef<HTMLTextAreaElement>(null);
  async function send(e:FormEvent){e.preventDefault();if(lock.current||!body.trim())return;lock.current=true;setBusy(true);setError('');
    try{await api.addTaskComment(taskId,body.trim(),reply?.id);setBody('');setReply(null);if(data.page===1)await data.load();else data.setPage(1);window.dispatchEvent(new Event('workspace-live-refresh'));}
    catch(e){setError(e instanceof Error?e.message:'Could not post comment.');}finally{lock.current=false;setBusy(false);}
  }
  return <section className="task-discussion"><p className="task-discussion-hint">Comments and replies are visible to people authorized to view this assignment.</p>
    <form onSubmit={send} className="task-comment-form">{reply&&<div className="task-reply-preview"><span>Replying to {reply.author?.full_name||'Former employee'}: {reply.body}</span><button type="button" className="icon-button" aria-label="Cancel reply" onClick={()=>setReply(null)}><X size={16}/></button></div>}<label htmlFor="task-comment-body">Write a comment</label><textarea id="task-comment-body" ref={input} value={body} onChange={e=>setBody(e.target.value)} maxLength={4000} rows={3} disabled={busy} placeholder="Share progress, ask a question or leave feedback…"/><button type="submit" className="primary-button" disabled={busy||!body.trim()}><Send size={15}/>{busy?'Posting…':reply?'Post reply':'Post comment'}</button>{error&&<p role="alert">{error}</p>}</form>
    <div className="task-update-heading"><h2><MessageCircle size={18}/>Discussion & updates</h2><button type="button" className="outline-button" onClick={()=>void data.load()}><RefreshCw size={15}/>Refresh</button></div>{data.error&&<p role="alert">{data.error}</p>}{data.loading?<p role="status">Loading discussion…</p>:!data.error&&!data.rows.length?<p>No comments or recorded updates yet.</p>:data.rows.map(entry=><Entry key={entry.id} entry={entry} onReply={entry=>{setReply(entry);input.current?.focus();}}/>)}<Pager page={data.page} more={data.more} onPage={data.setPage}/>
  </section>;
}
