import {cleanup,render,screen,waitFor} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {api,type TaskDiscussionEntry} from './api';
import {TaskDiscussion,TaskUpdates} from './TaskDiscussion';
vi.mock('./api',()=>({api:{taskDiscussion:vi.fn(),taskUpdates:vi.fn(),addTaskComment:vi.fn()}}));
const person={id:'person',full_name:'Employee A',email:'employee@example.test',email_verified:true};
const entry:TaskDiscussionEntry={id:'comment-one',task_id:'task-one',task_title:'Prepare report',assignee:person,author:person,kind:'comment',body:'Ready for review',parent_id:null,parent_body:null,created_at:'2026-12-30T08:00:00Z'};
beforeEach(()=>{vi.mocked(api.taskDiscussion).mockResolvedValue({results:[entry],has_more:false});vi.mocked(api.taskUpdates).mockResolvedValue({results:[entry],has_more:false});vi.mocked(api.addTaskComment).mockResolvedValue({...entry,id:'reply-one',body:'Please review',parent_id:entry.id,parent_body:entry.body});});
afterEach(()=>{cleanup();vi.clearAllMocks();});
it('posts a reply to the selected task comment',async()=>{
 const user=userEvent.setup();render(<TaskDiscussion taskId="task-one"/>);
 await user.click(await screen.findByRole('button',{name:'Reply'}));
 await user.type(screen.getByRole('textbox',{name:'Write a comment'}),'Please review');
 await user.click(screen.getByRole('button',{name:'Post reply'}));
 await waitFor(()=>expect(api.addTaskComment).toHaveBeenCalledWith('task-one','Please review','comment-one'));
 await waitFor(()=>expect((screen.getByRole('textbox',{name:'Write a comment'}) as HTMLTextAreaElement).value).toBe(''));
});
it('filters the update feed by employee and opens the related task',async()=>{
 const user=userEvent.setup(),open=vi.fn();render(<TaskUpdates assignee="person" onOpen={open}/>);
 await user.click(await screen.findByRole('button',{name:'Prepare report · Employee A'}));
 expect(api.taskUpdates).toHaveBeenCalledWith('person',1);
 expect(open).toHaveBeenCalledWith('task-one');
});
