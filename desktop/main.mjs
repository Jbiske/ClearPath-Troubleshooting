import { app, BrowserWindow, ipcMain, dialog, Menu, shell, nativeTheme, clipboard } from 'electron';
import { AsyncLocalStorage } from 'node:async_hooks';
import { randomUUID } from 'node:crypto';
import {readHistory,replaceText} from '../lib/private-storage.mjs';
import {runGuidedCheck} from '../lib/guided-check.mjs';
import { mkdir } from 'node:fs/promises';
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
import { collectorPaths } from '../lib/collector-contract.mjs';
import { runNative } from '../lib/native-runner.mjs';
import { createLogger, collectorCode } from '../lib/logging.mjs';
import { createDiagnostics, createSupport, logCoverage, performanceCoverage, validateCopy } from '../lib/diagnostics.mjs';
import { spawn } from 'node:child_process';
const root = fileURLToPath(new URL('../',import.meta.url));
const entry = path.join(root,'public','index.html');
const entryUrl = pathToFileURL(entry).href;
let win, scanController, preflightController, performanceService, logger;
const scope = new AsyncLocalStorage();
const lifetime = new AbortController();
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
  app.whenReady().then(start).catch(error => {
    onLog({component:'main',level:'error',code:'ET-STARTUP-FAILED',operation:'startup',outcome:'failed',nativeCode:error.code});
    dialog.showErrorBox('EventTrail could not start',error.message);
    app.quit();
  });
}
function onLog(event) {
  const context = scope.getStore();
  const outcome = event.outcome ?? (event.level === 'error'?'failed':'completed');
  const code = event.code ?? (outcome === 'cancelled' ? 'ET-OPERATION-CANCELLED' :
    event.errorCode || event.level === 'error' ? collectorCode(event.errorCode) :
    event.stderr ? 'ET-COLLECTOR-STDERR' : 'ET-OPERATION-COMPLETE');
  logger?.record({...event,code,outcome,component:event.module === 'health'?'health':event.component,
    operationId:context?.operationId,operation:context?.operation ?? event.operation,investigationId:context?.investigationId});
}
const tracked = {
  'load-scans':'history','save-investigation':'history','clear-history':'history','open-investigation':'history',
  'performance-save':'history','performance-open':'history','performance-history':'history','performance-action':'remediation',
  'guided-check':'investigation','performance-symptom':'performance',
  'investigate':'investigation','performance-scan':'performance','export':'export','support-export':'export',
  'preflight':'diagnostics','cancel':'ipc','performance-cancel':'ipc','cancel-preflight':'ipc'
};
function errorCode(channel,error) {
  if (error.code === 'INVALID_INPUT') return 'ET-IPC-VALIDATION-FAILED';
  if (channel === 'guided-check') return 'ET-OPERATION-FAILED';
  if (channel === 'performance-scan' && error.code) return collectorCode(error.code);
  if (channel === 'performance-scan' && error instanceof SyntaxError) return 'ET-INVALID-OUTPUT';
  if (['save-investigation','performance-save','clear-history'].includes(channel)) return 'ET-HISTORY-WRITE-FAILED';
  if (tracked[channel] === 'history') return 'ET-HISTORY-READ-FAILED';
  if (tracked[channel] === 'export') return 'ET-EXPORT-FAILED';
  if (channel === 'performance-action') return 'ET-ACTION-FAILED';
  if (['preflight','logs','log-directory','diagnostics','support-preview'].includes(channel)) return 'ET-OPERATION-FAILED';
  return 'ET-IPC-VALIDATION-FAILED';
}
function historyError(error,message) {
  const reason = error.code==='UNSAFE_PATH'?' A linked or replaced storage location was refused.':
    ['EPERM','EACCES'].includes(error.code) ? ' Windows denied access under the current account.' :
    error.code === 'ENOSPC' ? ' There is insufficient storage space.' : '';
  return Object.assign(new Error(message+reason),{code:error.code});
}
function handle(channel, callback) {
  ipcMain.handle(`clearpath:${channel}`, async (event,...args) => {
    if (!win || event.sender !== win.webContents || event.senderFrame !== win.webContents.mainFrame || event.senderFrame.url !== entryUrl || args.length !== callback.length) {
      onLog({level:'error',component:'ipc',operation:channel,code:'ET-IPC-VALIDATION-FAILED'});
      throw new Error('This operation is only available inside EventTrail.');
    }
    const context = {operationId:randomUUID(),operation:channel};
    return scope.run(context,async () => {
      const component = tracked[channel], started = Date.now();
      if (component) onLog({component,code:'ET-OPERATION-STARTED',outcome:'started'});
      try {
        const value = await callback(...args);
        if (component && channel !== 'preflight') try {
          let outcome = 'completed';
          if (channel === 'investigate') {
            context.investigationId = value.id;
            logCoverage(value.collectionCoverage,onLog);
            outcome = value.status;
          } else if (channel === 'guided-check') {
            logCoverage(value.result?.coverage || [],onLog);
            outcome = !value.result?'cancelled':({read:'completed',error:'failed',unavailable:'failed'})[value.result.status] || value.result.status;
          } else if (channel === 'performance-scan') {
            context.investigationId = value.id;
            const coverage = performanceCoverage(value);
            logCoverage(coverage,onLog);
            outcome = value.cancelled?'cancelled':coverage.every(item=>item.status==='read')?'completed':'partial';
          } else if (channel === 'performance-action') {
            context.investigationId = value.session.id;
            outcome = value.result.cancelled?'cancelled':value.result.status === 'failed' || value.result.error?'failed':
              value.result.skippedFiles?'partial':'completed';
          } else if (component === 'export' && !value.saved) outcome = 'cancelled';
          else if (['open-investigation','performance-open'].includes(channel)) context.investigationId = value.id;
          else if (['save-investigation','performance-save'].includes(channel)) context.investigationId = args[0];
          const code = outcome === 'failed' && component === 'remediation'?'ET-ACTION-FAILED':
            {'completed':'ET-OPERATION-COMPLETE','partial':'ET-OPERATION-PARTIAL','cancelled':'ET-OPERATION-CANCELLED','failed':'ET-OPERATION-FAILED'}[outcome];
          onLog({component,code,outcome,module:component === 'remediation'?args[0].operation:undefined,
            level:outcome === 'failed'?'error':outcome === 'partial'?'warn':'info',durationMs:Date.now()-started});
        } catch {
          // Instrumentation must never invalidate an operation that already completed.
          onLog({component:'main',level:'warn',code:'ET-MAIN-ERROR',outcome:'failed'});
        }
        return value;
      } catch(error) {
        const cancelled = error.name === 'AbortError';
        onLog({component:component ?? 'ipc',level:cancelled?'info':'error',outcome:cancelled?'cancelled':'failed',
          code:cancelled?'ET-OPERATION-CANCELLED':errorCode(channel,error),durationMs:Date.now()-started,nativeCode:error.code});
        throw new Error(cancelled?'Operation cancelled.':error.message || 'The operation could not be completed.');
      }
    });
  });
}
async function start() {
  const storageDirectory = app.getPath('userData');
  const version = app.getVersion();
  logger = createLogger({directory:path.join(storageDirectory,'logs'),version});
  onLog({component:'main',operation:'startup',code:'ET-STARTUP',outcome:'started'});
  process.on('uncaughtExceptionMonitor',()=>onLog({level:'error',component:'main',code:'ET-MAIN-ERROR'}));
  nativeTheme.themeSource = 'system';
  const collectors = collectorPaths(root, app.isPackaged ? process.resourcesPath : undefined);
  const installation = !app.isPackaged?'Development':process.env.PORTABLE_EXECUTABLE_FILE?'Portable':'Packaged';
  const diagnostics = createDiagnostics({collectors,version,installation,storageDirectory,logger,onLog});
  const support = createSupport({logger,snapshot:diagnostics.snapshot});
  handle('diagnostics',()=>preflightController && diagnostics.snapshot().version ? diagnostics.snapshot() : diagnostics.getStatus(lifetime.signal));
  handle('preflight',async()=>{
    if (scanController || performanceService.busy || preflightController) throw new Error('Wait for the current collection to finish.');
    preflightController = new AbortController();
    try { return await diagnostics.preflight(preflightController.signal); }
    finally { preflightController = undefined; }
  });
  handle('cancel-preflight',()=>{
    if (!preflightController) return {accepted:false};
    preflightController.abort();
    return {accepted:true};
  });
  handle('logs',filters=>logger.query(filters));
  handle('log-directory',()=>logger.openDirectory(directory=>shell.openPath(directory)));
  handle('support-preview',()=>support.prepare());
  handle('support-export',async id=>{
    const text = support.consume(id);
    const result = await dialog.showSaveDialog(win,{title:'Save reviewed support bundle',defaultPath:path.join(app.getPath('documents'),'eventtrail-support.json'),
      filters:[{name:'Redacted EventTrail diagnostics',extensions:['json']}],properties:['showOverwriteConfirmation','createDirectory']});
    if (result.canceled || !result.filePath) return {saved:false};
    try { await replaceText(result.filePath,text); return {saved:true}; }
    catch (error) { throw Object.assign(new Error('The support bundle could not be saved. Choose another folder.'),{code:error.code}); }
  });
  handle('copy-text',text=>{ clipboard.writeText(validateCopy(text)); return {copied:true}; });
  handle('renderer-error',kind=>{
    if (!['error','unhandledrejection'].includes(kind)) throw new Error('Unsupported renderer report.');
    onLog({level:'error',component:'renderer',code:kind === 'error'?'ET-RENDERER-ERROR':'ET-RENDERER-REJECTION'});
  });
  const scanFile = path.join(app.getPath('userData'),'investigations.json');
  const performanceFile=path.join(app.getPath('userData'),'performance.json');
  let performanceStorageQueue=Promise.resolve();
  performanceService=createPerformanceService({
    executable:collectors.performance,
    onLog,
    tempRoot:path.join(process.env.LOCALAPPDATA || path.join(app.getPath('home'),'AppData','Local'),'Temp'),
    onProgress:stage=>{if(win && !win.webContents.isDestroyed())win.webContents.send('clearpath:performance-progress',stage);},
    loadHistory:async()=>{
      await performanceStorageQueue;
      try { return JSON.parse(await readHistory(performanceFile,8*1024*1024)); }
      catch (error) {
        if (error.code==='ENOENT') return [];
        throw historyError(error,'Saved performance checks could not be read. Existing data is preserved.');
      }
    },
    saveHistory:async next=>{
      const task=performanceStorageQueue.then(async()=>{
        await mkdir(path.dirname(performanceFile),{recursive:true});
        await replaceText(performanceFile,JSON.stringify(next));
      });
      performanceStorageQueue=task.catch(()=>{});
      try { await task; } catch (error) { throw historyError(error,'Performance history could not be saved.'); }
    },
    confirmCleanup:async({count,bytes})=>{const response=await dialog.showMessageBox(win,{type:'warning',title:'Delete reviewed temporary files?',message:`Permanently delete ${count} reviewed file(s)?`,detail:`Up to ${(bytes/1048576).toFixed(1)} MB of current-user temporary files. Only approved files older than seven days are considered. Each file is revalidated; changed, locked and protected files are skipped. This cannot be undone.`,buttons:['Cancel','Delete reviewed files'],defaultId:0,cancelId:0,noLink:true});return response.response===1;},
    openAction:async operation=>{
      if(process.platform!=='win32')throw new Error('This action requires Windows.');
      if(operation==='startup.open')return shell.openExternal('ms-settings:startupapps');
      if(operation==='updates.open')return shell.openExternal('ms-settings:windowsupdate');
      if (operation==='task-manager.open') return new Promise((resolve,reject)=>{
        const child=spawn(path.join(process.env.SystemRoot || 'C:\\Windows','System32','Taskmgr.exe'),[],{stdio:'ignore',windowsHide:false,shell:false});
        child.once('error',error=>reject(new Error(['EACCES','EPERM'].includes(error.code)?
          'Windows denied access to Task Manager.':'Task Manager could not be opened.')));
        child.once('spawn',()=>{child.unref();resolve();});
      });
      throw new Error('Unsupported Windows tool.');
    }
  });
  handle('performance-scan',request=>{if(scanController || preflightController)throw new Error('Wait for the current collection to finish.');return performanceService.scan(request);});
  handle('performance-action',request=>{if(scanController || preflightController)throw new Error('Wait for the current collection to finish.');return performanceService.action(request);});
  handle('performance-symptom',request=>{
    if(scanController || preflightController)throw new Error('Wait for the current collection to finish.');
    return performanceService.recordSymptom(request);
  });
  handle('performance-cancel',()=>performanceService.cancel());
  handle('performance-history',()=>performanceService.history());
  handle('performance-save',id=>performanceService.save(id));
  handle('performance-open',id=>performanceService.open(id));
  async function loadHistory() {
    await storageQueue;
    if (historyLoaded) return savedSessions;
    try { savedSessions=JSON.parse(await readHistory(scanFile)); }
    catch(error) {
      if (error.code!=='ENOENT') throw historyError(error,'Saved investigations could not be read. Existing data has been preserved.');
      try { const legacy=JSON.parse(await readHistory(path.join(app.getPath('userData'),'saved-scans.json')));validateSavedScans(legacy);savedSessions=legacy.map(migrateLegacyReport); }
      catch(legacyError) { if(legacyError.code!=='ENOENT') throw historyError(legacyError,'Legacy scans could not be read. Existing data has been preserved.');savedSessions=[]; }
    }
    validateSavedScans(savedSessions);
    historyLoaded=true;
    return savedSessions;
  }
  function storeHistory(next) {
    const json=validateSavedScans(next);
    const task=storageQueue.then(async()=>{await mkdir(path.dirname(scanFile),{recursive:true});await replaceText(scanFile,json);savedSessions=next;return next;});
    storageQueue=task.catch(()=>{});
    return task.catch(error=>{throw historyError(error,'Investigation history could not be saved.');});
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
    if (scanController || performanceService.busy || preflightController) throw new Error('A diagnostic operation is already running.');
    const previous=request.sessionId ? sessions.get(request.sessionId) : undefined;
    if(request.sessionId && !previous) throw new Error('Open the saved investigation before rerunning it.');
    scanController = new AbortController();
    const context = scope.getStore();
    try {
      return remember(await collectInvestigation(collectors.directory,request,{
        previous,signal:scanController.signal,onLog,
        performanceRunner:({signal,onProgress})=>runNative(collectors.performance,{operation:'performance.collect'},{signal,onProgress,onLog}),
        onProgress:progress=>{
          context.investigationId = progress.sessionId;
          if (win && !win.webContents.isDestroyed()) win.webContents.send('clearpath:progress',progress);
        }
      }));
    }
    finally { scanController = undefined; }
  });
  handle('guided-check',async request=>{
    if(scanController || performanceService.busy || preflightController)throw new Error('A diagnostic operation is already running.');
    const session=sessions.get(request?.sessionId);
    const context=scope.getStore();
    context.investigationId=session?.id;
    scanController=new AbortController();
    try {
      return await runGuidedCheck(session,request,{collectors,version,operationId:context.operationId,signal:scanController.signal,onLog,
        onProgress:stage=>{if(win && !win.webContents.isDestroyed())win.webContents.send('clearpath:check-progress',stage);},
        confirm:async(check,input)=>{
          const target=input.host+(input.port?':'+input.port:'');
          const response=await dialog.showMessageBox(win,{type:'question',title:'Confirm an active network check',
            message:check.name+' · '+target,detail:check.description+' '+check.limits+
              ' Only test an authorized destination. Windows may send a hostname to your configured resolver. Network activity may be logged.',
            buttons:['Cancel','Run check'],defaultId:0,cancelId:0,noLink:true});
          return response.response===1;
        }});
    } finally {scanController=undefined;}
  });
  handle('cancel',()=>{if(!scanController)return {accepted:false};scanController.abort();return {accepted:true};});
  handle('load-scans',loadHistory);
  handle('open-investigation',async id=>{const saved=(await loadHistory()).find(s=>s.id===id);if(scanController)throw new Error('Wait for collection to finish.');if(!saved)throw new Error('Saved investigation not found.');return remember(structuredClone(saved));});
  handle('save-investigation',async id=>{const session=sessions.get(id);if(!session)throw new Error('Investigation not found.');await loadHistory();return storeHistory([structuredClone(session),...savedSessions.filter(s=>s.id!==id)].slice(0,10));});
  handle('clear-history',async()=>{await loadHistory();return storeHistory([]);});
  handle('note',action=>{if(scanController)throw new Error('Wait for collection to finish before recording notes.');const session=sessions.get(action?.sessionId);if(!session)throw new Error('Investigation not found.');return recordAction(session,action);});
  handle('export', async payload => {
    const {name,text} = validateExport(payload);
    const result = await dialog.showSaveDialog(win,{title:'Export diagnostic report',defaultPath:path.join(app.getPath('documents'),name),filters:[{name:'Markdown report',extensions:['md']}],properties:['showOverwriteConfirmation','createDirectory']});
    if (result.canceled || !result.filePath) return {saved:false};
    try { await replaceText(result.filePath,text); return {saved:true}; }
    catch (error) { throw Object.assign(new Error('The report could not be written to this location. Try another folder.'),{code:error.code}); }
  });
  handle('reference', async url => { if (!allowedReference(url)) throw new Error('Only Microsoft troubleshooting references can be opened.'); await shell.openExternal(url); });
  win = new BrowserWindow({width:1400,height:980,minWidth:840,minHeight:640,title:'EventTrail',...windowFrame(nativeTheme.shouldUseDarkColors),show:false,autoHideMenuBar:true,icon:path.join(root,'public','app-icon.png'),webPreferences:{preload:path.join(root,'desktop','preload.cjs'),contextIsolation:true,nodeIntegration:false,sandbox:true,webSecurity:true}});
  nativeTheme.on('updated',() => updateWindowAppearance(win,nativeTheme.shouldUseDarkColors));
  win.webContents.on('preload-error',()=>onLog({component:'renderer',level:'error',code:'ET-PRELOAD-FAILED'}));
  win.webContents.on('render-process-gone',(_event,details)=>onLog({component:'renderer',level:'error',code:'ET-RENDERER-EXIT',exitCode:details.exitCode}));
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
  win.on('closed', () => { win = undefined; lifetime.abort(); preflightController?.abort(); scanController?.abort(); performanceService?.cancel(); });
  await win.loadFile(entry);
}
app.on('window-all-closed', () => app.quit());
app.once('will-quit', event => {
  lifetime.abort();
  preflightController?.abort();
  scanController?.abort();
  performanceService?.cancel();
  if (!logger) return;
  event.preventDefault();
  onLog({component:'main',operation:'shutdown',code:'ET-SHUTDOWN'});
  Promise.race([logger.flush(),new Promise(resolve=>setTimeout(resolve,1000))]).finally(()=>app.quit());
});
