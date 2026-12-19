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
});
