import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {cleanup,fireEvent,render,screen,waitFor} from '@testing-library/react';
import WorkspaceOverview from './WorkspaceOverview';
import {api,meetingsApi} from './api';
import {mailApi} from './mailApi';

vi.mock('./api',()=>({
  api:{workspaceOverview:vi.fn(),chats:vi.fn(),updateEmployeeTask:vi.fn()},
  meetingsApi:{list:vi.fn(),notificationHistory:vi.fn()}
}));
vi.mock('./mailApi',()=>({mailApi:{accounts:vi.fn(),messages:vi.fn(),folders:vi.fn()}}));

const task={id:'task-1',title:'Review roadmap',assignee:{id:'employee'},status:'todo',due_date:null,can_update_status:true};
const props={workspaceId:'workspace',userId:'employee',admin:false,enabled:()=>true,
  onNavigate:vi.fn(),onTasks:vi.fn(),onChat:vi.fn(),onMeeting:vi.fn(),onCompose:vi.fn()};

beforeEach(()=>{
  vi.clearAllMocks();
  vi.mocked(api.workspaceOverview).mockResolvedValue({
    open_tasks:1,tasks:[task],active_employees:3,
    task_stats:{total:4,completed:2,pending:1,overdue:1,undated_completed:0},
    weekly_completed:[{date:'2026-12-28',count:2}],
    deadline_tasks:[{id:'task-1',title:'Upcoming review',due_date:'2026-12-29'}],
    recent_assignments:[],shared_file_count:1,recent_files:[{id:'file',name:'Notes.pdf',created_at:'2026-12-28T10:00:00Z',uploaded_by:'Colleague'}],
    departments:[{id:'dept',name:'Product',employees:3,open_tasks:1,total_tasks:2}]
  } as Awaited<ReturnType<typeof api.workspaceOverview>>);
  vi.mocked(api.chats).mockResolvedValue([]);
  vi.mocked(meetingsApi.list).mockResolvedValue({results:[],limit:500});
  vi.mocked(meetingsApi.notificationHistory).mockResolvedValue({results:[]});
  vi.mocked(mailApi.accounts).mockResolvedValue([]);
});
afterEach(cleanup);

describe('workspace role dashboards',()=>{
  it('shows employee tasks and opens the task board',async()=>{
    render(<WorkspaceOverview {...props}/>);
    expect(screen.getByRole('heading',{name:'My workspace'})).toBeTruthy();
    expect(await screen.findByText('Review roadmap')).toBeTruthy();
    fireEvent.click(screen.getByText('Review roadmap'));
    expect(props.onTasks).toHaveBeenCalled();
    expect(screen.queryByText('Department overview')).toBeNull();
  });
  it('fills the personal dashboard with enabled metrics and preserves navigation',async()=>{
    const {container}=render(<WorkspaceOverview {...props} enabled={module=>['tasks','meetings','calendar','chats'].includes(module)}/>);
    expect(container.querySelector('.personal-workspace-overview')).toBeTruthy();
    expect(container.querySelector('.wo-personal-split')).toBeTruthy();
    expect(container.querySelectorAll('.wo-metrics button')).toHaveLength(3);
    expect(await screen.findByText('No recent chats yet.')).toBeTruthy();
    expect(await screen.findByRole('heading',{name:'My task progress'})).toBeTruthy();
    expect(screen.getByText('Upcoming review')).toBeTruthy();
    expect(screen.queryByRole('heading',{name:'Recent shared files'})).toBeNull();
    fireEvent.click(screen.getByRole('button',{name:/Unread chats/}));
    expect(props.onNavigate).toHaveBeenCalledWith('chats');
    expect(screen.queryByRole('heading',{name:'Email inbox'})).toBeNull();
    fireEvent.click(screen.getByRole('button',{name:/View calendar/}));
    expect(props.onNavigate).toHaveBeenCalledWith('calendar');
  });
  it('shows admin workload and department navigation',async()=>{
    const {container}=render(<WorkspaceOverview {...props} admin/>);
    expect(container.querySelector('.personal-workspace-overview')).toBeNull();
    expect(screen.getByRole('heading',{name:'Workspace overview'})).toBeTruthy();
    expect(await screen.findByText('1 open / 2')).toBeTruthy();
    fireEvent.click(screen.getByRole('button',{name:/View departments/}));
    expect(props.onNavigate).toHaveBeenCalledWith('departments');
  });
  it('completes an authorized task and refreshes the summary',async()=>{
    vi.mocked(api.updateEmployeeTask).mockResolvedValue({...task,status:'done'} as Awaited<ReturnType<typeof api.updateEmployeeTask>>);
    render(<WorkspaceOverview {...props}/>);
    fireEvent.click(await screen.findByRole('checkbox',{name:'Complete Review roadmap'}));
    await waitFor(()=>expect(api.updateEmployeeTask).toHaveBeenCalledWith('task-1',{status:'done'}));
  });
  it('hides unavailable modules',()=>{
    render(<WorkspaceOverview {...props} enabled={()=>false}/>);
    expect(screen.queryByRole('heading',{name:'Email inbox'})).toBeNull();
    expect(screen.queryByRole('heading',{name:'My tasks'})).toBeNull();
    expect(screen.queryByRole('heading',{name:'My task progress'})).toBeNull();
    expect(screen.queryByRole('heading',{name:'Recent shared files'})).toBeNull();
    expect(api.workspaceOverview).not.toHaveBeenCalled();
  });
});
