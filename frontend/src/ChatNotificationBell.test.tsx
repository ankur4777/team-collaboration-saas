import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {act,cleanup,render,screen,waitFor} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import ChatNotificationBell from './ChatNotificationBell';
import {api,meetingsApi,type EmployeeTask,type ChatThread} from './api';
import {WORKSPACE_LIVE_REFRESH} from './useWorkspaceLiveRefresh';

vi.mock('./api',()=>({api:{chats:vi.fn(),channelNotifications:vi.fn(),notificationPreferences:vi.fn(),mentionNotifications:vi.fn(),employeeTasks:vi.fn(),resendVerification:vi.fn(),workspaceFileNotificationHistory:vi.fn()},meetingsApi:{notifications:vi.fn(),notificationHistory:vi.fn(),read:vi.fn()}}));
beforeEach(()=>{
  vi.mocked(meetingsApi.notifications).mockResolvedValue({results:[]});
  vi.mocked(meetingsApi.notificationHistory).mockResolvedValue({results:[]});
  vi.mocked(api.workspaceFileNotificationHistory).mockResolvedValue({results:[]});
  vi.mocked(meetingsApi.read).mockResolvedValue({status:'read'});
  vi.stubGlobal('WebSocket',class {close(){}});
  vi.mocked(api.chats).mockResolvedValue([]);
  vi.mocked(api.employeeTasks).mockResolvedValue({results:[],can_assign:false,limit:200});
  vi.mocked(api.channelNotifications).mockResolvedValue([]);
  vi.mocked(api.mentionNotifications).mockResolvedValue({results:[]});
  vi.mocked(api.notificationPreferences).mockResolvedValue({direct_chats:false,group_chats:false,team_channels:false,task_notifications:true,meeting_notifications:true,sound_enabled:false,desktop_notifications:false});
  vi.mocked(api.resendVerification).mockResolvedValue({detail:'Verification instructions have been sent.'});
});
afterEach(()=>{cleanup();vi.clearAllMocks();vi.unstubAllGlobals();});
const mount=(emailVerified=false)=>render(<ChatNotificationBell workspaceId="org-1" userId="user-1" emailVerified={emailVerified} onOpenChat={()=>{}} onOpenChannel={()=>{}}/>);

describe('Email verification in notifications',()=>{
  it('keeps the reminder inside the closed notification dropdown and counts it even with conversation alerts disabled',async()=>{
    const user=userEvent.setup();mount();
    expect(screen.queryByText('Please verify your email address')).toBeNull();
    await user.click(screen.getByRole('button',{name:'Notifications, 1 unread notifications'}));
    expect(screen.getByRole('region',{name:'Email verification reminder'})).toBeTruthy();
    await waitFor(()=>expect(api.notificationPreferences).toHaveBeenCalled());
    expect(screen.queryByText('No unread mentions or conversations in this workspace.')).toBeNull();
  });
  it('prevents resending while pending and displays success only in notifications',async()=>{
    let resolve!:(value:{detail:string})=>void;
    vi.mocked(api.resendVerification).mockImplementation(()=>new Promise(done=>{resolve=done;}));
    const user=userEvent.setup();mount();
    await user.click(screen.getByRole('button',{name:/Notifications,/}));
    await user.click(screen.getByRole('button',{name:'Resend verification'}));
    expect((screen.getByRole('button',{name:'Sending…'}) as HTMLButtonElement).disabled).toBe(true);
    resolve({detail:'Verification instructions have been sent.'});
    expect(await screen.findByRole('status')).toHaveProperty('textContent','Verification instructions have been sent.');
    expect(api.resendVerification).toHaveBeenCalledTimes(1);
    await user.click(screen.getByRole('button',{name:'Close notifications'}));
    expect(screen.queryByRole('status')).toBeNull();
  });
  it('shows a resend error and allows retry',async()=>{
    vi.mocked(api.resendVerification).mockRejectedValueOnce(new Error('Please wait before trying again.'));
    const user=userEvent.setup();mount();
    await user.click(screen.getByRole('button',{name:/Notifications,/}));
    await user.click(screen.getByRole('button',{name:'Resend verification'}));
    expect(await screen.findByRole('alert')).toHaveProperty('textContent','Please wait before trying again.');
    await user.click(screen.getByRole('button',{name:'Resend verification'}));
    expect(await screen.findByRole('status')).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
  });
  it('removes the reminder and its badge count after verification',async()=>{
    const user=userEvent.setup();const view=mount();
    await user.click(screen.getByRole('button',{name:/Notifications,/}));
    view.rerender(<ChatNotificationBell workspaceId="org-1" userId="user-1" emailVerified onOpenChat={()=>{}} onOpenChannel={()=>{}}/>);
    expect(screen.getByRole('button',{name:'Notifications, 0 unread notifications'})).toBeTruthy();
    expect(screen.queryByRole('button',{name:'Resend verification'})).toBeNull();
    expect(screen.getByText('No unread mentions or conversations in this workspace.')).toBeTruthy();
  });
  it('shows meeting invitations and opens the meeting from the notification center',async()=>{
    vi.mocked(meetingsApi.notifications).mockResolvedValue({results:[{id:'meeting-1',title:'Project review',starts_at:new Date().toISOString(),kind:'invited'}]});
    const onOpenMeeting=vi.fn();const user=userEvent.setup();
    render(<ChatNotificationBell workspaceId="org-1" userId="user-1" emailVerified onOpenMeeting={onOpenMeeting} onOpenChat={()=>{}} onOpenChannel={()=>{}}/>);
    await user.click(await screen.findByRole('button',{name:'Notifications, 1 unread notifications'}));
    await user.click(screen.getByRole('button',{name:/Project review/}));
    expect(onOpenMeeting).toHaveBeenCalledWith('meeting-1');
    expect(meetingsApi.read).toHaveBeenCalledWith('meeting-1');
  });

});


