'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const id = '12345678-1234-1234-1234-123456789abc';
const source = fs.readFileSync(path.join(__dirname,'../../frontend/public/call-push-sw.js'),'utf8');
test('push displays verified caller and call actions', async () => {
  const handlers = {}, notices = [];
  const self = {addEventListener:(name,fn)=>handlers[name]=fn, registration:{showNotification:async(...args)=>notices.push(args)}};
  vm.runInNewContext(source,{self,fetch:async()=>({ok:true,json:async()=>({results:[{id,state:'ringing',caller:'Priya'}]})})});
  let done;
  handlers.push({data:{json:()=>({type:'call-ring',call_id:id})},waitUntil:p=>done=p});
  await done;
  assert.equal(notices[0][1].body,'Priya is calling you.');
  assert.equal(JSON.stringify(notices[0][1].actions),JSON.stringify([{action:'accept',title:'Accept'},{action:'decline',title:'Decline'}]));
});
test('notification action opens the workspace with the call when no window exists', async () => {
  const handlers = {}, opened = [];
  const self = {addEventListener:(name,fn)=>handlers[name]=fn,location:{origin:'https://example.com'},
    clients:{matchAll:async()=>[],openWindow:async url=>opened.push(url)}};
  vm.runInNewContext(source,{self});
  let done,closed = false;
  handlers.notificationclick({action:'accept',notification:{data:{callId:id},close:()=>closed=true},waitUntil:p=>done=p});
  await done;
  assert.equal(closed,true);
  assert.equal(opened[0],'/?callAction=accept&callId='+id);
});
