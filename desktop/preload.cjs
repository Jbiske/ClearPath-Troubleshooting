const { contextBridge, ipcRenderer } = require('electron');
// Only specific operations are exposed; the UI has no raw IPC, filesystem, or shell access.
contextBridge.exposeInMainWorld('clearpath', Object.freeze({
  getSession: () => ipcRenderer.invoke('clearpath:session'),
  setTheme: theme => ipcRenderer.invoke('clearpath:theme', theme),
  getPlan: request => ipcRenderer.invoke('clearpath:plan', request),
  getDemo: request => ipcRenderer.invoke('clearpath:demo', request),
  investigate: request => ipcRenderer.invoke('clearpath:investigate', request),
  cancel: () => ipcRenderer.invoke('clearpath:cancel'),
  scanPerformance: request => ipcRenderer.invoke('clearpath:performance-scan',request),
  cancelPerformance: () => ipcRenderer.invoke('clearpath:performance-cancel'),
  performanceAction: request => ipcRenderer.invoke('clearpath:performance-action',request),
  getPerformanceHistory: () => ipcRenderer.invoke('clearpath:performance-history'),
  savePerformance: id => ipcRenderer.invoke('clearpath:performance-save',id),
  openPerformance: id => ipcRenderer.invoke('clearpath:performance-open',id),
  onPerformanceProgress: callback => {
    if(typeof callback!=='function') throw new TypeError('Progress listener must be a function.');
    const listener=(_event,stage)=>callback(stage);
    ipcRenderer.on('clearpath:performance-progress',listener);
    return ()=>ipcRenderer.removeListener('clearpath:performance-progress',listener);
  },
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