describe('Recent notification history',()=>{
  it('shows read meetings and shared files without increasing the unread badge',async()=>{
    vi.mocked(meetingsApi.notificationHistory).mockResolvedValue({results:[{id:'past',title:'Past review',starts_at:'2026-12-01T10:00:00Z',kind:'invited',read:true}]});
    vi.mocked(api.workspaceFileNotificationHistory).mockResolvedValue({results:[{id:'file',name:'Notes.pdf',uploaded_by:{full_name:'Colleague'},created_at:'2026-12-02T10:00:00Z',read:true}]});
    const user=userEvent.setup();mount(true);
    await user.click(screen.getByRole('button',{name:'Notifications, 0 unread notifications'}));
    await user.click(screen.getByRole('button',{name:'History'}));
    expect(await screen.findByText('Past review')).toBeTruthy();
    expect(await screen.findByText('Notes.pdf')).toBeTruthy();
    expect(screen.getByRole('button',{name:'Notifications, 0 unread notifications'})).toBeTruthy();
    await user.click(screen.getByRole('button',{name:'Unread'}));
    expect(screen.queryByText('Past review')).toBeNull();
  });
});
describe('Independent automatic notification feeds',()=>{
  it('receives new meetings and messages even if a different endpoint fails',async()=>{
    vi.mocked(api.mentionNotifications).mockRejectedValue(Object.assign(new Error('Restricted'),{status:403}));
    vi.mocked(api.notificationPreferences).mockResolvedValue({direct_chats:true,group_chats:true,team_channels:false,task_notifications:true,meeting_notifications:true,sound_enabled:false,desktop_notifications:false});
    mount(true);
    await waitFor(()=>expect(meetingsApi.notifications).toHaveBeenCalled());
    await act(async()=>{});
    vi.mocked(api.chats).mockResolvedValue([{id:'chat',kind:'direct',unread_count:2,participants:[]} as unknown as ChatThread]);
    vi.mocked(meetingsApi.notifications).mockResolvedValue({results:[{id:'meeting-new',title:'New meeting',starts_at:new Date().toISOString(),kind:'invited'}]});
    await act(async()=>{window.dispatchEvent(new Event(WORKSPACE_LIVE_REFRESH));});
    expect(await screen.findByRole('button',{name:'Notifications, 3 unread notifications'})).toBeTruthy();
    expect((await screen.findByRole('status',{name:'Meeting notification'})).textContent).toContain('New meeting invitation');
    vi.mocked(meetingsApi.notifications).mockRejectedValueOnce(new Error('Network'));
    await act(async()=>{window.dispatchEvent(new Event(WORKSPACE_LIVE_REFRESH));});
    expect(screen.getByRole('button',{name:'Notifications, 3 unread notifications'})).toBeTruthy();
  });
  it('shows a new direct-message popup, opens its chat, and does not replay on refresh',async()=>{
    vi.mocked(api.notificationPreferences).mockResolvedValue({direct_chats:true,group_chats:true,team_channels:false,task_notifications:true,meeting_notifications:true,sound_enabled:false,desktop_notifications:false});
    const onOpenChat=vi.fn();
    const user=userEvent.setup();
    const thread={id:'chat-1',kind:'direct',unread_count:0,participants:[{user:{id:'sender',full_name:'Ankur'}}]} as unknown as ChatThread;
    vi.mocked(api.chats).mockResolvedValue([thread]);
    render(<ChatNotificationBell workspaceId="org-1" userId="user-1" emailVerified onOpenChat={onOpenChat} onOpenChannel={()=>{}}/>);
    await waitFor(()=>expect(api.chats).toHaveBeenCalled());
    await act(async()=>{});
    vi.mocked(api.chats).mockResolvedValue([{...thread,unread_count:1}]);
    await act(async()=>{window.dispatchEvent(new Event(WORKSPACE_LIVE_REFRESH));});
    const popup=await screen.findByRole('status',{name:'Chat message notification'});
    expect(popup.textContent).toContain('Ankur');
    expect(popup.querySelector('.file-shared-toast-time')?.textContent).toBe('Just now');
    expect(popup.querySelector('button[aria-label="Dismiss chat notification"]')).not.toBeNull();
    await user.click(screen.getByRole('button',{name:/Ankur New message/}));
    expect(onOpenChat).toHaveBeenCalledWith('chat-1');
    await act(async()=>{window.dispatchEvent(new Event(WORKSPACE_LIVE_REFRESH));});
    expect(screen.queryByRole('status',{name:'Chat message notification'})).toBeNull();
    vi.mocked(api.chats).mockResolvedValue([{...thread,unread_count:0}]);
    await act(async()=>{window.dispatchEvent(new Event(WORKSPACE_LIVE_REFRESH));});
    expect(screen.queryByRole('status',{name:'Chat message notification'})).toBeNull();
  });
  it('does not pop up muted chats and does show new group messages',async()=>{
    vi.mocked(api.notificationPreferences).mockResolvedValue({direct_chats:true,group_chats:true,team_channels:false,task_notifications:true,meeting_notifications:true,sound_enabled:false,desktop_notifications:false});
    mount(true);
    await waitFor(()=>expect(api.chats).toHaveBeenCalled());
    await act(async()=>{});
    vi.mocked(api.chats).mockResolvedValue([
      {id:'muted',kind:'direct',is_muted:true,unread_count:1,participants:[]} as unknown as ChatThread,
      {id:'group',kind:'group',title:'Engineering',unread_count:2,participants:[]} as unknown as ChatThread,
    ]);
    await act(async()=>{window.dispatchEvent(new Event(WORKSPACE_LIVE_REFRESH));});
    const popup=await screen.findByRole('status',{name:'Chat message notification'});
    expect(popup.textContent).toContain('Engineering');
    expect(popup.textContent).toContain('2 new messages');
  });
  it('loads task alerts for a task-only HOD without querying disabled chat or mention routes',async()=>{
    vi.mocked(api.employeeTasks).mockResolvedValue({results:[{id:'task',title:'New task',assignee:{id:'user-1'},assigned_by:{id:'manager'},assignment_dismissed_at:null,seen_at:null} as unknown as EmployeeTask],can_assign:false,limit:200});
    render(<ChatNotificationBell workspaceId="org-1" userId="user-1" emailVerified enabledModules={[]} tasksEnabled onOpenChat={()=>{}} onOpenChannel={()=>{}}/>);
    expect(await screen.findByRole('button',{name:'Notifications, 1 unread notifications'})).toBeTruthy();
    expect(api.chats).not.toHaveBeenCalled();
    expect(api.mentionNotifications).not.toHaveBeenCalled();
    expect(meetingsApi.notifications).not.toHaveBeenCalled();
  });
});


