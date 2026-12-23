import {afterEach,describe,expect,it,vi} from 'vitest';
import {act,cleanup,renderHook,waitFor} from '@testing-library/react';
import {presenceLabel,useWorkspacePresence} from './WorkspacePresence';
import {api,type Presence} from './api';

vi.mock('./api',()=>({api:{workspacePresence:vi.fn()}}));
afterEach(()=>{cleanup();vi.restoreAllMocks();});

describe('workspace presence',()=>{
  it('labels connected background tabs as Active',()=>{
    const row:Presence={user_id:'user',online:true,status:'active',last_seen_at:null};
    expect(presenceLabel(row)).toBe('Active');
    expect(presenceLabel({...row,status:'online'})).toBe('Online');
    expect(presenceLabel({...row,online:false,status:'offline'})).toBe('Offline');
  });
  it('reports focus changes and disconnects on page hide',async()=>{
    const focus=vi.spyOn(document,'hasFocus').mockReturnValue(true);
    vi.mocked(api.workspacePresence).mockResolvedValue({workspace_id:'workspace',members:[]});
    renderHook(()=>useWorkspacePresence('workspace'));
    await waitFor(()=>expect(api.workspacePresence).toHaveBeenCalledWith('workspace',true,expect.any(String)));
    const tabId=vi.mocked(api.workspacePresence).mock.calls[0][2];
    focus.mockReturnValue(false);
    await act(async()=>{window.dispatchEvent(new Event('blur'));});
    await waitFor(()=>expect(api.workspacePresence).toHaveBeenCalledWith('workspace',false,tabId));
    await act(async()=>{window.dispatchEvent(new Event('pagehide'));});
    expect(api.workspacePresence).toHaveBeenCalledWith('workspace',false,tabId,true);
  });
});
