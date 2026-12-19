import {describe,it,expect} from 'vitest';
import {availableHodTabs,firstHodView,hodTabForView,contextualHodView} from './hodNavigation';
import type {HodInfo} from './api';
const head:HodInfo={department_id:'sales',department_name:'Sales',modules:['employees','tasks','chats','reports']};
describe('HOD extras in the normal employee workspace',()=>{
  it('does not expose management navigation for ordinary employees',()=>{
    expect(firstHodView(null)).toBeNull();
    expect(availableHodTabs(undefined)).toEqual([]);
    expect(hodTabForView(null,'hod-employees')).toBeNull();
  });
  it('only adds authorized department management tools',()=>{
    expect(firstHodView(head)).toBe('hod-employees');
    expect(availableHodTabs(head).map(t=>t.id)).toEqual(['employees','access','tasks','chats','reports']);
    expect(hodTabForView(head,'hod-reports')).toBe('reports');
    expect(hodTabForView(head,'overview')).toBeNull();
    expect(hodTabForView(head,'chats')).toBeNull();
    expect(contextualHodView(head,'chats')).toBe('hod-chats');
    expect(contextualHodView(head,'files')).toBeNull();
  });
  it('removes revoked management tabs without routing away from ordinary pages',()=>{
    const revoked={...head,modules:[]};
    expect(firstHodView(revoked)).toBeNull();
    expect(hodTabForView(revoked,'hod-access')).toBeNull();
    expect(hodTabForView({...head,modules:['tasks']},'hod-access')).toBeNull();
    expect(firstHodView({...head,modules:['tasks']})).toBe('hod-tasks');
  });
});
