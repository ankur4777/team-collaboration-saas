import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {cleanup,render,screen,within,waitFor} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {api,type ChatDirectoryData,type DirectoryMember,type EmployeeTask} from './api';
import ChatDirectory from './ChatDirectory';
import TasksPanel from './TasksPanel';

const senior:DirectoryMember={id:'senior-membership',role:'member',job_title:'Project Manager',position_rank:1,is_senior:true,user:{id:'senior',full_name:'Senior Employee',email:'senior@example.test'}};
const employee:DirectoryMember={id:'employee-membership',role:'member',job_title:'Developer',position_rank:10,is_senior:false,user:{id:'employee',full_name:'Junior Employee',email:'junior@example.test'}};
const directory:ChatDirectoryData={departments:[{id:'engineering',name:'Engineering'}],teams:[{id:'platform',name:'Platform',department_id:'engineering',members:[senior,employee]}],members:[senior,employee],can_manage:true,can_create_groups:true,can_assign_tasks:true};
const task:EmployeeTask={id:'task',assignment_batch_id:'task',assignment_type:'employee',assignment_target_name:'Junior Employee',seen_at:null,assignment_dismissed_at:null,seen_notification_dismissed_at:null,title:'Build release',description:'Prepare the project release',assignee:{...employee.user,email_verified:true},assigned_by:{...senior.user,email_verified:true},status:'todo',priority:'high',due_date:'2026-12-20',created_at:'2026-11-27T12:00:00Z',updated_at:'2026-11-27T12:00:00Z',can_manage:true,can_update_status:true};
if(!HTMLDialogElement.prototype.showModal)HTMLDialogElement.prototype.showModal=function(){this.setAttribute('open','');};
if(!HTMLDialogElement.prototype.close)HTMLDialogElement.prototype.close=function(){this.removeAttribute('open');};
beforeEach(()=>{
  vi.spyOn(api,'chatDirectory').mockResolvedValue(directory);
  vi.spyOn(api,'employeeTasks').mockResolvedValue({results:[task],can_assign:true,limit:200});
  vi.spyOn(api,'createEmployeeTask').mockResolvedValue({created_count:1});
  vi.spyOn(api,'updateEmployeeTask').mockResolvedValue(task);
  vi.spyOn(api,'deleteEmployeeTask').mockResolvedValue();
  vi.spyOn(api,'updateDirectoryMember').mockResolvedValue(senior);
});
afterEach(()=>{cleanup();vi.restoreAllMocks();});

describe('HOD task assignment',()=>{
  it('uses the normal task dialog and limits selectable recipients to the assigned department',async()=>{
    const head={...senior,role:'member',department_id:'engineering',is_senior:false,user:{...senior.user,hod_department:'Engineering'}};
    const own={...employee,department_id:'engineering'};
    const other={...employee,id:'other-member',department_id:'sales',user:{...employee.user,id:'other',full_name:'Other department'}};
    const admin={...employee,id:'admin-member',role:'admin',department_id:'engineering',user:{...employee.user,id:'admin',full_name:'Company Admin'}};
    vi.mocked(api.chatDirectory).mockResolvedValue({...directory,members:[head,own,other,admin],departments:[...directory.departments,{id:'sales',name:'Sales'}],can_assign_tasks:true});
    vi.mocked(api.employeeTasks).mockResolvedValue({results:[],can_assign:true,assignment_department_id:'engineering',limit:200});
    const user=userEvent.setup();
    render(<TasksPanel workspaceId="workspace" currentUserId="senior"/>);
    await user.click(await screen.findByRole('button',{name:'Assign task'}));
    const dialog=screen.getByRole('dialog',{name:'Assign task'});
    expect(within(dialog).queryByRole('checkbox',{name:/Other department/})).toBeNull();
    expect(within(dialog).queryByRole('checkbox',{name:/Company Admin/})).toBeNull();
    await user.click(within(dialog).getByRole('checkbox',{name:'Select Junior Employee'}));
    await user.type(within(dialog).getByLabelText('Task title'),'Review project');
    await user.click(within(dialog).getByRole('button',{name:'Assign task'}));
    await waitFor(()=>expect(api.createEmployeeTask).toHaveBeenCalledWith({title:'Review project',description:'',priority:'normal',due_date:null,assignment_type:'employee',assignee_id:'employee'}));
  });
});

