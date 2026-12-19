import {describe,expect,it} from 'vitest';
import {countNewAndroidMessages} from './androidAlerts';
describe('Android message notification deltas',()=>{
 it('counts only increasing unread conversation totals',()=>{
   expect(countNewAndroidMessages(new Set(['chat:a:3','channel:b:1']),new Set(['chat:a:2','channel:b:3','chat:c:1','mention:abc']))).toBe(3);
 });
 it('does not alert for read or removed items',()=>{
   expect(countNewAndroidMessages(new Set(['chat:a:3','chat:b:2']),new Set(['chat:a:1']))).toBe(0);
 });
});
