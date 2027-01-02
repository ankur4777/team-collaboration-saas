import EmployeeIdentity from './EmployeeIdentity';
import {TaskUpdates,TaskDiscussion} from './TaskDiscussion';
import {MessageCircle,Users,History,ChevronRight} from 'lucide-react';
import type {Person} from './api';
import './TaskWorkspace.css';
import {useWorkspaceLiveRefresh} from './useWorkspaceLiveRefresh';
import {useCallback,useEffect,useRef,useState,type FormEvent} from 'react';
import {CheckSquare,Plus,RefreshCw,Pencil,Search,X,SlidersHorizontal,Trash2} from 'lucide-react';
import {api,type DirectoryMember,type EmployeeTask,type TaskInput,type TaskStatus} from './api';
import WorkspaceDialog from './WorkspaceDialog';
import './OrganizationWork.css';

const statuses=[['todo','To do'],['in_progress','In progress'],['done','Done']] as const;
function TaskForm({task,people,departments,teams,busy,onSubmit,onCancel}:{task:EmployeeTask|null;people:DirectoryMember[];departments:{id:string;name:string}[];teams:{id:string;name:string;department_id:string|null}[];busy:boolean;onSubmit:(data:TaskInput)=>void;onCancel:()=>void}) {
  const [title,setTitle]=useState(task?.title||''),[description,setDescription]=useState(task?.description||''),[targetId,setTargetId]=useState(task?.assignee.id||''),[assignmentType,setAssignmentType]=useState<'employee'|'team'|'department'>('employee'),[priority,setPriority]=useState<EmployeeTask['priority']>(task?.priority||'normal'),[due,setDue]=useState(task?.due_date||'');
  const [selectedIds,setSelectedIds]=useState<string[]>([]);
  const [employeeSearch,setEmployeeSearch]=useState('');
  const choices=people.some(p=>p.user.id===task?.assignee.id)||!task?people:[...people,{id:'previous',user:task.assignee,role:'member',job_title:'',position_rank:100,is_senior:false}];
  const eligiblePeople=people.filter(person=>!person.suspended_until||Date.parse(person.suspended_until)<=Date.now());
  const filteredPeople=eligiblePeople.filter(person=>[person.user.full_name,person.user.email,person.job_title].join(' ').toLowerCase().includes(employeeSearch.trim().toLowerCase()));
  const multiEmployee=!task&&assignmentType==='employee';
  const validTarget=multiEmployee?selectedIds.length>0&&selectedIds.length<=100&&selectedIds.every(id=>eligiblePeople.some(p=>p.user.id===id)):Boolean(targetId);
  const targetLabel=assignmentType==='employee'?'Employee':assignmentType==='team'?'Team':'Department';
  const targetOptions=assignmentType==='employee'?choices.map(person=>({id:person.user.id,label:`${person.user.full_name}${person.job_title?` — ${person.job_title}`:''}`})):assignmentType==='team'?teams.map(team=>({id:team.id,label:team.name})):departments.map(department=>({id:department.id,label:department.name}));
  return <form className="org-work-form" onSubmit={(e:FormEvent)=>{e.preventDefault();if(busy||!validTarget||!title.trim())return;const base={title:title.trim(),description:description.trim(),priority,due_date:due||null};onSubmit(task?{...base,assignee_id:targetId}:{...base,assignment_type:assignmentType,...(assignmentType==='employee'?(selectedIds.length===1?{assignee_id:selectedIds[0]}:{assignee_ids:selectedIds}):{target_id:targetId})});}}>
    <label>Assign to<select value={assignmentType} disabled={Boolean(task)} onChange={e=>{setAssignmentType(e.target.value as typeof assignmentType);setTargetId('');setSelectedIds([]);setEmployeeSearch('');}}><option value="employee">{task?'Individual employee':'Selected employees'}</option><option value="team" disabled={!teams.length}>Team</option><option value="department" disabled={!departments.length}>Department</option></select></label>
    {multiEmployee?<fieldset className="task-recipient-picker" disabled={busy}>
      <legend>Employees ({selectedIds.length} selected)</legend>
      <label>Search employees<input type="search" value={employeeSearch} onChange={e=>setEmployeeSearch(e.target.value)} placeholder="Search by name or designation"/></label>
      <div className="task-recipient-actions"><button type="button" className="outline-button" disabled={!eligiblePeople.length||eligiblePeople.length>100} onClick={()=>setSelectedIds(selectedIds.length===eligiblePeople.length?[]:eligiblePeople.map(p=>p.user.id))}>{eligiblePeople.length>0&&selectedIds.length===eligiblePeople.length?'Clear selection':'Select all employees'}</button>{selectedIds.length>0&&selectedIds.length!==eligiblePeople.length&&<button type="button" className="outline-button" onClick={()=>setSelectedIds([])}>Clear selection</button>}</div>
      <div className="task-recipient-list">{filteredPeople.map(person=><label className="task-recipient-row" key={person.user.id}><input type="checkbox" aria-label={'Select '+person.user.full_name} checked={selectedIds.includes(person.user.id)} disabled={selectedIds.length>=100&&!selectedIds.includes(person.user.id)} onChange={()=>setSelectedIds(ids=>ids.includes(person.user.id)?ids.filter(id=>id!==person.user.id):[...ids,person.user.id])}/><EmployeeIdentity person={{...person.user,job_title:person.job_title||person.user.job_title}} role={person.user.workspace_role||person.role}/></label>)}{!filteredPeople.length&&<p className="org-work-hint">No matching active employees.</p>}</div>
      <p className="org-work-hint">Select up to 100 employees. Each receives an individual task and can update their own status.</p>
    </fieldset>:<label>{targetLabel}<select required value={targetId} onChange={e=>setTargetId(e.target.value)}><option value="">Select {targetLabel.toLowerCase()}</option>{targetOptions.map(option=><option key={option.id} value={option.id}>{option.label}</option>)}</select></label>}
    {!task&&assignmentType!=='employee'&&<p className="org-work-hint" role="note">This task will be assigned individually to every active employee in the selected {assignmentType}.</p>}
    <label>Task title<input autoFocus required maxLength={200} value={title} onChange={e=>setTitle(e.target.value)}/></label>
    <label>Description<textarea rows={4} maxLength={4000} value={description} onChange={e=>setDescription(e.target.value)}/></label>
    <div className="org-work-form-columns"><label>Due date<input type="date" value={due} onChange={e=>setDue(e.target.value)}/></label><label>Priority<select value={priority} onChange={e=>setPriority(e.target.value as EmployeeTask['priority'])}><option value="low">Low</option><option value="normal">Normal</option><option value="high">High</option></select></label></div>
    <div className="org-work-actions"><button className="outline-button" type="button" disabled={busy} onClick={onCancel}>Cancel</button><button className="primary-button" disabled={busy||!title.trim()||!validTarget}>{busy?'Saving…':task?'Save task':'Assign task'}</button></div>
  </form>;
}