describe('Tasks board presentation',()=>{
  const assignment=(id:string,name:string,status:EmployeeTask['status']):EmployeeTask=>({...task,id,assignee:{...task.assignee,id,full_name:name},status,assignment_type:'department',assignment_batch_id:'batch',assignment_target_name:'Engineering',seen_at:null,assignment_dismissed_at:null,seen_notification_dismissed_at:null,can_manage:true,can_update_status:false});
  it('searches employee names without hiding other members of a matching department assignment',async()=>{
    vi.mocked(api.employeeTasks).mockResolvedValue({results:[assignment('one','Ananya','done'),assignment('two','Ankur','todo')],can_assign:true,limit:200});
    const user=userEvent.setup();
    render(<TasksPanel workspaceId="workspace" currentUserId="manager"/>);
    await screen.findByRole('heading',{name:'Build release'});
    await user.type(screen.getByRole('textbox',{name:'Search shown tasks'}),'Ananya');
    expect(screen.getByText('Ankur')).toBeTruthy();
    expect(screen.getByRole('button',{name:'Delete entire assignment '+task.title})).toBeTruthy();
    expect(screen.getByRole('progressbar',{name:'Build release completion'}).getAttribute('aria-valuenow')).toBe('1');
    expect(within(screen.getByRole('article')).getByText('In progress')).toBeTruthy();
    await user.clear(screen.getByRole('textbox',{name:'Search shown tasks'}));
    await user.type(screen.getByRole('textbox',{name:'Search shown tasks'}),'No such project');
    expect(screen.getByRole('heading',{name:'No matching tasks'})).toBeTruthy();
    expect(screen.queryByRole('heading',{name:'Build release'})).toBeNull();
    await user.click(within(screen.getByRole('heading',{name:'No matching tasks'}).parentElement!).getByRole('button',{name:'Clear filters'}));
    expect(screen.getByRole('heading',{name:'Build release'})).toBeTruthy();
  });
  it('offers the first assignment action only to users allowed to assign tasks',async()=>{
    vi.mocked(api.employeeTasks).mockResolvedValue({results:[],can_assign:false,limit:200});
    const view=render(<TasksPanel workspaceId="workspace" currentUserId="manager"/>);
    await screen.findByRole('heading',{name:'Your next project starts here'});
    expect(screen.queryByRole('button',{name:'Assign your first task'})).toBeNull();
    vi.mocked(api.employeeTasks).mockResolvedValue({results:[],can_assign:true,limit:200});
    const user=userEvent.setup();
    await user.click(screen.getByRole('button',{name:'Refresh'}));
    await user.click(await screen.findByRole('button',{name:'Assign your first task'}));
    expect(screen.getByRole('dialog',{name:'Assign task'})).toBeTruthy();
    view.unmount();
  });
});

