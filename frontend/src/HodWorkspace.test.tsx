import {afterEach,describe,expect,it,vi} from 'vitest';
import {cleanup,fireEvent,render,screen,waitFor,within} from '@testing-library/react';
import {hodApi,type HodInfo,type Session} from './api';
import HodDepartmentPanel from './HodWorkspace';

const info:HodInfo={department_id:'sales',department_name:'Sales',modules:['employees','tasks','reports']};
const session={user:{id:'head',full_name:'Head Employee'},organizations:[],active_organization_id:'company'} as unknown as Session;
afterEach(cleanup);

describe('Department management inside the employee portal',()=>{
  it('renders only delegated content with no replacement header or sidebar',async()=>{
    const load=vi.spyOn(hodApi,'employees').mockResolvedValue({results:[]});
    const navigate=vi.fn();
    const {container}=render(<HodDepartmentPanel session={session} info={info} tab="employees" onNavigate={navigate} onOpenChat={vi.fn()} onOpenMeeting={vi.fn()}/>);
    const panel=screen.getByRole('region',{name:'Department management'});
    expect(container.querySelector('.hod-shell')).toBeNull();
    expect(container.querySelector('header,aside,main')).toBeNull();
    expect(within(panel).getByRole('heading',{name:'Sales'})).toBeTruthy();
    expect(within(panel).queryByRole('button',{name:'Department meetings'})).toBeNull();
    expect(within(panel).queryByRole('button',{name:'Sign out'})).toBeNull();
    fireEvent.click(within(panel).getByRole('button',{name:'Department tasks'}));
    expect(navigate).toHaveBeenCalledWith('tasks');
    await waitFor(()=>expect(load).toHaveBeenCalledTimes(1));
  });
  it('keeps employee editing and self-protection in the aligned list',async()=>{
    const rows=[{id:'self',user_id:'head',name:'Head Employee',email:'head@example.test',job_title:'Lead',position_rank:100,suspended_until:null,suspension_reason:''},{id:'peer',user_id:'employee',name:'Other Employee',email:'employee@example.test',job_title:'Developer',position_rank:100,suspended_until:null,suspension_reason:''}];
    vi.spyOn(hodApi,'employees').mockResolvedValue({results:rows});
    const update=vi.spyOn(hodApi,'updateEmployee').mockResolvedValue({...rows[1],job_title:'Senior Developer'});
    const {container}=render(<HodDepartmentPanel session={session} info={info} tab="employees" onNavigate={vi.fn()} onOpenChat={vi.fn()} onOpenMeeting={vi.fn()}/>);
    await screen.findByText('2 employees');
    expect(container.querySelector('.hod-employee-columns')).toBeTruthy();
    const self=screen.getByLabelText('Designation for Head Employee') as HTMLInputElement;
    expect(self.disabled).toBe(true);
    const selfRow=self.closest('.hod-employee-row') as HTMLElement;
    expect(within(selfRow).queryByRole('button',{name:'Remove'})).toBeNull();
    const peer=screen.getByLabelText('Designation for Other Employee');
    const peerRow=peer.closest('.hod-employee-row') as HTMLElement;
    expect(within(peerRow).getByRole('button',{name:'Suspend'})).toBeTruthy();
    expect(within(peerRow).getByRole('button',{name:'Remove'})).toBeTruthy();
    fireEvent.change(peer,{target:{value:'Senior Developer'}});
    fireEvent.click(within(peerRow).getByRole('button',{name:'Save'}));
    await waitFor(()=>expect(update).toHaveBeenCalledWith('peer','Senior Developer',100));
  });
});
