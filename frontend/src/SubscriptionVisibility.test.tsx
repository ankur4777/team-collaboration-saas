import {afterEach,describe,expect,it,vi} from 'vitest';
import {act,cleanup,render,screen} from '@testing-library/react';
import SettingsPanel from './SettingsPanel';
import type {Person,SubscriptionAccess} from './api';
vi.mock('./api',async importOriginal=>{
  const actual=await importOriginal<typeof import('./api')>();
  return {...actual,api:{...actual.api,activeSessions:vi.fn().mockResolvedValue([])}};
});
const user:Person={id:'user',full_name:'Test user',email:'user@example.test',email_verified:true};
const subscription={status:'active',plan:'Private company plan',starts_on:'2026-12-01',ends_on:'2027-01-01',seat_limit:20,seats_used:5,modules:['chats']} as SubscriptionAccess;
afterEach(cleanup);
describe('subscription settings visibility',()=>{
  it.each(['Employee','HOD'])('hides company subscription details for %s even when data is provided',async()=>{
    render(<SettingsPanel workspaceId={null} workspaceName="Example" user={user} subscription={subscription} canManageTheme={false} onPreferencesSaved={()=>{}} onOpenDeletedGroupHistory={()=>{}}/>);
    await act(async()=>{});
    expect(screen.queryByLabelText('Company subscription')).toBeNull();
    expect(screen.queryByText(/Private company plan/)).toBeNull();
    expect(screen.getByText('Account security')).toBeTruthy();
    const security=screen.getByRole('heading',{name:'Account security'}).closest('section');
    const devices=screen.getByRole('heading',{name:'Active sessions & devices'}).closest('section');
    expect(security?.parentElement).toBe(devices?.parentElement);
    expect(screen.getByLabelText('Current password')).toBeTruthy();
    expect(screen.getByLabelText('New password',{exact:true})).toBeTruthy();
    expect(screen.getByLabelText('Confirm new password')).toBeTruthy();
    expect(screen.getAllByRole('checkbox')).toHaveLength(7);
  });
  it('retains subscription details for Workspace Admin',async()=>{
    render(<SettingsPanel workspaceId={null} workspaceName="Example" user={user} subscription={subscription} canManageTheme onPreferencesSaved={()=>{}} onOpenDeletedGroupHistory={()=>{}}/>);
    await act(async()=>{});
    expect(screen.getByLabelText('Company subscription')).toBeTruthy();
    expect(screen.getByText(/Private company plan/)).toBeTruthy();
  });
});
