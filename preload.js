const { contextBridge, ipcRenderer } = require('electron');
const APP_VERSION = require('./package.json').version;

contextBridge.exposeInMainWorld('kadrAPI', {
  isElectron: true,
  appVersion: APP_VERSION,
  quit: () => ipcRenderer.invoke('kadr:quit'),
  loadState: () => ipcRenderer.invoke('kadr:loadState'),
  saveState: (state) => ipcRenderer.invoke('kadr:saveState', state),
  chooseFolder: () => ipcRenderer.invoke('kadr:chooseFolder'),
  folderRead: (folderPath) => ipcRenderer.invoke('kadr:folderRead', folderPath),
  folderWrite: (folderPath, library, fileName) => ipcRenderer.invoke('kadr:folderWrite', { folderPath, library, fileName }),
  folderPresence: (folderPath, device) => ipcRenderer.invoke('kadr:folderPresence', { folderPath, device }),
  exportFile: (payload) => ipcRenderer.invoke('kadr:exportFile', payload),
  exportBinary: (payload) => ipcRenderer.invoke('kadr:exportBinary', payload),
  importFile: () => ipcRenderer.invoke('kadr:importFile'),
  chooseUpdateZip: () => ipcRenderer.invoke('kadr:chooseUpdateZip'),
  updateCheck: (source) => ipcRenderer.invoke('kadr:updateCheck', source),
  updateFromZip: (zipPath) => ipcRenderer.invoke('kadr:updateFromZip', zipPath),
  updatePrepareUrl: (info) => ipcRenderer.invoke('kadr:updatePrepareUrl', info),
  updateInstall: (prepared) => ipcRenderer.invoke('kadr:updateInstall', prepared),
  updateDiscard: (tempDir) => ipcRenderer.invoke('kadr:updateDiscard', tempDir),
  remoteStart: () => ipcRenderer.invoke('kadr:remoteStart'),
  remoteStop: () => ipcRenderer.invoke('kadr:remoteStop'),
  remoteState: (state) => ipcRenderer.send('kadr:remoteState', state),
  onRemoteCommand: (callback) => ipcRenderer.on('remote:cmd', (_event, action) => callback(action)),
  onMenuAction: (callback) => {
    const handler = (_event, action) => callback(action);
    ipcRenderer.on('menu:action', handler);
    return () => ipcRenderer.removeListener('menu:action', handler);
  }
});
