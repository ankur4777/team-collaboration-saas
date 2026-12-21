import {beforeEach,describe,expect,it} from 'vitest';
import {lastPageKey,readLastPage,saveLastPage,workspaceStartPage} from './lastPage';
beforeEach(()=>sessionStorage.clear());
const allowed=(page:string)=>['overview','meetings','calendar','chats','tasks','files','hod-employees'].includes(page);
describe('Last opened page',()=>{
  it('restores the most recent module and embedded tasks page',()=>{
    const key=lastPageKey('user','company');
    for(const page of ['meetings','calendar','chats','tasks','files','hod-employees']){
      saveLastPage(key,page);
      expect(workspaceStartPage(key,allowed,false)).toBe(page);
    }
  });
  it('isolates users, companies, and super admin navigation',()=>{
    const key=lastPageKey('user','company');
    saveLastPage(key,'files');
    expect(readLastPage(lastPageKey('another','company'),allowed)).toBe('overview');
    expect(readLastPage(lastPageKey('user','other-company'),allowed)).toBe('overview');
    const platform=lastPageKey('user',null,true);
    saveLastPage(platform,'backups');
    expect(readLastPage(platform,page=>page==='backups')).toBe('backups');
    expect(readLastPage(key,allowed)).toBe('files');
  });
  it('rejects revoked or unknown pages and prioritizes explicit meeting links',()=>{
    const key=lastPageKey('user','company');
    saveLastPage(key,'tasks');
    expect(workspaceStartPage(key,page=>page==='overview',false)).toBe('overview');
    expect(workspaceStartPage(key,allowed,true)).toBe('meetings');
    expect(workspaceStartPage(key,page=>page==='calendar',true)).toBe('calendar');
    saveLastPage(key,'unknown');
    expect(workspaceStartPage(key,allowed,false)).toBe('overview');
  });
});
