import {useCallback,useEffect,useRef,useState} from 'react';
import {BellRing,X} from 'lucide-react';
import {api,type EmployeeTask} from './api';
import './TaskAssignmentPopup.css';

export default function TaskAssignmentNotifier({workspaceId,currentUserId,onOpenTasks}:{workspaceId:string|null;currentUserId:string;onOpenTasks:()=>void}) {
  const knownIds=useRef<Set<string>|null>(null),requesting=useRef(false);
  const [queue,setQueue]=useState<EmployeeTask[]>([]);
  const refresh=useCallback(async()=>{
    if(!workspaceId||!currentUserId||requesting.current)return;
    requesting.current=true;
    try{
      const data=await api.employeeTasks('','mine');
      const mine=data.results.filter(task=>task.assignee.id===currentUserId);
      const known=knownIds.current;
      if(known){
        const added=mine.filter(task=>!known.has(task.id)&&task.assigned_by.id!==currentUserId);
        if(added.length)setQueue(current=>[...current,...added.filter(task=>!current.some(existing=>existing.id===task.id))]);
      }
      knownIds.current=new Set(mine.map(task=>task.id));
    }catch{/* A temporary polling error should not interrupt workspace use. */}
    finally{requesting.current=false;}
  },[workspaceId,currentUserId]);
  useEffect(()=>{
    knownIds.current=null;setQueue([]);void refresh();
    const update=()=>{if(!document.hidden)void refresh();};
    const timer=window.setInterval(update,10000);
    window.addEventListener('focus',update);document.addEventListener('visibilitychange',update);
    return()=>{window.clearInterval(timer);window.removeEventListener('focus',update);document.removeEventListener('visibilitychange',update);};
  },[refresh]);
  const task=queue[0];
  if(!task)return null;
  const dismiss=()=>setQueue(current=>current.slice(1));
  const due=task.due_date?new Intl.DateTimeFormat(undefined,{day:'numeric',month:'short',year:'numeric'}).format(new Date(task.due_date+'T12:00:00')):null;
  return <div className="task-assignment-popup" role="alertdialog" aria-label="New task assigned to you" aria-live="assertive">
    <div className="task-assignment-popup-head"><span className="task-assignment-popup-icon"><BellRing size={17}/></span><strong>New task assigned to you</strong><button type="button" className="task-assignment-popup-close" aria-label="Dismiss task notification" onClick={dismiss}><X size={17}/></button></div>
    <h2>{task.title}</h2><p>Assigned by {task.assigned_by.full_name}{due&&' · Due '+due}</p>
    {task.description&&<p className="task-assignment-description">{task.description}</p>}
    {queue.length>1&&<p className="task-assignment-description">+ {queue.length-1} more task{queue.length===2?'':'s'} assigned</p>}
    <div className="task-assignment-popup-actions"><button className="outline-button" type="button" onClick={dismiss}>Dismiss</button><button className="primary-button" type="button" onClick={()=>{setQueue([]);onOpenTasks();}}>View task</button></div>
  </div>;
}
