import {afterEach,describe,expect,it,vi} from 'vitest';
import {act,cleanup,render,screen,waitFor,fireEvent,within} from '@testing-library/react';
import ChatPanel from './ChatPanel';
import {api,type ChatThread,type Person} from './api';

vi.mock('./api',async importOriginal=>{
  const actual=await importOriginal<typeof import('./api')>();
  return {...actual,api:{...actual.api,chats:vi.fn(),chatDirectory:vi.fn(),chatMessagePage:vi.fn(),markChatRead:vi.fn(),chatPins:vi.fn()}};
});
vi.mock('./conversationSocket',async importOriginal=>({...await importOriginal<typeof import('./conversationSocket')>(),connectConversationSocket:(_path:string,callbacks:{onAttempt:()=>void})=>{callbacks.onAttempt();return ()=>{};}}));
const me:Person={id:'me',full_name:'Owner',email:'me@example.test',email_verified:true};
const peer:Person={id:'peer',full_name:'Colleague',email:'peer@example.test',email_verified:true};
const now='2026-01-01T12:00:00Z';
const thread:ChatThread={id:'chat',kind:'direct',title:'',created_at:now,updated_at:now,created_by:me,unread_count:1,participants:[me,peer].map(user=>({user,joined_at:now,last_read_at:null}))};
afterEach(()=>{cleanup();vi.resetAllMocks();});

describe('floating workspace chat',()=>{
  it('hides personal-chat shortcuts and opens pinned messages from the conversation menu',async()=>{
    HTMLElement.prototype.scrollIntoView=vi.fn();
    vi.mocked(api.chats).mockResolvedValue([thread]);
    vi.mocked(api.chatDirectory).mockResolvedValue({departments:[],teams:[],members:[],can_manage:true,can_create_groups:true,can_assign_tasks:true});
    vi.mocked(api.chatMessagePage).mockResolvedValue({items:[],has_more:false,next_cursor:null});
    vi.mocked(api.chatPins).mockResolvedValue({items:[],has_more:false});
    render(<ChatPanel workspaceId="org" currentUser={me} members={[]} section="chats" onSectionChange={()=>{}} floating surfaceVisible callsEnabled/>);
    await screen.findByRole('button',{name:'New group'});
    expect(screen.getByRole('button',{name:'New chat'})).toBeTruthy();
    fireEvent.click(await screen.findByRole('button',{name:/Colleague/}));
    const options=await screen.findByRole('button',{name:'Conversation options'});
    const toolbar=options.closest('.private-chat-toolbar');
    expect(toolbar).not.toBeNull();
    expect(toolbar?.contains(screen.getByRole('button',{name:'Start video call'}))).toBe(true);
    expect(toolbar?.contains(screen.getByRole('button',{name:'Open contact info'}))).toBe(true);
    const identity=toolbar?.querySelector('.chat-conversation-title');
    expect(options.closest('.chat-conversation-title')).toBe(identity);
    expect(identity?.querySelector('.presence-status')).not.toBeNull();
    expect(toolbar?.closest('.private-chat-page')?.querySelector('.chat-connected')).toBeNull();
    expect(screen.queryByRole('button',{name:'New group'})).toBeNull();
    expect(screen.queryByRole('button',{name:'New chat'})).toBeNull();
    expect(screen.queryByRole('button',{name:'Search in conversation'})).toBeNull();
    expect(screen.queryByRole('button',{name:'Pinned messages'})).toBeNull();
    fireEvent.click(options);
    const menu=screen.getByRole('group',{name:'Conversation actions'});
    expect(within(menu).getByRole('button',{name:'Search in conversation'})).toBeTruthy();
    fireEvent.click(within(menu).getByRole('button',{name:'Pinned messages'}));
    expect(await screen.findByText('No pinned messages yet.')).toBeTruthy();
    expect(api.chatPins).toHaveBeenCalledWith('chat');
    fireEvent.click(screen.getByRole('button',{name:'Close pinned messages'}));
    fireEvent.click(screen.getByRole('button',{name:'Back to conversations'}));
    expect(screen.getByRole('button',{name:'New group'})).toBeTruthy();
    expect(screen.getByRole('button',{name:'New chat'})).toBeTruthy();
  });
  it('keeps the conversation hidden and unread until the surface is opened',async()=>{
    HTMLElement.prototype.scrollIntoView=vi.fn();
    vi.spyOn(document,'visibilityState','get').mockReturnValue('visible');
    vi.mocked(api.chats).mockResolvedValue([thread]);
    vi.mocked(api.chatDirectory).mockResolvedValue({departments:[],teams:[],members:[],can_manage:false,can_create_groups:false,can_assign_tasks:false});
    vi.mocked(api.chatMessagePage).mockResolvedValue({items:[{id:'msg',body:'Hello',sender:peer,created_at:now,edited_at:null,deleted_at:null,reactions:[]}],has_more:false,next_cursor:null});
    vi.mocked(api.markChatRead).mockResolvedValue({last_read_at:now});
    const props={workspaceId:'org',currentUser:me,members:[],section:'chats' as const,onSectionChange:vi.fn(),floating:true,requestedChat:{id:'chat',nonce:1}};
    const view=render(<ChatPanel {...props} surfaceVisible={false}/>);
    await waitFor(()=>expect(api.chatMessagePage).toHaveBeenCalled());
    expect(api.markChatRead).not.toHaveBeenCalled();
    view.rerender(<ChatPanel {...props} surfaceVisible/>);
    expect(await screen.findByRole('button',{name:'Departments'})).toBeDefined();
    await waitFor(()=>expect(api.markChatRead).toHaveBeenCalledWith('chat','msg'));
    await act(async()=>{view.rerender(<ChatPanel {...props} surfaceVisible={false}/>);});
    expect(screen.queryByRole('button',{name:'Minimize chat'})).toBeNull();
  });
});


