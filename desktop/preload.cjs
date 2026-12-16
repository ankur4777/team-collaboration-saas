'use strict';
const {contextBridge, ipcRenderer} = require('electron');
contextBridge.exposeInMainWorld('teamWorkspaceDesktop', {
  isDesktop: true,
  incomingCall: (id, caller) => ipcRenderer.send('call:incoming', id, caller),
  clearCall: id => ipcRenderer.send('call:clear', id),
  workspaceReady: ready => ipcRenderer.send('workspace:ready', ready)
});
contextBridge.exposeInMainWorld('teamWorkspaceSetup', {
  save: url => ipcRenderer.invoke('setup:save', url)
});
