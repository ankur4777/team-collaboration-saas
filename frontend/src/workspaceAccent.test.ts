import {afterEach,describe,expect,it,vi} from 'vitest';
import {accentForeground,applyWorkspaceAccent,beginWorkspaceAccentEdit,clearWorkspaceAccent,isWorkspaceAccent,isWorkspaceAccentEditing,WORKSPACE_ACCENT_SYNC,workspaceAccentEditVersion,workspaceAccentStorageKey} from './workspaceAccent';

afterEach(()=>{clearWorkspaceAccent();localStorage.clear();vi.restoreAllMocks();});

describe('workspace accent',()=>{
  it('validates colors and selects a readable foreground',()=>{
    expect(isWorkspaceAccent('#0F766E')).toBe(true);
    expect(isWorkspaceAccent('red')).toBe(false);
    expect(accentForeground('#000000')).toBe('#ffffff');
    expect(accentForeground('#ffff00')).toBe('#172033');
  });
  it('applies and caches only valid colors for the workspace',()=>{
    applyWorkspaceAccent('#0F766E','org');
    expect(document.documentElement.style.getPropertyValue('--workspace-accent')).toBe('#0f766e');
    expect(localStorage.getItem(workspaceAccentStorageKey('org'))).toBe('#0f766e');
    applyWorkspaceAccent('invalid','other');
    expect(localStorage.getItem(workspaceAccentStorageKey('other'))).toBeNull();
    expect(document.documentElement.style.getPropertyValue('--workspace-accent')).toBe('#0f766e');
  });
  it('signals synchronization after all queued edits finish',()=>{
    const sync=vi.fn();
    window.addEventListener(WORKSPACE_ACCENT_SYNC,sync);
    const version=workspaceAccentEditVersion(),first=beginWorkspaceAccentEdit(),second=beginWorkspaceAccentEdit();
    expect(isWorkspaceAccentEditing()).toBe(true);
    first();first();expect(sync).not.toHaveBeenCalled();
    second();expect(isWorkspaceAccentEditing()).toBe(false);
    expect(workspaceAccentEditVersion()).toBeGreaterThan(version);
    expect(sync).toHaveBeenCalledOnce();
    window.removeEventListener(WORKSPACE_ACCENT_SYNC,sync);
  });
});
