import {afterEach,describe,expect,it,vi} from 'vitest';
import {cleanup,render,screen,fireEvent} from '@testing-library/react';
import WorkspaceAnnouncements from './WorkspaceAnnouncements';
import {api} from './api';
vi.mock('./api',()=>({api:{workspaceAnnouncements:vi.fn(),workspaceAnnouncementHistory:vi.fn()}}));
afterEach(()=>{cleanup();vi.clearAllMocks();});
describe('Announcement shortcut',()=>{
  it('opens the existing announcement panel on each shortcut request and retains history',async()=>{
    vi.mocked(api.workspaceAnnouncements).mockResolvedValue({items:[],total:0});
    vi.mocked(api.workspaceAnnouncementHistory).mockResolvedValue({items:[],total:0,page:1,page_size:20});
    const view=render(<WorkspaceAnnouncements companyId="org"/>);
    const summary=await screen.findByText('Announcements');
    const panel=summary.closest('details')!;
    expect(panel.open).toBe(false);
    view.rerender(<WorkspaceAnnouncements companyId="org" openRequest={1}/>);
    expect(panel.open).toBe(true);
    fireEvent.click(screen.getByRole('button',{name:'History'}));
    expect(await screen.findByText('No published announcement history.')).toBeTruthy();
    panel.open=false;
    view.rerender(<WorkspaceAnnouncements companyId="org" openRequest={2}/>);
    expect(panel.open).toBe(true);
    expect(api.workspaceAnnouncementHistory).toHaveBeenCalledWith('org',1);
  });
  it('opens even when the initial announcement request has not finished',()=>{
    vi.mocked(api.workspaceAnnouncements).mockImplementation(()=>new Promise(()=>{}));
    render(<WorkspaceAnnouncements companyId="org" openRequest={1}/>);
    expect(screen.getByText('Announcements').closest('details')?.open).toBe(true);
    expect(screen.getByText('Loading announcements…')).toBeTruthy();
  });
});
