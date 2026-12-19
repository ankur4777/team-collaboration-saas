import {afterEach,describe,expect,it,vi} from 'vitest';
import {cleanup,render,screen} from '@testing-library/react';
import BackgroundCallsSettings from './BackgroundCallsSettings';
import {isAndroidWorkspaceApp} from './androidAlerts';

vi.mock('./ChatCallProvider',()=>({useChatCalls:()=>({testSound:vi.fn()})}));
vi.mock('./useCallRingtone',()=>({callRingtoneKey:()=> 'tone',callRingtones:[{value:'bell',label:'Bell',description:'Bell sound'}],getCallRingtone:()=> 'bell',readCustomRingtone:vi.fn().mockResolvedValue(undefined),saveCustomRingtone:vi.fn()}));
afterEach(()=>{cleanup();vi.restoreAllMocks();});
describe('Device-specific call settings',()=>{
  it('shows Android notification settings without desktop actions on current APKs',()=>{
    vi.spyOn(navigator,'userAgent','get').mockReturnValue('Android TeamWorkspaceAndroid/1.4');
    render(<BackgroundCallsSettings userId="user"/>);
    expect(screen.getByRole('heading',{name:'Phone call alerts'})).toBeTruthy();
    expect(screen.getByText(/Open phone Settings/)).toBeTruthy();
    expect(screen.queryByRole('button',{name:/desktop call alerts/i})).toBeNull();
    expect(screen.getByRole('button',{name:'Test call ringtone'})).toBeTruthy();
    expect(screen.getByText(/closed-app push notifications are not configured/)).toBeTruthy();
  });
  it('identifies an older Android WebView and suggests an APK update',()=>{
    vi.spyOn(navigator,'userAgent','get').mockReturnValue('Mozilla/5.0 (Linux; Android 12; Phone; wv) AppleWebKit/537.36');
    render(<BackgroundCallsSettings userId="user"/>);
    expect(screen.getByText(/Update to the latest TeamWorkspace APK/)).toBeTruthy();
    expect(screen.queryByRole('button',{name:/desktop call alerts/i})).toBeNull();
  });
  it('retains desktop controls and does not misclassify ordinary Android Chrome',()=>{
    const ua=vi.spyOn(navigator,'userAgent','get').mockReturnValue('Mozilla/5.0 (Linux; Android 14) Chrome/130.0 Mobile Safari/537.36');
    expect(isAndroidWorkspaceApp()).toBe(false);
    ua.mockReturnValue('Mozilla/5.0 (Windows NT 10.0) Chrome/130.0');
    render(<BackgroundCallsSettings userId="user"/>);
    expect(screen.getByRole('heading',{name:'Background call alerts'})).toBeTruthy();
    expect(screen.getByRole('button',{name:'Enable desktop call alerts'})).toBeTruthy();
  });
});

it('offers native notification settings inside Settings on APK 1.8, not older versions',()=>{
  const ua=vi.spyOn(navigator,'userAgent','get').mockReturnValue('Android TeamWorkspaceAndroid/1.7');
  const view=render(<BackgroundCallsSettings userId="user"/>);
  expect(screen.queryByRole('button',{name:'Manage phone notifications'})).toBeNull();
  ua.mockReturnValue('Android TeamWorkspaceAndroid/1.8');
  view.rerender(<BackgroundCallsSettings userId="user"/>);
  expect(screen.getByRole('button',{name:'Manage phone notifications'})).toBeTruthy();
  expect(screen.getByRole('button',{name:'Test phone notification'})).toBeTruthy();
});
