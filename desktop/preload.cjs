const { contextBridge, ipcRenderer } = require('electron');
// Only specific operations are exposed; the UI has no raw IPC, filesystem, or shell access.
contextBridge.exposeInMainWorld('clearpath', Object.freeze({
  getSession: () => ipcRenderer.invoke('clearpath:session'),
  getDemo: hours => ipcRenderer.invoke('clearpath:demo', hours),
  scan: hours => ipcRenderer.invoke('clearpath:scan', hours),
  loadScans: () => ipcRenderer.invoke('clearpath:load-scans'),
  saveScans: scans => ipcRenderer.invoke('clearpath:save-scans', scans),
  exportReport: payload => ipcRenderer.invoke('clearpath:export', payload),
  openReference: url => ipcRenderer.invoke('clearpath:reference', url)
}));
