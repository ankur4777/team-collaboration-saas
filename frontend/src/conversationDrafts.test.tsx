import {afterEach,beforeEach,describe,expect,it} from 'vitest';
import {cleanup,render,screen} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {DraftProvider,useConversationDraft} from './conversationDrafts';
beforeEach(()=>{localStorage.clear();});
afterEach(()=>{cleanup();localStorage.clear();});
function Composer({id,kind='channel',user='user',org='org'}:{id:string;kind?:'chat'|'channel';user?:string;org?:string}){
  const {draft,setDraft}=useConversationDraft(user,org,kind,id);
  return <input aria-label="Draft" value={draft} onChange={e=>setDraft(e.target.value)}/>;
}
describe('Scoped drafts',()=>{
  it('restores unsent text after the whole workspace unmounts, and clears persisted text when erased',async()=>{
    const user=userEvent.setup();
    const key='teamworkspace:conversation-draft:v1:'+JSON.stringify(['user','org','chat','general']);
    const first=render(<DraftProvider><Composer id="general" kind="chat"/></DraftProvider>);
    const box=()=>screen.getByRole('textbox',{name:'Draft'}) as HTMLInputElement;
    await user.type(box(),'Keep my unsent message');
    expect(localStorage.getItem(key)).toBe('Keep my unsent message');
    first.unmount();
    const reopened=render(<DraftProvider><Composer id="general" kind="chat"/></DraftProvider>);
    expect(box().value).toBe('Keep my unsent message');
    reopened.rerender(<DraftProvider><Composer id="general" kind="chat" user="another"/></DraftProvider>);
    expect(box().value).toBe('');
    reopened.rerender(<DraftProvider><Composer id="general" kind="chat"/></DraftProvider>);
    expect(box().value).toBe('Keep my unsent message');
    await user.clear(box());
    expect(localStorage.getItem(key)).toBeNull();
    reopened.unmount();
    render(<DraftProvider><Composer id="general" kind="chat"/></DraftProvider>);
    expect(box().value).toBe('');
  });
  it('restores a multiline draft from durable storage on a fresh mount',()=>{
    const key='teamworkspace:conversation-draft:v1:'+JSON.stringify(['user','org','chat','general']);
    localStorage.setItem(key,'Line one\nLine two');
    function Multiline(){
      const {draft,setDraft}=useConversationDraft('user','org','chat','general');
      return <textarea aria-label="Message draft" value={draft} onChange={e=>setDraft(e.target.value)}/>;
    }
    render(<DraftProvider><Multiline/></DraftProvider>);
    expect(screen.getByRole('textbox',{name:'Message draft'})).toHaveProperty('value','Line one\nLine two');
  });
  it('isolates channels, chat, accounts and organizations, including remounts',async()=>{
    const user=userEvent.setup();
    const view=render(<DraftProvider><Composer id="general"/></DraftProvider>);
    const box=()=>screen.getByRole('textbox',{name:'Draft'}) as HTMLInputElement;
    await user.type(box(),'General draft');
    view.rerender(<DraftProvider><Composer id="sales"/></DraftProvider>);
    expect(box().value).toBe('');
    await user.type(box(),'Sales draft');
    view.rerender(<DraftProvider><Composer key="chat" id="general" kind="chat"/></DraftProvider>);
    expect(box().value).toBe('');
    await user.type(box(),'Chat draft');
    view.rerender(<DraftProvider><Composer key="channel" id="general"/></DraftProvider>);
    expect(box().value).toBe('General draft');
    view.rerender(<DraftProvider><Composer id="sales"/></DraftProvider>);
    expect(box().value).toBe('Sales draft');
    view.rerender(<DraftProvider><Composer id="general" user="another"/></DraftProvider>);
    expect(box().value).toBe('');
    view.rerender(<DraftProvider><Composer id="general" org="another"/></DraftProvider>);
    expect(box().value).toBe('');
    view.rerender(<DraftProvider><Composer id="general" kind="chat"/></DraftProvider>);
    expect(box().value).toBe('Chat draft');
    await user.clear(box());
    view.rerender(<DraftProvider><Composer id="general"/></DraftProvider>);
    expect(box().value).toBe('General draft');
  });
});
