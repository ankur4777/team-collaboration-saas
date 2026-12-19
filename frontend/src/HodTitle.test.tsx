import {afterEach,describe,expect,it} from 'vitest';
import {cleanup,render,screen} from '@testing-library/react';
import HodTitle from './HodTitle';
afterEach(cleanup);
describe('HOD identity label',()=>{
  it('shows the assigned department beside the employee name',()=>{
    const {rerender}=render(<><strong>Ankur</strong><HodTitle person={{hod_department:'Accounts'}}/><small>Software Engineer</small></>);
    expect(screen.getByText('HOD (Accounts)')).toBeTruthy();
    expect(screen.getByText('Software Engineer')).toBeTruthy();
    rerender(<HodTitle person={{hod_department:'Development'}}/>);
    expect(screen.getByText('HOD (Development)')).toBeTruthy();
    rerender(<HodTitle person={{hod_department:''}}/>);
    expect(screen.queryByText(/HOD/)).toBeNull();
  });
});
