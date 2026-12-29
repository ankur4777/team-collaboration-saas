import {WorkspaceToast} from './WorkspaceToastStack';
import {useWorkspaceLiveRefresh} from './useWorkspaceLiveRefresh';
import {useCallback,useEffect,useRef,useState} from 'react';
import {CheckSquare,X} from 'lucide-react';
import {api,type EmployeeTask} from './api';
import './TaskAssignmentPopup.css';

type TaskEvent={task:EmployeeTask;kind:'assigned'|'viewed'};
function eventKey(event:TaskEvent){return event.kind+':'+event.task.id;}

export default function TaskAssignmentNotifier({workspaceId,currentUserId,isAdmin,onOpenTasks}:{workspaceId:string|null;currentUserId:string;isAdmin:boolean;onOpenTasks:()=>void}) {
  const dismissed=useRef<Set<string>>(new Set()),requesting=useRef(false);
  const [queue,setQueue]=useState<TaskEvent[]>([]);
  const storageKey='teamworkspace-task-notices:'+workspaceId+':'+currentUserId;
  const refresh=useCallback(async()=>{
    if(!workspaceId||!currentUserId||requesting.current)return;
    requesting.current=true;
    try{
      const [data,prefs]=await Promise.all([api.employeeTasks('','all'),api.notificationPreferences()]);
      if(!prefs.task_notifications){setQueue([]);return;}
      const events:TaskEvent[]=[];
      for(const task of data.results){
        if(task.assignee.id===currentUserId&&task.assigned_by.id!==currentUserId&&!task.assignment_dismissed_at)events.push({task,kind:'assigned'});
        if(isAdmin&&task.assigned_by.id===currentUserId&&task.assignee.id!==currentUserId&&task.seen_at&&!task.seen_notification_dismissed_at)events.push({task,kind:'viewed'});
      }
      setQueue(current=>{
        const activeKeys=new Set(events.map(eventKey));
        const remaining=current.filter(event=>activeKeys.has(eventKey(event))&&!dismissed.current.has(eventKey(event)));
        const queuedKeys=new Set(remaining.map(eventKey));
        return [...remaining,...events.filter(event=>!dismissed.current.has(eventKey(event))&&!queuedKeys.has(eventKey(event)))];
      });
    }catch{/* Keep the workspace usable while notifications reconnect. */}
    finally{requesting.current=false;}
  },[workspaceId,currentUserId,isAdmin]);
  useEffect(()=>{
    try{dismissed.current=new Set(JSON.parse(localStorage.getItem(storageKey)||'[]') as string[]);}catch{dismissed.current=new Set();}
    setQueue([]);void refresh();
  },[refresh,storageKey]);
  useWorkspaceLiveRefresh(refresh,Boolean(workspaceId&&currentUserId),8000);
  const event=queue[0];
  const acknowledge=useCallback(async(event:TaskEvent)=>{const key=eventKey(event);dismissed.current.add(key);try{localStorage.setItem(storageKey,JSON.stringify([...dismissed.current].slice(-200)));}catch{}setQueue(current=>current.slice(1));try{await api.dismissEmployeeTaskNotification(event.task.id,event.kind);}catch{/* Local dismissal still keeps the popup from repeating in this browser. */}},[storageKey]);
  const currentEventKey=event?eventKey(event):null;
  useEffect(()=>{
    if(!event)return;
    // Do not acknowledge an alert before the employee can see it.
    let timer:number|undefined;
    const schedule=()=>{
      window.clearTimeout(timer);
      if(!document.hidden&&document.hasFocus())timer=window.setTimeout(()=>void acknowledge(event),3_000);
    };
    schedule();
    window.addEventListener('focus',schedule);
    window.addEventListener('blur',schedule);
    document.addEventListener('visibilitychange',schedule);
    return()=>{window.clearTimeout(timer);window.removeEventListener('focus',schedule);window.removeEventListener('blur',schedule);document.removeEventListener('visibilitychange',schedule);};
  },[currentEventKey,acknowledge]);
  if(!event)return null;
  const due=event.task.due_date?new Intl.DateTimeFormat(undefined,{day:'numeric',month:'short',year:'numeric'}).format(new Date(event.task.due_date+'T12:00:00')):null;
  const assigned=event.kind==='assigned';
  return <WorkspaceToast><div className="task-assignment-popup" role="alertdialog" aria-label={assigned?'New task assigned to you':'Task viewed by employee'} aria-live="assertive">
    <div className="notification-action-head"><span className="task-assignment-popup-icon"><CheckSquare size={21}/></span><div className="notification-action-copy"><strong>{assigned?'New task assigned to you':'Employee viewed your task'}</strong><h2>{event.task.title}</h2></div><span className="file-shared-toast-time">Just now</span><button type="button" className="task-assignment-popup-close" aria-label="Dismiss task notification" onClick={()=>void acknowledge(event)}><X size={17}/></button></div>
    {assigned?<p>Assigned by {event.task.assigned_by.full_name}{event.task.assigned_by.job_title?' · '+event.task.assigned_by.job_title:''}{due?' · Due '+due:''}</p>:<p>{event.task.assignee.full_name}{event.task.assignee.job_title?' · '+event.task.assignee.job_title:''} has viewed this task.</p>}
    {event.task.description&&<p className="task-assignment-description">{event.task.description}</p>}
    {queue.length>1&&<p className="task-assignment-description">+ {queue.length-1} more task update{queue.length===2?'':'s'}</p>}
    <div className="task-assignment-popup-actions"><button className="outline-button" type="button" onClick={()=>void acknowledge(event)}>Dismiss</button><button className="primary-button" type="button" onClick={()=>{void acknowledge(event);onOpenTasks();}}>View task</button></div>
  </div></WorkspaceToast>;
}
