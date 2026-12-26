'use strict';
const {app, BrowserWindow, Tray, Menu, Notification, ipcMain, session, dialog, shell, nativeImage} = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const {pathToFileURL} = require('node:url');
const {workspaceOrigin, sameOrigin} = require('./config.cjs');
const {validId, callToast, parseActivation} = require('./notification-actions.cjs');

const APP_ID = 'in.shabdd.teamworkspace.desktop';
const setupFile = path.join(__dirname, 'setup.html');
const setupUrl = pathToFileURL(setupFile).href;
let win, tray, origin = '', quitting = false, ready = false, startupTimer, pendingAction;
const alerts = new Map();
const workspaceAlerts = new Set();
function clearWorkspaceAlerts() {
  for (const alert of workspaceAlerts) alert.close();
  workspaceAlerts.clear();
}
const permissionGrants = new Set();
const configPath = () => path.join(app.getPath('userData'), 'workspace.json');

function readOrigin() {
  try { return workspaceOrigin(JSON.parse(fs.readFileSync(configPath(), 'utf8')).origin); }
  catch { return ''; }
}
function saveOrigin(value) {
  fs.mkdirSync(path.dirname(configPath()), {recursive:true});
  fs.writeFileSync(configPath(), JSON.stringify({origin:value}), {mode:0o600});
}
function showWindow() {
  if (!win || win.isDestroyed()) return;
  if (win.isMinimized()) win.restore();
  win.show(); win.focus();
}
function handleCallActivation(details) {
  const activation = parseActivation(details?.arguments);
  if (!activation) return;
  if (activation.action !== 'decline') showWindow();
  if (activation.action === 'open') return;
  pendingAction = activation;
  if (ready && win && !win.isDestroyed()) {
    win.webContents.send('call:action', pendingAction); pendingAction = undefined;
  }
}
function clearAlert(id) {
  const notification = alerts.get(id);
  if (notification) { notification.close(); alerts.delete(id); }
  if (!alerts.size && tray) tray.setToolTip('TeamWorkspace Desktop');
}
function clearAll() { for (const id of [...alerts.keys()]) clearAlert(id); clearWorkspaceAlerts(); }
function trustedSender(event) {
  return event.sender === win?.webContents && sameOrigin(event.senderFrame?.url, origin);
}
function updateMenu() {
  if (!tray) return;
  const loginEnabled = app.isPackaged && app.getLoginItemSettings({args:['--hidden']}).openAtLogin;
  tray.setContextMenu(Menu.buildFromTemplate([
    {label:'Open TeamWorkspace', click:showWindow},
    {label:'Start at Windows sign-in', type:'checkbox', checked:!!loginEnabled, enabled:app.isPackaged,
      click:item => app.setLoginItemSettings({openAtLogin:item.checked, args:['--hidden']})},
    {label:'Change workspace address', click:() => {
      clearAll(); ready = false; win.loadFile(setupFile); showWindow();
    }},
    {type:'separator'},
    {label:'Quit TeamWorkspace', click:() => {quitting = true; app.quit();}}
  ]));
}
function loadWorkspace() {
  ready = false;
  if (origin) void win.loadURL(origin + '/');
  else { void win.loadFile(setupFile); showWindow(); }
}
function installPermissions(ses) {
  const allowed = (wc, permission) => sameOrigin(wc?.getURL(), origin) &&
    (['fullscreen','clipboard-sanitized-write'].includes(permission) || permissionGrants.has(origin + ':' + permission));
  ses.setPermissionCheckHandler((wc, permission) => allowed(wc, permission));
  ses.setPermissionRequestHandler((wc, permission, callback) => {
    if (allowed(wc, permission)) { callback(true); return; }
    if (!sameOrigin(wc?.getURL(), origin) || !['media','notifications'].includes(permission)) {
      callback(false); return;
    }
    void dialog.showMessageBox(win, {
      type:'question', title:'TeamWorkspace permission',
      message:permission === 'media' ? 'Allow this workspace to use your camera or microphone?' : 'Allow workspace notifications?',
      buttons:['Allow','Deny'], defaultId:1, cancelId:1
    }).then(result => {
      const granted = result.response === 0;
      if (granted) permissionGrants.add(origin + ':' + permission);
      callback(granted);
    }).catch(() => callback(false));
  });
}
function createWindow() {
  const partition = 'persist:teamworkspace-desktop';
  installPermissions(session.fromPartition(partition));
  win = new BrowserWindow({
    width:1280, height:850, minWidth:800, minHeight:600, show:false,
    icon:path.join(__dirname, 'assets', 'icon.png'),
    webPreferences:{
      partition, preload:path.join(__dirname, 'preload.cjs'),
      contextIsolation:true, nodeIntegration:false, sandbox:true,
      backgroundThrottling:false, autoplayPolicy:'no-user-gesture-required',
      webSecurity:true
    }
  });
  win.on('close', event => {
    if (!quitting) { event.preventDefault(); win.hide(); }
  });
  win.webContents.on('will-navigate', (event, url) => {
    if (!sameOrigin(url, origin)) event.preventDefault();
  });
  win.webContents.on('will-redirect', (event, url) => {
    if (!sameOrigin(url, origin)) event.preventDefault();
  });
  win.webContents.setWindowOpenHandler(({url}) => {
    try {
      const external = new URL(url);
      if (external.protocol === 'https:') void shell.openExternal(external.href);
    } catch {}
    return {action:'deny'};
  });
  win.webContents.on('did-fail-load', (_event, code, description, _url, mainFrame) => {
    if (mainFrame && code !== -3 && !quitting) {
      showWindow();
      void dialog.showMessageBox(win, {type:'error', message:'Could not load the workspace.', detail:description,
        buttons:['OK','Change address']}).then(result => {
          if (result.response === 1) void win.loadFile(setupFile);
        });
    }
  });
  win.webContents.on('render-process-gone', () => {
    ready = false; clearAll();
    if (!quitting) { loadWorkspace(); showWindow(); }
  });
}
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', showWindow);
  app.on('before-quit', () => { quitting = true; clearAll(); clearTimeout(startupTimer); });
  app.on('window-all-closed', () => {});
  app.whenReady().then(() => {
    app.setAppUserModelId(APP_ID);
    app.setName('TeamWorkspace Desktop');
    if (process.platform === 'win32' && typeof Notification.handleActivation === 'function')
      Notification.handleActivation(handleCallActivation);
    origin = readOrigin();
    const image = nativeImage.createFromPath(path.join(__dirname, 'assets', 'icon.png'));
    tray = new Tray(image);
    tray.setToolTip('TeamWorkspace Desktop');
    tray.on('click', showWindow);
    updateMenu();
    createWindow();
    ipcMain.handle('setup:save', (event, value) => {
      if (event.sender !== win.webContents || event.senderFrame?.url !== setupUrl) throw Error('Invalid setup request.');
      const next = workspaceOrigin(value);
      saveOrigin(next); origin = next; permissionGrants.clear(); clearAll();
      loadWorkspace(); updateMenu();
      return true;
    });
    ipcMain.on('workspace:ready', (event, value) => {
      if (!trustedSender(event)) return;
      ready = value === true;
      if (!ready) clearWorkspaceAlerts();
      if (ready && pendingAction) {
        win.webContents.send('call:action', pendingAction); pendingAction = undefined;
      }
      clearTimeout(startupTimer);
      if (!ready && origin && !win.isVisible()) {
        startupTimer = setTimeout(() => { if (!ready && !quitting) showWindow(); }, 20000);
      }
    });
    ipcMain.handle('workspace:alert', (event, body) => {
      if (!trustedSender(event) || typeof body !== 'string' || !body.trim() || body.length > 300) return false;
      // The foreground window already displays its in-app toast.
      if (win.isVisible() && win.isFocused() && !win.isMinimized()) return true;
      if (!Notification.isSupported()) return false;
      try {
        const alert = new Notification({title:'TeamWorkspace',body,icon:path.join(__dirname,'assets','icon.png'),silent:true});
        // Retain live notifications, but bound the number of native objects.
        if (workspaceAlerts.size >= 64) {
          const oldest=workspaceAlerts.values().next().value;
          workspaceAlerts.delete(oldest);oldest.close();
        }
        workspaceAlerts.add(alert);
        alert.on('click', () => { showWindow(); workspaceAlerts.delete(alert); });
        alert.on('close', () => workspaceAlerts.delete(alert));
        alert.on('failed', () => workspaceAlerts.delete(alert));
        alert.show();
        return true;
      } catch { return false; }
    });
    ipcMain.on('call:incoming', (event, id, caller) => {
      if (!trustedSender(event) || !validId(id)) return;
      if (alerts.has(id) || (win.isVisible() && win.isFocused())) return;
      const name = typeof caller === 'string' ? caller.slice(0, 100) : 'A colleague';
      if (Notification.isSupported()) {
        const toastXml = process.platform === 'win32' ? callToast(id, name) : undefined;
        const alert = new Notification({title:'Incoming video call', body:name + ' is calling you.', silent:true, ...(toastXml ? {toastXml} : {})});
        alerts.set(id, alert);
        alert.on('click', showWindow);
        alert.on('close', () => { if (alerts.get(id) === alert) alerts.delete(id); });
        alert.show();
      }
      tray.setToolTip('TeamWorkspace Desktop — incoming call');
      updateMenu();
    });
    ipcMain.on('call:clear', (event, id) => {
      if (trustedSender(event) && typeof id === 'string') clearAlert(id);
    });
    loadWorkspace();
    if (!process.argv.includes('--hidden')) showWindow();
    else if (origin) {
      startupTimer = setTimeout(() => {
        if (!ready) { showWindow(); }
      }, 20000);
    }
  });
}