describe('Department employee directory',()=>{
  it('opens department then team and starts only the selected employee chat',async()=>{
    const user=userEvent.setup(),onStartChat=vi.fn();
    render(<ChatDirectory data={directory} loading={false} currentUserId="me" onReload={vi.fn()} onStartChat={onStartChat}/>);
    expect(screen.queryByRole('button',{name:/Chat with/})).toBeNull();
    await user.click(screen.getByRole('button',{name:/Engineering/}));
    expect(screen.queryByRole('button',{name:/Chat with/})).toBeNull();
    await user.click(screen.getByRole('button',{name:/Platform/}));
    expect(screen.getAllByRole('button',{name:/Chat with/}).map(row=>row.getAttribute('aria-label'))).toEqual(['Chat with Senior Employee','Chat with Junior Employee']);
    expect(onStartChat).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button',{name:'Chat with Junior Employee'}));
    expect(onStartChat).toHaveBeenCalledWith(employee.user.email);
  });

  it('shows existing teams without a department under Unassigned',async()=>{
    render(<ChatDirectory data={{...directory,departments:[],teams:[{...directory.teams[0],department_id:null}]}} loading={false} currentUserId="me" onReload={vi.fn()} onStartChat={vi.fn()}/>);
    await userEvent.setup().click(screen.getByRole('button',{name:/^Teams\b/}));
    expect(screen.getByRole('button',{name:/Platform/})).toBeTruthy();
  });

  it('allows admins to assign the separate Senior role and position order',async()=>{
    const user=userEvent.setup(),reload=vi.fn();
    render(<ChatDirectory data={directory} loading={false} currentUserId="me" onReload={reload} onStartChat={vi.fn()}/>);
    await user.click(screen.getByRole('button',{name:'Manage departments and positions'}));
    const dialog=within(screen.getByRole('dialog'));
    await user.selectOptions(dialog.getByLabelText('Employee'),employee.id);
    await user.clear(dialog.getByLabelText('Position title'));
    await user.type(dialog.getByLabelText('Position title'),'Team Lead');
    await user.clear(dialog.getByLabelText('Position order (1 is highest)'));
    await user.type(dialog.getByLabelText('Position order (1 is highest)'),'2');
    await user.selectOptions(dialog.getByLabelText('Employee role'),'senior');
    await user.click(dialog.getByRole('button',{name:'Save employee position'}));
    await waitFor(()=>expect(api.updateDirectoryMember).toHaveBeenCalledWith(employee.id,{job_title:'Team Lead',position_rank:2,is_senior:true}));
    expect(reload).toHaveBeenCalled();
  });

  it('hides management controls for ordinary employees',()=>{
    render(<ChatDirectory data={{...directory,can_manage:false}} loading={false} currentUserId="me" onReload={vi.fn()} onStartChat={vi.fn()}/>);
    expect(screen.queryByRole('button',{name:'Manage departments and positions'})).toBeNull();
  });
});

