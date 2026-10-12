import { app, BrowserWindow, ipcMain, dialog, Menu, shell, nativeTheme } from 'electron';
import { readFile, writeFile, mkdir, rename } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { demo } from '../lib/demo.mjs';
import { collect, validateHours } from '../lib/collect.mjs';
import { allowedReference, validateSavedScans, validateExport } from '../lib/desktop-policy.mjs';
const root = fileURLToPath(new URL('../',import.meta.url));
const entry = path.join(root,'public','index.html');
const entryUrl = pathToFileURL(entry).href;
let win, scanController;
let storageQueue = Promise.resolve();
app.setName('Clearpath');
app.setAppUserModelId('local.clearpath.diagnostics');
if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.show(); win.focus(); } });
  app.whenReady().then(start).catch(error => { dialog.showErrorBox('Clearpath could not start',error.message); app.quit(); });
}
function handle(channel, callback) {
  ipcMain.handle(`clearpath:${channel}`, async (event,...args) => {
    if (!win || event.sender !== win.webContents || event.senderFrame !== win.webContents.mainFrame || event.senderFrame.url !== entryUrl) throw new Error('This operation is only available inside Clearpath.');
    try { return await callback(...args); } catch(error) { throw new Error(error.message || 'The operation could not be completed.'); }
  });
}
async function start() {
  nativeTheme.themeSource = 'dark';
  const scanFile = path.join(app.getPath('userData'),'saved-scans.json');
  handle('session', () => ({liveAvailable:process.platform === 'win32',version:app.getVersion()}));
  handle('demo', hours => demo(validateHours(hours)));
  handle('scan', async hours => {
    validateHours(hours);
    if (scanController) throw new Error('A scan is already running.');
    scanController = new AbortController();
    try { return await collect(app.isPackaged ? path.join(process.resourcesPath,'collect.ps1') : path.join(root,'scripts','collect.ps1'),hours,scanController.signal); }
    finally { scanController = undefined; }
  });
  handle('load-scans', async () => {
    await storageQueue;
    try { const scans = JSON.parse(await readFile(scanFile,'utf8')); validateSavedScans(scans); return scans; }
    catch(error) { if (error.code === 'ENOENT') return []; throw new Error('Saved scans could not be read. Existing saved data has been preserved.'); }
  });
  handle('save-scans', scans => {
    const json = validateSavedScans(scans);
    const task = storageQueue.then(async () => { await mkdir(path.dirname(scanFile),{recursive:true}); await writeFile(`${scanFile}.tmp`,json,'utf8'); await rename(`${scanFile}.tmp`,scanFile); return true; });
    storageQueue = task.catch(() => {});
    return task;
  });
  handle('export', async payload => {
    const {name,text} = validateExport(payload);
    const result = await dialog.showSaveDialog(win,{title:'Export diagnostic report',defaultPath:path.join(app.getPath('documents'),name),filters:[{name:'Markdown report',extensions:['md']}],properties:['showOverwriteConfirmation','createDirectory']});
    if (result.canceled || !result.filePath) return {saved:false};
    try { await writeFile(result.filePath,text,'utf8'); return {saved:true}; }
    catch { throw new Error('The report could not be written to this location. Try another folder.'); }
  });
  handle('reference', async url => { if (!allowedReference(url)) throw new Error('Only Microsoft troubleshooting references can be opened.'); await shell.openExternal(url); });
  win = new BrowserWindow({width:1400,height:980,minWidth:840,minHeight:640,title:'Clearpath',backgroundColor:'#111018',show:false,autoHideMenuBar:true,icon:path.join(root,'public','app-icon.png'),webPreferences:{preload:path.join(root,'desktop','preload.cjs'),contextIsolation:true,nodeIntegration:false,sandbox:true,webSecurity:true}});
  win.webContents.session.setPermissionRequestHandler((_webContents,_permission,callback) => callback(false));
  win.webContents.session.setPermissionCheckHandler(() => false);
  win.webContents.setWindowOpenHandler(() => ({action:'deny'}));
  win.webContents.on('will-navigate', event => event.preventDefault());
  win.webContents.on('will-attach-webview', event => event.preventDefault());
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    {label:'File',submenu:[{role:'quit'}]},
    {label:'View',submenu:[{role:'resetZoom'},{role:'zoomIn'},{role:'zoomOut'},{type:'separator'},{role:'togglefullscreen'},...(!app.isPackaged ? [{role:'toggleDevTools'}] : [])]},
    {label:'Help',submenu:[{label:'About Clearpath',click:() => dialog.showMessageBox(win,{type:'info',title:'About Clearpath',message:`Clearpath ${app.getVersion()}`,detail:'Local Windows troubleshooting. Read-only diagnostics, plain-English findings, and manual next steps.'})}]}
  ]));
  win.once('ready-to-show', () => win.show());
  win.on('closed', () => { win = undefined; scanController?.abort(); });
  await win.loadFile(entry);
}
app.on('window-all-closed', () => app.quit());
app.on('before-quit', () => scanController?.abort());
