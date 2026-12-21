import {afterEach,describe,expect,it,vi} from 'vitest';
import {act,cleanup,render,screen} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import DeleteMessageConfirmation from './DeleteMessageConfirmation';
if(!HTMLDialogElement.prototype.showModal)HTMLDialogElement.prototype.showModal=function(){this.setAttribute('open','');};
if(!HTMLDialogElement.prototype.close)HTMLDialogElement.prototype.close=function(){this.removeAttribute('open');};
afterEach(cleanup);
describe('Delete message confirmation',()=>{
 it('cancels without deleting',async()=>{
  const confirm=vi.fn().mockResolvedValue(undefined),close=vi.fn(),user=userEvent.setup();
  render(<DeleteMessageConfirmation onClose={close} onConfirm={confirm}/>);
  expect(confirm).not.toHaveBeenCalled();
  await user.click(screen.getByRole('button',{name:'Cancel'}));
  expect(close).toHaveBeenCalledOnce();expect(confirm).not.toHaveBeenCalled();
 });
 it('confirms once and blocks dismissal during deletion',async()=>{
  let resolve!:()=>void;
  const confirm=vi.fn(()=>new Promise<void>(done=>{resolve=done;})),close=vi.fn(),user=userEvent.setup();
  render(<DeleteMessageConfirmation onClose={close} onConfirm={confirm}/>);
  await user.click(screen.getByRole('button',{name:'Delete for everyone'}));
  expect((screen.getByRole('button',{name:'Deleting…'}) as HTMLButtonElement).disabled).toBe(true);
  expect((screen.getByRole('button',{name:'Cancel'}) as HTMLButtonElement).disabled).toBe(true);
  expect((screen.getByRole('button',{name:'Close dialog'}) as HTMLButtonElement).disabled).toBe(true);
  expect(confirm).toHaveBeenCalledOnce();expect(close).not.toHaveBeenCalled();
  await act(async()=>resolve());expect(close).toHaveBeenCalledOnce();
 });
 it('shows an error and allows retry without dismissing',async()=>{
  const confirm=vi.fn().mockRejectedValueOnce(new Error('Connection failed')).mockResolvedValueOnce(undefined),close=vi.fn(),user=userEvent.setup();
  render(<DeleteMessageConfirmation onClose={close} onConfirm={confirm}/>);
  await user.click(screen.getByRole('button',{name:'Delete for everyone'}));
  expect((await screen.findByRole('alert')).textContent).toBe('Connection failed');expect(close).not.toHaveBeenCalled();
  await user.click(screen.getByRole('button',{name:'Delete for everyone'}));
  expect(confirm).toHaveBeenCalledTimes(2);expect(close).toHaveBeenCalledOnce();
 });
});
