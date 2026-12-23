import {afterEach,describe,expect,it,vi} from 'vitest';
import {act,cleanup,render,screen,waitFor} from '@testing-library/react';
import ChatPanel from './ChatPanel';
import {api,type ChatThread,type Person} from './api';

vi.mock('./api',async importOriginal=>{
  const actual=await importOriginal<typeof import('./api')>();
  return {...actual,api:{...actual.api,chats:vi.fn(),chatDirectory:vi.fn(),chatMessagePage:vi.fn(),markChatRead:vi.fn()}};
});
vi.mock('./conversationSocket',async importOriginal=>({...await importOriginal<typeof import('./conversationSocket')>(),connectConversationSocket:(_path:string,callbacks:{onAttempt:()=>void})=>{callbacks.onAttempt();return ()=>{};}}));
const me:Person={id:'me',full_name:'Owner',email:'me@example.test',email_verified:true};
const peer:Person={id:'peer',full_name:'Colleague',email:'peer@example.test',email_verified:true};
const now='2026-01-01T12:00:00Z';
const thread:ChatThread={id:'chat',kind:'direct',title:'',created_at:now,updated_at:now,created_by:me,unread_count:1,participants:[me,peer].map(user=>({user,joined_at:now,last_read_at:null}))};
afterEach(()=>{cleanup();vi.resetAllMocks();});

describe('floating workspace chat',()=>{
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
