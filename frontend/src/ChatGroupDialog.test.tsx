import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {cleanup,render,screen,within} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import ChatPanel from './ChatPanel';
import {api,type Person} from './api';

vi.mock('./conversationSocket',()=>({connectConversationSocket:()=>()=>{},mergeFreshHistory:(items:unknown[])=>items}));
const person=(id:string,name:string):Person=>({id,full_name:name,email:id+'@example.test',email_verified:true});
const me=person('me','Workspace Admin');
const people=[person('ana','Ananya'),person('ankur','Ankur'),person('sara','Sara')];
beforeEach(()=>{
  vi.spyOn(api,'chats').mockResolvedValue([]);
  vi.spyOn(api,'chatDirectory').mockResolvedValue({departments:[],teams:[],members:people.map(user=>({id:user.id,user,role:'member',job_title:'Engineer',position_rank:100,is_senior:false})),can_manage:true,can_create_groups:true,can_assign_tasks:true});
});
afterEach(()=>{cleanup();vi.restoreAllMocks();});
async function openGroup(){
  const user=userEvent.setup();
  render(<ChatPanel workspaceId="org" currentUser={me} members={[]}/>);
  await user.click(await screen.findByRole('button',{name:'Create project group'}));
  return {user,dialog:within(screen.getByRole('dialog',{name:'New group chat'}))};
}
describe('Group creation dialog',()=>{
  it('keeps selected employees when searching and limits bulk actions to search results',async()=>{
    const {user,dialog}=await openGroup();
    await user.click(dialog.getByRole('checkbox',{name:'Sara (sara@example.test)'}));
    await user.type(dialog.getByRole('textbox',{name:'Search teammates'}),'An');
    await user.click(dialog.getByRole('button',{name:'Select all results'}));
    expect(dialog.getByRole('status').textContent).toBe('3 selected');
    await user.click(dialog.getByRole('button',{name:'Deselect all results'}));
    expect(dialog.getByRole('status').textContent).toBe('1 selected');
    await user.click(dialog.getByRole('button',{name:'Clear teammate search'}));
    expect((dialog.getByRole('checkbox',{name:'Sara (sara@example.test)'}) as HTMLInputElement).checked).toBe(true);
    await user.click(dialog.getByRole('button',{name:'Remove Sara'}));
    expect(dialog.getByRole('status').textContent).toBe('0 selected');
  });
  it('validates the trimmed name inline and keeps server failures inside the dialog',async()=>{
    const create=vi.spyOn(api,'startGroupChat').mockRejectedValue(new Error('Group creation is unavailable. Please retry.'));
    const {user,dialog}=await openGroup();
    const name=dialog.getByPlaceholderText('e.g. Design discussion');
    await user.type(name,'a');
    await user.click(dialog.getByRole('button',{name:'Select all'}));
    await user.click(dialog.getByRole('button',{name:'Create'}));
    expect(dialog.getByRole('alert').textContent).toContain('at least 2 characters');
    expect(create).not.toHaveBeenCalled();
    await user.clear(name);
    await user.type(name,'  Project team  ');
    await user.click(dialog.getByRole('button',{name:'Create'}));
    expect(await dialog.findByRole('alert')).toHaveProperty('textContent','Group creation is unavailable. Please retry.');
    expect(create).toHaveBeenCalledWith('Project team',['ana@example.test','ankur@example.test','sara@example.test']);
    expect(dialog.getByRole('button',{name:'Create'}).hasAttribute('disabled')).toBe(false);
  });
});
