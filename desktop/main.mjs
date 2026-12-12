import { app, BrowserWindow, ipcMain, dialog, Menu, shell, nativeTheme } from 'electron';
import { readFile, writeFile, mkdir, rename } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { demo } from '../lib/demo.mjs';
import { collectInvestigation } from '../lib/collect-investigation.mjs';
import { selectModules, validateRequest } from '../lib/modules.mjs';
import { recordAction } from '../lib/investigation.mjs';
import { migrateLegacyReport } from '../lib/analyze.mjs';
import { allowedReference, validateSavedScans, validateExport } from '../lib/desktop-policy.mjs';
import { windowFrame, updateWindowAppearance } from './window-style.mjs';
import { createPerformanceService } from '../lib/performance-service.mjs';
import { spawn } from 'node:child_process';
const root = fileURLToPath(new URL('../',import.meta.url));
const entry = path.join(root,'public','index.html');
const entryUrl = pathToFileURL(entry).href;
let win, scanController, performanceService;
let storageQueue = Promise.resolve();
const sessions = new Map();
let savedSessions = [];
let historyLoaded = false;
// Retain the original data directory and app identity so existing investigations stay available.
app.setName('Clearpath');
app.setAppUserModelId('local.clearpath.diagnostics');
if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.show(); win.focus(); } });
  app.whenReady().then(start).catch(error => { dialog.showErrorBox('EventTrail could not start',error.message); app.quit(); });
}
function handle(channel, callback) {
  ipcMain.handle(`clearpath:${channel}`, async (event,...args) => {
    if (!win || event.sender !== win.webContents || event.senderFrame !== win.webContents.mainFrame || event.senderFrame.url !== entryUrl) throw new Error('This operation is only available inside EventTrail.');
    try { return await callback(...args); } catch(error) { throw new Error(error.message || 'The operation could not be completed.'); }
  });
}
async function start() {
<<<<<<< HEAD
  nativeTheme.themeSource = 'system';
=======
  nativeTheme.themeSource = 'light';
>>>>>>> daa68f8c5c39f94a6385a364cd8b40dc24841fee
  const scanFile = path.join(app.getPath('userData'),'investigations.json');
  const performanceFile=path.join(app.getPath('userData'),'performance.json');
  let performanceStorageQueue=Promise.resolve();
  performanceService=createPerformanceService({
    executable:app.isPackaged?path.join(process.resourcesPath,'native','EventTrail.Collector.exe'):path.join(root,'collector','bin','EventTrail.Collector.exe'),
    tempRoot:path.join(process.env.LOCALAPPDATA || path.join(app.getPath('home'),'AppData','Local'),'Temp'),
    onProgress:stage=>{if(win && !win.webContents.isDestroyed())win.webContents.send('clearpath:performance-progress',stage);},
    loadHistory:async()=>{await performanceStorageQueue;try{return JSON.parse(await readFile(performanceFile,'utf8'));}catch(error){if(error.code==='ENOENT')return [];throw new Error('Saved performance checks could not be read. Existing data is preserved.');}},
    saveHistory:async next=>{const task=performanceStorageQueue.then(async()=>{await mkdir(path.dirname(performanceFile),{recursive:true});await writeFile(`${performanceFile}.tmp`,JSON.stringify(next),'utf8');await rename(`${performanceFile}.tmp`,performanceFile);});performanceStorageQueue=task.catch(()=>{});await task;},
    confirmCleanup:async({count,bytes})=>{const response=await dialog.showMessageBox(win,{type:'warning',title:'Delete reviewed temporary files?',message:`Permanently delete ${count} reviewed file(s)?`,detail:`Up to ${(bytes/1048576).toFixed(1)} MB of current-user temporary files. Only approved files older than seven days are considered. Each file is revalidated; changed, locked and protected files are skipped. This cannot be undone.`,buttons:['Cancel','Delete reviewed files'],defaultId:0,cancelId:0,noLink:true});return response.response===1;},
    openAction:async operation=>{
      if(process.platform!=='win32')throw new Error('This action requires Windows.');
      if(operation==='startup.open')return shell.openExternal('ms-settings:startupapps');
      if(operation==='updates.open')return shell.openExternal('ms-settings:windowsupdate');
      if(operation==='task-manager.open')return new Promise((resolve,reject)=>{const child=spawn(path.join(process.env.SystemRoot || 'C:\\Windows','System32','Taskmgr.exe'),[],{stdio:'ignore',windowsHide:false,shell:false});child.once('error',()=>reject(new Error('Task Manager could not be opened with the current permissions.')));child.once('spawn',()=>{child.unref();resolve();});});
      throw new Error('Unsupported Windows tool.');
    }
  });
  handle('performance-scan',request=>{if(scanController)throw new Error('Wait for the investigation collection to finish.');return performanceService.scan(request);});
  handle('performance-action',request=>{if(scanController)throw new Error('Wait for the investigation collection to finish.');return performanceService.action(request);});
  handle('performance-cancel',()=>performanceService.cancel());
  handle('performance-history',()=>performanceService.history());
  handle('performance-save',id=>performanceService.save(id));
  handle('performance-open',id=>performanceService.open(id));
  async function loadHistory() {
    await storageQueue;
    if (historyLoaded) return savedSessions;
    try { savedSessions=JSON.parse(await readFile(scanFile,'utf8')); }
    catch(error) {
      if (error.code!=='ENOENT') throw new Error('Saved investigations could not be read. Existing data has been preserved.');
      try { const legacy=JSON.parse(await readFile(path.join(app.getPath('userData'),'saved-scans.json'),'utf8'));validateSavedScans(legacy);savedSessions=legacy.map(migrateLegacyReport); }
      catch(legacyError) { if(legacyError.code!=='ENOENT') throw new Error('Legacy scans could not be read. Existing data has been preserved.');savedSessions=[]; }
    }
    validateSavedScans(savedSessions);
    historyLoaded=true;
    return savedSessions;
  }
  function storeHistory(next) {
    const json=validateSavedScans(next);
    const task=storageQueue.then(async()=>{await mkdir(path.dirname(scanFile),{recursive:true});await writeFile(`${scanFile}.tmp`,json,'utf8');await rename(`${scanFile}.tmp`,scanFile);savedSessions=next;return next;});
    storageQueue=task.catch(()=>{});
    return task;
  }
  const remember=session=>{sessions.set(session.id,session);if(sessions.size>20)sessions.delete(sessions.keys().next().value);return session;};
  handle('session', () => ({liveAvailable:process.platform === 'win32',version:app.getVersion()}));
  handle('theme', theme => {
    if (!['system','dark','light'].includes(theme)) throw new Error('Choose a supported appearance.');
    nativeTheme.themeSource = theme;
    updateWindowAppearance(win,nativeTheme.shouldUseDarkColors);
    return {theme};
  });
  handle('plan', request => selectModules(request));
  handle('demo', input => {
    const request=validateRequest(input);
    if (scanController) throw new Error('A scan is already running.');
    const previous=request.sessionId ? sessions.get(request.sessionId) : undefined;
    if (request.sessionId && (!previous || previous.mode!=='demo')) throw new Error('Open the sample investigation before checking it again.');
    return remember(demo(request,previous));
  });
  handle('investigate', async input => {
    const request=validateRequest(input);
    if (scanController || performanceService.busy) throw new Error('A diagnostic operation is already running.');
    const previous=request.sessionId ? sessions.get(request.sessionId) : undefined;
    if(request.sessionId && !previous) throw new Error('Open the saved investigation before rerunning it.');
    scanController = new AbortController();
    try { return remember(await collectInvestigation(app.isPackaged ? path.join(process.resourcesPath,'collector') : path.join(root,'artifacts','collector','win-x64'),request,{previous,signal:scanController.signal,onProgress:progress=>{if(win&&!win.webContents.isDestroyed())win.webContents.send('clearpath:progress',progress);}})); }
    finally { scanController = undefined; }
  });
  handle('cancel',()=>{if(!scanController)return {accepted:false};scanController.abort();return {accepted:true};});
  handle('load-scans',loadHistory);
  handle('open-investigation',async id=>{const saved=(await loadHistory()).find(s=>s.id===id);if(!saved)throw new Error('Saved investigation not found.');return remember(structuredClone(saved));});
  handle('save-investigation',async id=>{const session=sessions.get(id);if(!session)throw new Error('Investigation not found.');await loadHistory();return storeHistory([structuredClone(session),...savedSessions.filter(s=>s.id!==id)].slice(0,10));});
  handle('clear-history',async()=>{await loadHistory();return storeHistory([]);});
  handle('note',action=>{if(scanController)throw new Error('Wait for collection to finish before recording notes.');const session=sessions.get(action?.sessionId);if(!session)throw new Error('Investigation not found.');return recordAction(session,action);});
  handle('export', async payload => {
    const {name,text} = validateExport(payload);
    const result = await dialog.showSaveDialog(win,{title:'Export diagnostic report',defaultPath:path.join(app.getPath('documents'),name),filters:[{name:'Markdown report',extensions:['md']}],properties:['showOverwriteConfirmation','createDirectory']});
    if (result.canceled || !result.filePath) return {saved:false};
    try { await writeFile(result.filePath,text,'utf8'); return {saved:true}; }
    catch { throw new Error('The report could not be written to this location. Try another folder.'); }
  });
  handle('reference', async url => { if (!allowedReference(url)) throw new Error('Only Microsoft troubleshooting references can be opened.'); await shell.openExternal(url); });
<<<<<<< HEAD
  win = new BrowserWindow({width:1400,height:980,minWidth:840,minHeight:640,title:'EventTrail',...windowFrame(nativeTheme.shouldUseDarkColors),show:false,autoHideMenuBar:true,icon:path.join(root,'public','app-icon.png'),webPreferences:{preload:path.join(root,'desktop','preload.cjs'),contextIsolation:true,nodeIntegration:false,sandbox:true,webSecurity:true}});
  nativeTheme.on('updated',() => updateWindowAppearance(win,nativeTheme.shouldUseDarkColors));
=======
  win = new BrowserWindow({width:1400,height:980,minWidth:840,minHeight:640,title:'EventTrail',backgroundColor:'#e8e5e0',show:false,autoHideMenuBar:true,icon:path.join(root,'public','app-icon.png'),webPreferences:{preload:path.join(root,'desktop','preload.cjs'),contextIsolation:true,nodeIntegration:false,sandbox:true,webSecurity:true}});
>>>>>>> daa68f8c5c39f94a6385a364cd8b40dc24841fee
  win.webContents.on('will-prevent-unload', event => {
    const choice=dialog.showMessageBoxSync(win,{type:'question',title:'Unsaved diagnostic work',message:'Keep this work open?',detail:'The latest readings, evidence, action outcomes or notes have not been saved. Keep editing to save them on this PC.',buttons:['Keep editing','Discard and close'],defaultId:0,cancelId:0,noLink:true});
    if (choice===1) event.preventDefault();
  });
  win.webContents.session.setPermissionRequestHandler((_webContents,_permission,callback) => callback(false));
  win.webContents.session.setPermissionCheckHandler(() => false);
  win.webContents.setWindowOpenHandler(() => ({action:'deny'}));
  win.webContents.on('will-navigate', event => event.preventDefault());
  win.webContents.on('will-attach-webview', event => event.preventDefault());
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    {label:'File',submenu:[{role:'quit'}]},
    {label:'View',submenu:[{role:'resetZoom'},{role:'zoomIn'},{role:'zoomOut'},{type:'separator'},{role:'togglefullscreen'},...(!app.isPackaged ? [{role:'toggleDevTools'}] : [])]},
    {label:'Help',submenu:[{label:'About EventTrail',click:() => dialog.showMessageBox(win,{type:'info',title:'About EventTrail',message:`EventTrail ${app.getVersion()}`,detail:'Local Windows troubleshooting. Follow event timelines, compare investigations, and choose your next check.'})}]}
  ]));
  win.once('ready-to-show', () => win.show());
  win.on('closed', () => { win = undefined; scanController?.abort(); performanceService?.cancel(); });
  await win.loadFile(entry);
}
app.on('window-all-closed', () => app.quit());
app.on('will-quit', () => {scanController?.abort();performanceService?.cancel();});
