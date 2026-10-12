const { contextBridge, ipcRenderer } = require('electron');
// Only specific operations are exposed; the UI has no raw IPC, filesystem, or shell access.
contextBridge.exposeInMainWorld('clearpath', Object.freeze({
  getSession: () => ipcRenderer.invoke('clearpath:session'),
  getPlan: request => ipcRenderer.invoke('clearpath:plan', request),
  getDemo: request => ipcRenderer.invoke('clearpath:demo', request),
  investigate: request => ipcRenderer.invoke('clearpath:investigate', request),
  cancel: () => ipcRenderer.invoke('clearpath:cancel'),
  note: action => ipcRenderer.invoke('clearpath:note', action),
  onProgress: callback => {
    if (typeof callback !== 'function') throw new TypeError('Progress listener must be a function.');
    const listener = (_event, progress) => callback(progress);
    ipcRenderer.on('clearpath:progress', listener);
    return () => ipcRenderer.removeListener('clearpath:progress', listener);
  },
  loadScans: () => ipcRenderer.invoke('clearpath:load-scans'),
  saveInvestigation: id => ipcRenderer.invoke('clearpath:save-investigation', id),
  openInvestigation: id => ipcRenderer.invoke('clearpath:open-investigation', id),
  clearHistory: () => ipcRenderer.invoke('clearpath:clear-history'),
  exportReport: payload => ipcRenderer.invoke('clearpath:export', payload),
  openReference: url => ipcRenderer.invoke('clearpath:reference', url)
}));
