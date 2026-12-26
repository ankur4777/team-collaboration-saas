'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {EventEmitter} = require('node:events');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const {pathToFileURL} = require('node:url');

test('tray keeps the workspace alive and only trusted calls show alerts', async () => {
  const events = new EventEmitter(), ipc = new EventEmitter(), handlers = new Map();
  let window, tray, shown = 0, saved = '', activation, sent = [];
  ipc.handle = (name, handler) => handlers.set(name, handler);
  const app = Object.assign(events, {
    isPackaged:true, requestSingleInstanceLock:()=>true, whenReady:()=>Promise.resolve(),
    setAppUserModelId(){}, setName(){}, getPath:()=>'/tmp/teamworkspace-test',
    getLoginItemSettings:()=>({openAtLogin:false}), quit(){}
  });
  class Window extends EventEmitter {
    constructor(){super();window=this;this.visible=false;this.webContents=Object.assign(new EventEmitter(),{
      getURL:()=>this.url || '', setWindowOpenHandler(){}, send:(...args)=>sent.push(args)
    });}
    loadFile(file){this.url=pathToFileURL(file).href;return Promise.resolve();}
    loadURL(url){this.url=url;return Promise.resolve();}
    show(){this.visible=true;} hide(){this.visible=false;} focus(){}
    isVisible(){return this.visible;} isFocused(){return false;} isMinimized(){return false;}
    isDestroyed(){return false;}
  }
  class Tray extends EventEmitter {
    constructor(){super();tray=this;} setToolTip(){} setContextMenu(){}
  }
  class Notice extends EventEmitter {
    static isSupported(){return true;} static handleActivation(callback){activation=callback;} show(){shown++;} close(){this.emit('close');}
  }
  const electron={app,BrowserWindow:Window,Tray,Notification:Notice,ipcMain:ipc,
    Menu:{buildFromTemplate:x=>x},nativeImage:{createFromPath:()=>({})},
    session:{fromPartition:()=>({setPermissionCheckHandler(){},setPermissionRequestHandler(){}})},
    dialog:{showMessageBox:async()=>({response:0})},shell:{openExternal:async()=>{}}};
  const mockFs={readFileSync(){if(!saved)throw Error('missing');return saved;},
    mkdirSync(){},writeFileSync(_path,value){saved=value;}};
  const dir=path.resolve(__dirname,'..');
  const fakeRequire=name=>name==='electron'?electron:name==='node:fs'?mockFs:
    name==='./config.cjs'?require('../config.cjs'):name==='./notification-actions.cjs'?require('../notification-actions.cjs'):require(name);
  vm.runInNewContext(fs.readFileSync(path.join(dir,'main.cjs'),'utf8'),{
    require:fakeRequire,__dirname:dir,process:{argv:[],platform:'win32'},setTimeout,clearTimeout,URL,console
  });
  await new Promise(resolve=>setImmediate(resolve));
  assert.ok(tray);
  await handlers.get('setup:save')({sender:window.webContents,
    senderFrame:{url:pathToFileURL(path.join(dir,'setup.html')).href}},'https://chat.example.com');
  assert.equal(window.url,'https://chat.example.com/');
  let prevented=false;
  window.emit('close',{preventDefault(){prevented=true;}});
  assert.equal(prevented,true);
  assert.equal(window.visible,false);
  const id='12345678-1234-1234-1234-123456789abc';
  ipc.emit('call:incoming',{sender:window.webContents,senderFrame:{url:'https://evil.example/'}},id,'Caller');
  assert.equal(shown,0);
  ipc.emit('call:incoming',{sender:window.webContents,senderFrame:{url:'https://chat.example.com/'}},id,'Caller');
  assert.equal(shown,1);
  const trusted={sender:window.webContents,senderFrame:{url:'https://chat.example.com/'}};
  const untrusted={sender:window.webContents,senderFrame:{url:'https://evil.example/'}};
  const notify=handlers.get('workspace:alert');
  assert.equal(notify(untrusted,'New alert'),false);
  assert.equal(notify(trusted,'x'.repeat(301)),false);
  assert.equal(notify(trusted,'New message'),true);
  assert.equal(notify(trusted,'New meeting'),true);
  assert.equal(shown,3);
  ipc.emit('workspace:ready',{sender:window.webContents,senderFrame:{url:'https://chat.example.com/'}},true);
  activation({arguments:'call:'+id+':decline'});
  assert.deepEqual(sent.at(-1),['call:action',{callId:id,action:'decline'}]);
  activation({arguments:'call:'+id+':accept'});
  assert.equal(window.visible,true);
  assert.deepEqual(sent.at(-1),['call:action',{callId:id,action:'accept'}]);
  ipc.emit('call:clear',{sender:window.webContents,senderFrame:{url:'https://chat.example.com/'}},id);
});
