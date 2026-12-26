'use strict';
const {contextBridge, ipcRenderer} = require('electron');
contextBridge.exposeInMainWorld('teamWorkspaceDesktop', {
  isDesktop: true,
  showWorkspaceAlert: body => ipcRenderer.invoke('workspace:alert', body),
  incomingCall: (id, caller) => ipcRenderer.send('call:incoming', id, caller),
  clearCall: id => ipcRenderer.send('call:clear', id),
  onCallAction: listener => {
    const handler = (_event, payload) => listener(payload);
    ipcRenderer.on('call:action', handler);
    return () => ipcRenderer.removeListener('call:action', handler);
  },
  workspaceReady: ready => ipcRenderer.send('workspace:ready', ready)
});
contextBridge.exposeInMainWorld('teamWorkspaceSetup', {
  save: url => ipcRenderer.invoke('setup:save', url)
});