describe('Android message arrival notifications',()=>{
  const queue=()=>((window as Window&{__twAndroidAlerts?:Array<{kind:string;count?:number;sound?:boolean}>}).__twAndroidAlerts||[]);
  it('shows both alerts even when a new incoming message has already been read, without repeating',async()=>{
    vi.spyOn(navigator,'userAgent','get').mockReturnValue('Android TeamWorkspaceAndroid/1.6');
    queue().splice(0);
    vi.mocked(api.notificationPreferences).mockResolvedValue({direct_chats:true,group_chats:true,team_channels:false,task_notifications:true,meeting_notifications:true,sound_enabled:true,desktop_notifications:false});
    const thread={id:'chat-1',kind:'direct',unread_count:0,participants:[{user:{id:'sender',full_name:'Ankur'}}],latest_incoming:{id:'old',created_at:'2026-12-19T10:00:00Z'}} as unknown as ChatThread;
    vi.mocked(api.chats).mockResolvedValue([thread]);mount(true);
    await act(async()=>{});
    expect(queue().filter(e=>e.kind==='message')).toHaveLength(0);
    vi.mocked(api.chats).mockResolvedValue([{...thread,latest_incoming:{id:'new',created_at:'2026-12-19T10:00:01Z'}}]);
    await act(async()=>{window.dispatchEvent(new Event(WORKSPACE_LIVE_REFRESH));});
    expect((await screen.findByRole('status',{name:'Chat message notification'})).textContent).toContain('Ankur');
    expect(queue().filter(e=>e.kind==='message')).toEqual([{kind:'message',count:1,sound:true}]);
    await act(async()=>{window.dispatchEvent(new Event(WORKSPACE_LIVE_REFRESH));});
    expect(queue().filter(e=>e.kind==='message')).toHaveLength(1);
    vi.mocked(api.chats).mockResolvedValue([thread]);
    await act(async()=>{window.dispatchEvent(new Event(WORKSPACE_LIVE_REFRESH));});
    expect(queue().filter(e=>e.kind==='message')).toHaveLength(1);
  });
});
