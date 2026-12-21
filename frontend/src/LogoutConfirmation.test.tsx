import {afterEach,describe,expect,it,vi} from 'vitest';
import {act,cleanup,render,screen,waitFor} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {useLogoutConfirmation} from './LogoutConfirmation';
import {api} from './api';
vi.mock('./api',()=>({api:{logout:vi.fn()}}));
if(!HTMLDialogElement.prototype.showModal)HTMLDialogElement.prototype.showModal=function(){this.setAttribute('open','');};
if(!HTMLDialogElement.prototype.close)HTMLDialogElement.prototype.close=function(){this.removeAttribute('open');};
afterEach(()=>{cleanup();vi.resetAllMocks();});
function Portal({signedOut}:{signedOut:()=>void}){
 const {requestLogout,logoutDialog}=useLogoutConfirmation(signedOut);
 return <><button onClick={requestLogout}>Sign out from portal</button>{logoutDialog}</>;
}
describe('Logout confirmation',()=>{
 it('requires confirmation and preserves the session on cancel',async()=>{
  const user=userEvent.setup(),signedOut=vi.fn();render(<Portal signedOut={signedOut}/>);
  await user.click(screen.getByRole('button',{name:'Sign out from portal'}));
  expect(screen.getByText('Are you sure you want to log out?')).toBeTruthy();
  expect(api.logout).not.toHaveBeenCalled();
  await user.click(screen.getByRole('button',{name:'Cancel'}));
  expect(screen.queryByText('Are you sure you want to log out?')).toBeNull();
  expect(api.logout).not.toHaveBeenCalled();expect(signedOut).not.toHaveBeenCalled();
 });
 it('logs out only once while confirmation is pending',async()=>{
  const user=userEvent.setup(),signedOut=vi.fn();let resolve!:()=>void;
  vi.mocked(api.logout).mockImplementation(()=>new Promise<void>(done=>{resolve=done;}));
  render(<Portal signedOut={signedOut}/>);await user.click(screen.getByRole('button',{name:'Sign out from portal'}));
  await user.click(screen.getByRole('button',{name:'Log out',exact:true}));
  const loading=screen.getByRole('button',{name:'Logging out…'});
  expect((loading as HTMLButtonElement).disabled).toBe(true);
  expect((screen.getByRole('button',{name:'Cancel'}) as HTMLButtonElement).disabled).toBe(true);
  await user.click(loading);expect(api.logout).toHaveBeenCalledOnce();
  await act(async()=>{resolve();});expect(signedOut).toHaveBeenCalledOnce();
 });
 it('keeps the confirmation open on an API failure and permits retry',async()=>{
  const user=userEvent.setup(),signedOut=vi.fn();
  vi.mocked(api.logout).mockRejectedValueOnce(new Error('Connection failed')).mockResolvedValueOnce(undefined);
  render(<Portal signedOut={signedOut}/>);await user.click(screen.getByRole('button',{name:'Sign out from portal'}));
  await user.click(screen.getByRole('button',{name:'Log out',exact:true}));
  expect((await screen.findByRole('alert')).textContent).toBe('Connection failed');
  expect(signedOut).not.toHaveBeenCalled();
  await user.click(screen.getByRole('button',{name:'Log out',exact:true}));
  await waitFor(()=>expect(signedOut).toHaveBeenCalledOnce());
 });
});