describe('manual conversation refresh feedback',()=>{
  const directory={departments:[],teams:[],members:[],can_manage:false,can_create_groups:false,can_assign_tasks:false};
  function openPanel(){
    vi.mocked(api.chats).mockResolvedValue([thread]);
    vi.mocked(api.chatDirectory).mockResolvedValue(directory);
    return render(<ChatPanel workspaceId="org" currentUser={me} members={[]} section="chats" onSectionChange={()=>{}}/>);
  }
  it('shows pending feedback, retains the list, and confirms a successful refresh',async()=>{
    openPanel();
    await screen.findByRole('button',{name:/Colleague/});
    let complete!:(rows:ChatThread[])=>void;
    vi.mocked(api.chats).mockImplementationOnce(()=>new Promise(resolve=>{complete=resolve;}));
    const button=screen.getByRole('button',{name:'Refresh chats'});
    fireEvent.click(button);
    expect(button).toHaveProperty('disabled',true);
    expect(button.getAttribute('aria-busy')).toBe('true');
    expect(screen.getByText('Refreshing…')).toBeTruthy();
    expect(screen.getByRole('button',{name:/Colleague/})).toBeTruthy();
    await act(async()=>complete([thread]));
    expect(await screen.findByText('Refreshed')).toBeTruthy();
    expect(button).toHaveProperty('disabled',false);
  });
  it('reports a failed refresh without removing the existing conversations',async()=>{
    openPanel();
    await screen.findByRole('button',{name:/Colleague/});
    vi.mocked(api.chats).mockRejectedValueOnce(new Error('Network unavailable'));
    fireEvent.click(screen.getByRole('button',{name:'Refresh chats'}));
    expect(await screen.findByText('Refresh failed. Try again.')).toBeTruthy();
    expect(screen.getByRole('button',{name:/Colleague/})).toBeTruthy();
    expect(screen.getByRole('button',{name:'Refresh chats'})).toHaveProperty('disabled',false);
  });
  it('also refreshes the directory when the Departments tab is selected',async()=>{
    openPanel();
    await screen.findByRole('button',{name:/Colleague/});
    fireEvent.click(screen.getByRole('button',{name:'Departments'}));
    const previous=vi.mocked(api.chatDirectory).mock.calls.length;
    fireEvent.click(screen.getByRole('button',{name:'Refresh chats'}));
    expect(await screen.findByText('Refreshed')).toBeTruthy();
    expect(vi.mocked(api.chatDirectory).mock.calls.length).toBeGreaterThan(previous);
  });
});


it('opens a chat directly at the last message without flashing an empty conversation',async()=>{
  vi.mocked(api.chats).mockResolvedValue([thread]);
  vi.mocked(api.chatDirectory).mockResolvedValue({departments:[],teams:[],members:[],can_manage:false,can_create_groups:false,can_assign_tasks:false});
  vi.mocked(api.chatPins).mockResolvedValue({items:[],has_more:false});
  vi.mocked(api.markChatRead).mockResolvedValue({last_read_at:now});
  let deliver!:(data:Awaited<ReturnType<typeof api.chatMessagePage>>)=>void;
  vi.mocked(api.chatMessagePage).mockImplementation(()=>new Promise(resolve=>{deliver=resolve;}));
  const view=render(<ChatPanel workspaceId="org" currentUser={me} members={[]} section="chats" onSectionChange={()=>{}}/>);
  fireEvent.click(await screen.findByRole('button',{name:/Colleague/}));
  expect(screen.getByText('Loading messages…')).toBeTruthy();
  expect(screen.queryByText('Start the conversation')).toBeNull();
  const history=view.container.querySelector('.private-chat-history') as HTMLDivElement;
  Object.defineProperty(history,'scrollHeight',{configurable:true,value:900});
  await waitFor(()=>expect(api.chatMessagePage).toHaveBeenCalled());
  await act(async()=>deliver({items:[{id:'latest',body:'Latest message',sender:peer,created_at:now,edited_at:null,deleted_at:null,reactions:[]}],has_more:false,next_cursor:null}));
  expect(await screen.findByText('Latest message')).toBeTruthy();
  expect(history.scrollTop).toBe(900);
  const composer=screen.getByRole('textbox',{name:'Write a message'});
  expect(history.contains(composer)).toBe(false);
});