export default function TasksPanel({workspaceId,currentUserId,requestedTask,onRequestHandled}:{workspaceId:string|null;currentUserId:string;requestedTask?:{id:string;nonce:number}|null;onRequestHandled?:()=>void}) {
  const [tasks,setTasks]=useState<EmployeeTask[]>([]),[people,setPeople]=useState<DirectoryMember[]>([]),[departments,setDepartments]=useState<{id:string;name:string}[]>([]),[teams,setTeams]=useState<{id:string;name:string;department_id:string|null}[]>([]),[canAssign,setCanAssign]=useState(false),[assignmentDepartment,setAssignmentDepartment]=useState<string|null>(null);
  const [status,setStatus]=useState(''),[scope,setScope]=useState('all'),[assigneeFilter,setAssigneeFilter]=useState(''),[loading,setLoading]=useState(true),[error,setError]=useState(''),[formError,setFormError]=useState('');
  const [search,setSearch]=useState('');
  const [tab,setTab]=useState<'tasks'|'updates'>('tasks');
  const [directoryPeople,setDirectoryPeople]=useState<Person[]>([]);
  const [employeeSearch,setEmployeeSearch]=useState('');
  const [page,setPage]=useState(1),[hasMore,setHasMore]=useState(false);
  const [discussionTask,setDiscussionTask]=useState<EmployeeTask|null>(null);
  function selectEmployee(id:string){setAssigneeFilter(id);setScope('all');setStatus('');setSearch('');setPage(1);}
  useEffect(()=>{setPage(1);},[status,scope,assigneeFilter]);
  const [focusedTaskId,setFocusedTaskId]=useState('');
  const focusedRef=useRef(focusedTaskId);focusedRef.current=focusedTaskId;
  const [focusedTask,setFocusedTask]=useState<EmployeeTask|null>(null);
  const [focusError,setFocusError]=useState('');
  const [focusLoading,setFocusLoading]=useState(false);
  useEffect(()=>{if(requestedTask){setTab('tasks');setFocusedTaskId(requestedTask.id);setStatus('');setScope('all');setAssigneeFilter('');setSearch('');}},[requestedTask?.nonce]);
  const loadFocused=useCallback(async()=>{if(!focusedTaskId)return;try{const row=await api.employeeTaskDetail(focusedTaskId);if(focusedRef.current===focusedTaskId){setFocusedTask(row);setFocusError('');}}catch(e){if(focusedRef.current===focusedTaskId){setFocusedTask(null);setFocusError(e instanceof Error?e.message:'Task unavailable.');}}},[focusedTaskId]);
  useEffect(()=>{let active=true;if(!focusedTaskId)return;setFocusedTask(null);setFocusError('');setFocusLoading(true);api.employeeTaskDetail(focusedTaskId).then(row=>{if(active)setFocusedTask(row);}).catch(e=>{if(active)setFocusError(e instanceof Error?e.message:'Task unavailable.');}).finally(()=>{if(active)setFocusLoading(false);});return()=>{active=false;};},[focusedTaskId,requestedTask?.nonce]);
  useWorkspaceLiveRefresh(loadFocused,Boolean(workspaceId&&focusedTaskId));
  const [editing,setEditing]=useState<EmployeeTask|null|undefined>(undefined),[busy,setBusy]=useState(false);
  const [deleting,setDeleting]=useState<EmployeeTask|null>(null),[deleteError,setDeleteError]=useState('');
  const generation=useRef(0),markingSeen=useRef(new Set<string>());
  const load=useCallback(async(silent=false)=>{
    const run=++generation.current;
    if(!workspaceId){setTasks([]);setLoading(false);return;}
    if(!silent)setLoading(true);
    try{const data=await api.employeeTasks(status,scope,{assignee:assigneeFilter,page,people:true});if(run!==generation.current)return;const visibleTasks=scope==='assigned_by_me'?data.results.filter(task=>task.assignment_type==='employee'&&task.assigned_by.id===currentUserId):data.results;setTasks(visibleTasks);setHasMore(Boolean(data.has_more));setDirectoryPeople(data.people||[]);setCanAssign(data.can_assign);setAssignmentDepartment(data.assignment_department_id??null);setError('');
      for(const task of data.results){
        if(task.assignee.id===currentUserId&&!task.seen_at&&!markingSeen.current.has(task.id)){
          markingSeen.current.add(task.id);
          void api.markEmployeeTaskSeen(task.id).then(receipt=>{setTasks(current=>current.map(row=>row.id===task.id?{...row,seen_at:receipt.seen_at}:row));window.dispatchEvent(new Event('workspace-read-state-changed'));}).catch(()=>{markingSeen.current.delete(task.id);});
        }
      }}
    catch(e){if(run===generation.current)setError(e instanceof Error?e.message:'Could not load tasks');}
    finally{if(run===generation.current)setLoading(false);}
  },[workspaceId,status,scope,currentUserId,assigneeFilter,page]);
  useEffect(()=>{void load();return()=>{generation.current++;};},[load]);
  useWorkspaceLiveRefresh(()=>load(true),Boolean(workspaceId));
  async function openForm(task:EmployeeTask|null){setFormError('');try{const directory=await api.chatDirectory();setPeople(assignmentDepartment?directory.members.filter(p=>p.department_id===assignmentDepartment&&p.role==='member'&&(!p.suspended_until||Date.parse(p.suspended_until)<=Date.now())):directory.members);setDepartments(assignmentDepartment?directory.departments.filter(d=>d.id===assignmentDepartment):directory.departments);setTeams(assignmentDepartment?directory.teams.filter(t=>t.department_id===assignmentDepartment):directory.teams);setEditing(task);}catch(e){setError(e instanceof Error?e.message:'Could not load employees');}}
  async function save(data:TaskInput){if(busy)return;setBusy(true);setFormError('');try{if(editing){const updated=await api.updateEmployeeTask(editing.id,data);if(focusedTaskId===editing.id)setFocusedTask(updated);}else await api.createEmployeeTask(data);setEditing(undefined);void load();}catch(e){setFormError(e instanceof Error?e.message:'Could not save task');}finally{setBusy(false);}}
  async function changeStatus(task:EmployeeTask,value:TaskStatus){if(busy)return;setBusy(true);setError('');try{const updated=await api.updateEmployeeTask(task.id,{status:value});if(focusedTaskId===task.id)setFocusedTask(updated);await load();}catch(e){setError(e instanceof Error?e.message:'Could not update task');}finally{setBusy(false);}}
  async function deleteTask(){
    if(!deleting||busy)return;
    setBusy(true);setDeleteError('');
    try{
      await api.deleteEmployeeTask(deleting.id);
      const shared=deleting.assignment_type!=='employee';
      setTasks(rows=>rows.filter(row=>shared?row.assignment_batch_id!==deleting.assignment_batch_id:row.id!==deleting.id));
      if(focusedRef.current===deleting.id||(shared&&focusedTask?.assignment_batch_id===deleting.assignment_batch_id)){
        setFocusedTaskId('');setFocusedTask(null);setFocusError('');onRequestHandled?.();
      }
      setDeleting(null);
      await load();
    }catch(e){setDeleteError(e instanceof Error?e.message:'Could not delete task');}
    finally{setBusy(false);}
  }
  const employeeOptions=[...new Map([...directoryPeople,...tasks.map(task=>task.assignee)].map(person=>[person.id,person] as const)).values()].sort((a,b)=>a.full_name.localeCompare(b.full_name,undefined,{sensitivity:'base'}));
  const assignedToValue=assigneeFilter?'employee:'+assigneeFilter:scope;
  const shownTasks=focusedTaskId?(focusedTask&&focusedTask.id===focusedTaskId?[focusedTask]:[]):assigneeFilter?tasks.filter(task=>task.assignee.id===assigneeFilter):tasks;
  const taskGroups=shownTasks.reduce<Array<{key:string;items:EmployeeTask[]}>>((groups,task)=>{const key=task.assignment_type==='employee'?'task:'+task.id:'batch:'+(task.assignment_batch_id||task.id);let group=groups.find(item=>item.key===key);if(!group){group={key,items:[]};groups.push(group);}group.items.push(task);return groups;},[]);
  const filteredGroups=taskGroups.filter(group=>group.items.some(task=>
    [task.title,task.description,task.assignee.full_name,task.assigned_by.full_name,task.assignment_target_name]
      .filter(Boolean).join(' ').toLowerCase().includes(search.trim().toLowerCase())));
  const hasFilters=Boolean(status||scope!=='all'||assigneeFilter||search.trim());
  function resetFilters(){setStatus('');setScope('all');setAssigneeFilter('');setSearch('');setPage(1);}
  return <section className="org-tasks-page" aria-label="Employee tasks">
    <div className="org-tasks-heading"><div><h1>Tasks</h1><p>{assignmentDepartment?'Assign tasks and track progress within your department.':'Manage assignments, track progress and keep priorities on course.'}</p></div>{canAssign&&<button className="primary-button" type="button" onClick={()=>void openForm(null)}><Plus size={16}/>Assign task</button>}</div>
    {!focusedTaskId&&<div className="task-workspace-tabs" role="group" aria-label="Task sections"><button type="button" aria-pressed={tab==='tasks'} onClick={()=>setTab('tasks')}><CheckSquare size={17}/>Tasks</button><button type="button" aria-pressed={tab==='updates'} onClick={()=>setTab('updates')}><History size={17}/>Task updates</button></div>}
    <div className={'task-workspace-layout'+(!focusedTaskId&&directoryPeople.length?' has-employee-list':'')}>
    {!focusedTaskId&&directoryPeople.length>0&&<aside className="task-employee-directory"><h2><Users size={18}/>Employees</h2><input aria-label="Find employee" placeholder="Search employees" value={employeeSearch} onChange={e=>setEmployeeSearch(e.target.value)}/><button type="button" className="task-employee-option" aria-pressed={!assigneeFilter} onClick={()=>selectEmployee('')}><Users size={18}/><strong>All employees</strong><ChevronRight size={15}/></button>{directoryPeople.filter(person=>person.full_name.toLowerCase().includes(employeeSearch.toLowerCase())).map(person=><button type="button" className="task-employee-option" key={person.id} aria-pressed={assigneeFilter===person.id} onClick={()=>selectEmployee(person.id)}><EmployeeIdentity person={person}/><ChevronRight size={15}/></button>)}</aside>}
    <div className="task-workspace-content">
    {tab==='updates'&&!focusedTaskId?<TaskUpdates assignee={assigneeFilter} onOpen={id=>{setTab('tasks');setFocusedTaskId(id);}}/>:<>
    {assigneeFilter&&!focusedTaskId&&<div className="task-selected-employee"><EmployeeIdentity person={employeeOptions.find(person=>person.id===assigneeFilter)||{full_name:'Selected employee'}}/><button type="button" className="outline-button" onClick={()=>selectEmployee('')}>All employees</button></div>}
    {focusedTaskId&&<div className="org-task-results-heading"><button type="button" className="outline-button" onClick={()=>{setFocusedTaskId('');setFocusedTask(null);setFocusError('');onRequestHandled?.();}}>← All tasks</button><strong>Task details</strong></div>}
    {!focusedTaskId&&<div className="org-tasks-toolbar">
      <div className="org-task-search"><Search size={17} aria-hidden="true"/><input aria-label="Search shown tasks" placeholder="Search tasks or people" value={search} onChange={e=>setSearch(e.target.value)}/>{search&&<button type="button" className="icon-button" aria-label="Clear task search" onClick={()=>setSearch('')}><X size={14}/></button>}</div>
      <label>Status<select aria-label="Filter task status" value={status} onChange={e=>setStatus(e.target.value)}><option value="">All statuses</option>{statuses.map(([value,label])=><option value={value} key={value}>{label}</option>)}</select></label>
      <label className="org-task-assignee-filter">Assigned to<select aria-label="Filter task assignments" value={assignedToValue} onChange={e=>{const value=e.target.value;if(value.startsWith('employee:')){setAssigneeFilter(value.slice(9));if(scope!=='all')setScope('all');}else{setAssigneeFilter('');setScope(value);}}}><option value="all">All visible tasks</option><option value="mine">Assigned to me</option>{canAssign&&<><option value="assigned_by_me">Individual tasks assigned by me</option>{employeeOptions.length>0&&<optgroup label="Employees (A–Z)">{employeeOptions.map(person=><option key={person.id} value={'employee:'+person.id}>{person.full_name}</option>)}</optgroup>}</>}</select></label>
      <button className="outline-button org-task-refresh" type="button" disabled={loading} onClick={()=>void load()}><RefreshCw size={15} className={loading?'org-task-refreshing':''}/><span>Refresh</span></button>
    </div>}
    <div className="org-tasks-results" aria-busy={loading||focusLoading}>
    {focusLoading&&<p role="status">Loading task details…</p>}
    {focusError&&<p className="org-work-error" role="alert">{focusError}</p>}
    {error&&<p className="org-work-error" role="alert">{error}</p>}
    <div className="org-task-results-heading"><p className="org-work-hint" role="status">{loading?'Loading tasks…':`${filteredGroups.length} assignment${filteredGroups.length===1?'':'s'}`}</p>{hasFilters&&<button type="button" className="org-task-reset" onClick={resetFilters}><X size={13}/>Clear filters</button>}</div>
    {!focusedTaskId&&!loading&&!error&&filteredGroups.length===0&&<div className="org-tasks-empty"><span className="org-tasks-empty-icon" aria-hidden="true">{hasFilters?<SlidersHorizontal size={30}/>:<CheckSquare size={32}/>}</span><h2>{hasFilters?'No matching tasks':'Your next project starts here'}</h2><p>{hasFilters?'Try another search or clear your filters to see more tasks.':canAssign?'Assign a task to an employee, team or department. Track everyone’s progress from one place.':'Tasks assigned to you will appear here. Check back when your team has work to share.'}</p>{hasFilters?<button type="button" className="outline-button" onClick={resetFilters}><X size={15}/>Clear filters</button>:canAssign&&<button type="button" className="primary-button" onClick={()=>void openForm(null)}><Plus size={16}/>Assign your first task</button>}</div>}
    <div className="org-task-grid">{filteredGroups.map(group=>{const task=group.items[0],isGroup=!focusedTaskId&&!assigneeFilter&&task.assignment_type!=='employee',completed=group.items.filter(item=>item.status==='done').length,groupStatus=completed===group.items.length?'done':group.items.some(item=>item.status!=='todo')?'in_progress':'todo',displayStatus=isGroup?groupStatus:task.status;return <article className={'org-task-card'+(isGroup?' org-task-group-card':'')} key={group.key}><div className="org-task-card-top"><span className={`org-task-priority ${task.priority}`}>{task.priority} priority</span>{isGroup&&<span className="org-task-target">{task.assignment_type} · {task.assignment_target_name}</span>}<span className={`org-task-status ${displayStatus}`}>{statuses.find(([value])=>value===displayStatus)?.[1]}</span>{!isGroup&&task.can_manage&&<span className={`org-task-seen ${task.seen_at?'seen':'pending'}`} title={task.seen_at?`Seen by ${task.assignee.full_name}`:`${task.assignee.full_name} has not viewed this task yet`}>{task.seen_at?'Seen':'Pending'}</span>}</div><h2>{task.title}</h2>{task.description&&<p className="org-task-description">{task.description}</p>}<dl>{!isGroup&&<div><dt>Assigned to</dt><dd>{directoryPeople.length&&!focusedTaskId?<button type="button" className="task-person-link" onClick={()=>selectEmployee(task.assignee.id)}><EmployeeIdentity person={task.assignee}/></button>:<EmployeeIdentity person={task.assignee}/>}</dd></div>}<div><dt>Assigned by</dt><dd><EmployeeIdentity person={task.assigned_by}/></dd></div><div><dt>Due date</dt><dd>{task.due_date?new Intl.DateTimeFormat(undefined,{day:'numeric',month:'short',year:'numeric'}).format(new Date(task.due_date+'T12:00:00')):'No due date'}</dd></div></dl>
      {isGroup&&<div className="org-task-assignee-list"><h3>Employee progress <small>{group.items.filter(item=>item.status===statuses[2][0]).length}/{group.items.length} completed · {group.items.filter(item=>item.seen_at).length}/{group.items.length} seen</small></h3><div className="org-task-progress-track" role="progressbar" aria-label={task.title+" completion"} aria-valuenow={completed} aria-valuemin={0} aria-valuemax={group.items.length}><span style={{width:`${completed/group.items.length*100}%`}}/></div>{group.items.map(memberTask=><div className="org-task-assignee-row" key={memberTask.id}><button type="button" className="task-person-link" onClick={()=>selectEmployee(memberTask.assignee.id)}><EmployeeIdentity person={memberTask.assignee}/></button><button type="button" className="outline-button" onClick={()=>setDiscussionTask(memberTask)}><MessageCircle size={14}/>Discussion</button><span className={"org-task-seen "+(memberTask.seen_at?"seen":"pending")}>{memberTask.seen_at?"Seen":"Not seen"}</span>{memberTask.can_update_status?<select aria-label={"Status for "+memberTask.title} value={memberTask.status} disabled={busy} onChange={e=>void changeStatus(memberTask,e.target.value as TaskStatus)}>{statuses.map(([value,label])=><option value={value} key={value}>{label}</option>)}</select>:<span className={"org-task-status "+memberTask.status}>{statuses.find(([value])=>value===memberTask.status)?.[1]}</span>}</div>)}</div>}<div className="org-task-card-actions">{!isGroup&&<button type="button" className="outline-button" onClick={()=>setDiscussionTask(task)}><MessageCircle size={15}/>Discussion</button>}{!isGroup&&task.can_update_status&&<label>Status<select aria-label={`Status for ${task.title}`} value={task.status} disabled={busy} onChange={e=>void changeStatus(task,e.target.value as TaskStatus)}>{statuses.map(([value,label])=><option value={value} key={value}>{label}</option>)}</select></label>}{task.can_manage&&task.assignment_type==='employee'&&!isGroup&&<button className="outline-button" type="button" disabled={busy} aria-label={`Edit ${task.title}`} onClick={()=>void openForm(task)}><Pencil size={14}/>Edit</button>}{task.can_manage&&<button className="outline-button task-delete-button" type="button" disabled={busy} aria-label={task.assignment_type==='employee'?'Delete '+task.title:'Delete entire assignment '+task.title} onClick={()=>{setDeleteError('');setDeleting(task);}}><Trash2 size={14}/>{task.assignment_type==='employee'?'Delete':'Delete assignment'}</button>}</div>
    </article>})}</div>
    {!focusedTaskId&&(page>1||hasMore)&&<div className="task-page-controls"><button type="button" className="outline-button" disabled={page===1||loading} onClick={()=>setPage(n=>n-1)}>Previous</button><span>Page {page}</span><button type="button" className="outline-button" disabled={!hasMore||loading} onClick={()=>setPage(n=>n+1)}>Next</button></div>}
    </div></>}
    </div></div>
    {discussionTask&&<WorkspaceDialog title={discussionTask.title+' · Discussion'} onClose={()=>setDiscussionTask(null)}><TaskDiscussion taskId={discussionTask.id}/></WorkspaceDialog>}
    {deleting&&<WorkspaceDialog title="Delete task" busy={busy} onClose={()=>setDeleting(null)}>
      <div className="task-delete-confirm"><p>Delete <strong>{deleting.title}</strong>?</p><p>{deleting.assignment_type==='employee'?'This removes the task for '+deleting.assignee.full_name+'. Other employees’ individual assignments will remain unchanged.':'This removes the entire shared assignment for all of its assigned employees, including their task progress.'} This action cannot be undone.</p>
      {deleteError&&<p className="org-work-error" role="alert">{deleteError}</p>}
      <div className="org-work-actions"><button type="button" className="outline-button" disabled={busy} onClick={()=>setDeleting(null)}>Cancel</button><button type="button" className="outline-button task-delete-button" disabled={busy} onClick={()=>void deleteTask()}><Trash2 size={14}/>{busy?'Deleting…':deleting.assignment_type==='employee'?'Delete task':'Delete entire assignment'}</button></div></div>
    </WorkspaceDialog>}
    {editing!==undefined&&<WorkspaceDialog title={editing?'Edit employee task':'Assign task'} busy={busy} onClose={()=>setEditing(undefined)}>{formError&&<p className="org-work-error" role="alert">{formError}</p>}<TaskForm task={editing} people={people} departments={departments} teams={teams} busy={busy} onCancel={()=>setEditing(undefined)} onSubmit={data=>void save(data)}/></WorkspaceDialog>}
  </section>;
}