describe('Employee tasks',()=>{
  it('retains edit and status controls and offers deletion to managers',async()=>{
    render(<TasksPanel workspaceId="workspace" currentUserId="manager"/>);
    await screen.findByRole('heading',{name:task.title});
    expect(screen.getByRole('button',{name:'Edit '+task.title})).toBeTruthy();
    expect(screen.getByLabelText('Status for '+task.title)).toBeTruthy();
    expect(screen.getByRole('button',{name:'Delete '+task.title})).toBeTruthy();
  });
  it('lets a Senior assign a task with employee, due date and priority',async()=>{
    const user=userEvent.setup();
    render(<TasksPanel workspaceId="workspace" currentUserId="senior"/>);
    await user.click(await screen.findByRole('button',{name:'Assign task'}));
    const dialog=within(screen.getByRole('dialog'));
    await user.type(dialog.getByLabelText('Task title'),'Review release');
    await user.type(dialog.getByLabelText('Description'),'Review all checks');
    await user.click(dialog.getByRole('checkbox',{name:'Select Junior Employee'}));
    await user.type(dialog.getByLabelText('Due date'),'2026-12-20');
    await user.selectOptions(dialog.getByLabelText('Priority'),'high');
    await user.click(dialog.getByRole('button',{name:'Assign task'}));
    await waitFor(()=>expect(api.createEmployeeTask).toHaveBeenCalledWith({title:'Review release',description:'Review all checks',assignment_type:'employee',assignee_id:'employee',priority:'high',due_date:'2026-12-20'}));
    await waitFor(()=>expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('assigns a task to multiple selected employees using a single request',async()=>{
    const user=userEvent.setup();
    render(<TasksPanel workspaceId="workspace" currentUserId="manager"/>);
    await user.click(await screen.findByRole('button',{name:'Assign task'}));
    const dialog=within(screen.getByRole('dialog'));
    await user.type(dialog.getByLabelText('Task title'),'Joint review');
    expect((dialog.getByRole('button',{name:'Assign task'}) as HTMLButtonElement).disabled).toBe(true);
    await user.click(dialog.getByRole('checkbox',{name:'Select Senior Employee'}));
    await user.click(dialog.getByRole('checkbox',{name:'Select Junior Employee'}));
    await user.click(dialog.getByRole('button',{name:'Assign task'}));
    await waitFor(()=>expect(api.createEmployeeTask).toHaveBeenCalledWith({title:'Joint review',description:'',assignment_type:'employee',assignee_ids:['senior','employee'],priority:'normal',due_date:null}));
    expect(api.createEmployeeTask).toHaveBeenCalledTimes(1);
  });
  it('requires confirmation and removes a task only after successful deletion',async()=>{
    const user=userEvent.setup();
    render(<TasksPanel workspaceId="workspace" currentUserId="manager"/>);
    await user.click(await screen.findByRole('button',{name:'Delete '+task.title}));
    await user.click(within(screen.getByRole('dialog',{name:'Delete task'})).getByRole('button',{name:'Cancel'}));
    expect(api.deleteEmployeeTask).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button',{name:'Delete '+task.title}));
    vi.mocked(api.deleteEmployeeTask).mockRejectedValueOnce(new Error('Permission denied'));
    await user.click(within(screen.getByRole('dialog',{name:'Delete task'})).getByRole('button',{name:'Delete task'}));
    expect(await screen.findByRole('alert')).toHaveProperty('textContent','Permission denied');
    expect(screen.getByRole('heading',{name:task.title})).toBeTruthy();
    vi.mocked(api.employeeTasks).mockResolvedValue({results:[],can_assign:true,limit:200});
    await user.click(within(screen.getByRole('dialog',{name:'Delete task'})).getByRole('button',{name:'Delete task'}));
    await waitFor(()=>expect(screen.queryByRole('dialog')).toBeNull());
    expect(api.deleteEmployeeTask).toHaveBeenCalledWith(task.id);
    expect(screen.queryByRole('heading',{name:task.title})).toBeNull();
  });
  it('employees can change status without seeing management controls',async()=>{
    vi.mocked(api.employeeTasks).mockResolvedValue({results:[{...task,can_manage:false}],can_assign:false,limit:200});
    const user=userEvent.setup();
    render(<TasksPanel workspaceId="workspace" currentUserId="employee"/>);
    await screen.findByRole('heading',{name:task.title});
    expect(screen.queryByRole('button',{name:'Assign task'})).toBeNull();
    expect(screen.queryByRole('button',{name:'Edit '+task.title})).toBeNull();
    expect(screen.queryByRole('button',{name:'Delete '+task.title})).toBeNull();
    await user.selectOptions(screen.getByLabelText('Status for '+task.title),'in_progress');
    await waitFor(()=>expect(api.updateEmployeeTask).toHaveBeenCalledWith(task.id,{status:'in_progress'}));
  });

  it('retains the assignment form and shows server errors on failed save',async()=>{
    vi.mocked(api.createEmployeeTask).mockRejectedValue(new Error('Employee no longer belongs to this workspace'));
    const user=userEvent.setup();
    render(<TasksPanel workspaceId="workspace" currentUserId="senior"/>);
    await user.click(await screen.findByRole('button',{name:'Assign task'}));
    const dialog=within(screen.getByRole('dialog'));
    await user.type(dialog.getByLabelText('Task title'),'Review');
    await user.click(dialog.getByRole('checkbox',{name:'Select Junior Employee'}));
    await user.click(dialog.getByRole('button',{name:'Assign task'}));
    expect(await screen.findByRole('alert')).toHaveProperty('textContent','Employee no longer belongs to this workspace');
    expect(screen.getByRole('dialog')).toBeTruthy();
  });
});
