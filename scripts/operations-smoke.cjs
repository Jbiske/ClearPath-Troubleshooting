// Test the development main process, sandboxed preload and both real helpers with
// a fresh profile. A save-dialog stub selects only the disposable output below.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const {tmpdir} = require('node:os');
const path = require('node:path');
const {pathToFileURL} = require('node:url');
const {spawnSync} = require('node:child_process');
const root = path.resolve(__dirname,'..');
const pkg = require('../package.json');
const live = process.argv.includes('--live');

function validateProfile(directory) {
  const resolved = path.resolve(directory);
  assert.equal(path.dirname(resolved),path.resolve(tmpdir()));
  assert.match(path.basename(resolved),/^eventtrail-operations-[A-Za-z0-9]{6}$/);
  assert.ok(!fs.lstatSync(resolved).isSymbolicLink());
  return resolved;
}

function launch() {
  assert.equal(process.platform,'win32','The desktop operations check needs Windows.');
  const profile = validateProfile(fs.mkdtempSync(path.join(tmpdir(),'eventtrail-operations-')));
  const env = {...process.env};
  delete env.ELECTRON_RUN_AS_NODE;
  try {
    const run = spawnSync(require('electron'),[__filename,profile,...(live?['--live']:[])],{
      cwd:root,env,windowsHide:true,timeout:180000,encoding:'utf8',shell:false
    });
    if (run.error) throw run.error;
    if (run.status !== 0) throw new Error('Electron check failed. '+run.stderr);
    const report = JSON.parse(fs.readFileSync(path.join(profile,'checks.json'),'utf8'));
    const logs = path.join(profile,'logs');
    const text = fs.readdirSync(logs).filter(file=>file.endsWith('.jsonl')).map(file=>fs.readFileSync(path.join(logs,file),'utf8')).join('');
    for (const code of ['ET-STARTUP','ET-SHUTDOWN','ET-IPC-VALIDATION-FAILED','ET-RENDERER-ERROR']) assert.ok(text.includes(code),code);
    assert.doesNotMatch(text,/fixture-private|username|deviceName|Users\\/i);
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(profile,'investigations.json'),'utf8')),[]);
    assert.equal(fs.existsSync(path.join(profile,'performance.json')),false);
    console.log(JSON.stringify({...report,shutdownLogged:true}));
  } finally {
    fs.rmSync(validateProfile(profile),{recursive:true,force:true,maxRetries:4,retryDelay:150});
  }
}

async function desktop() {
  const {app,dialog,BrowserWindow} = require('electron');
  const profile = validateProfile(process.argv[2]);
  assert.equal(fs.readdirSync(profile).length,0);
  app.setPath('userData',profile);
  app.setVersion(pkg.version);
  const fail = error=>{ console.error(error); app.exit(1); };
  const output = path.join(profile,'support.json');
  let saveCalls = 0;
  dialog.showErrorBox = (title,reason)=>fail(new Error(title+' '+reason));
  dialog.showSaveDialog = async(_win,options)=>{
    assert.deepEqual(options.filters[0].extensions,['json']);
    saveCalls++;
    return {canceled:false,filePath:output};
  };
  app.once('browser-window-created',(_event,win)=>{
    // Suppress only this temporary test window's visibility.
    win.show = ()=>{};
    win.webContents.on('preload-error',(_event,_file,error)=>fail(error));
    win.webContents.on('render-process-gone',(_event,details)=>fail(new Error(details.reason)));
    win.webContents.once('did-finish-load',async()=>{
      try {
        const invoke = source=>win.webContents.executeJavaScript(`(async()=>{ const api=window.clearpath; ${source} })()`);
        assert.equal(app.getPath('userData'),profile);
        const initial = await invoke('return api.getDiagnostics()');
        assert.equal(initial.version,pkg.version);
        assert.ok(initial.collectors.length===2 && initial.collectors.every(item=>item.status==='Ready' && item.version===pkg.version));
        assert.equal(initial.providers.length,0);
        assert.equal(initial.logging.writable,true);
        // A separate page with the same real bridge still cannot use the IPC.
        const other = new BrowserWindow({show:false,webPreferences:{
          preload:path.join(root,'desktop','preload.cjs'),sandbox:true,contextIsolation:true,nodeIntegration:false,webSecurity:true
        }});
        try {
          await other.loadURL('data:text/html,<title>Isolated test</title>');
          assert.equal(await other.webContents.executeJavaScript('typeof clearpath.getSession'),'function');
          await assert.rejects(other.webContents.executeJavaScript('clearpath.getSession()'),/only available inside/);
        } finally { other.destroy(); }
        await assert.rejects(invoke("return api.getLogs({path:'fixture-private'})"),/valid log filters/);
        await assert.rejects(invoke("return api.exportSupport('fixture-private')"),/fresh support preview/);
        assert.equal(saveCalls,0);
        await invoke("window.dispatchEvent(new ErrorEvent('error',{message:'fixture-private'}))");
        const {entries} = await invoke("return api.getLogs({component:'renderer',level:'error',code:'ET-RENDERER-ERROR'})");
        assert.ok(entries.length>0);
        const report = {version:initial.version,privilege:initial.privilege,helpers:2,ipc:true,live};
        const fixture = await invoke(`
          const sample=await api.getDemo({mode:'general',hours:24,problemDescription:''});
          await api.note({sessionId:sample.id,type:'note',text:'fixture-private'});
          await api.saveInvestigation(sample.id);
          const reopened=await api.openInvestigation(sample.id);
          await api.clearHistory();
          return reopened.caseNotes.length;
        `);
        assert.equal(fixture,1);
        report.sampleHistory=true;
        if (live) {
          const cancelled = await invoke(`
            const result = api.runPreflight().then(()=>false,error=>/cancelled/i.test(error.message));
            const request = await api.cancelPreflight();
            return request.accepted && await result;
          `);
          assert.equal(cancelled,true);
          const status = await invoke('return api.runPreflight()');
          assert.equal(status.storage,'Writable');
          assert.equal(status.logReady,true);
          // Return counts only. Keep real case evidence inside the disposable session.
          const scan = await invoke(`
            const result = await api.investigate({mode:'targeted',profileId:'slow',hours:1,problemDescription:'Slow computer'});
            const updated = await api.note({sessionId:result.id,type:'verification',text:'fixture-private'});
            const request={version:1,sessionId:result.id,checkId:'system.storage',input:{}};
            const invalid=await api.runCheck({...request,input:{path:'fixture-private'}}).then(()=>false,()=>true);
            const task=api.runCheck(request);
            const locked=await api.scanPerformance({preset:'quick'}).then(()=>false,()=>true);
            const {result:check}=await task;
            const cancelledRun=api.runCheck({...request,checkId:'performance.sample',input:{preset:'extended'}});
            const stopped=await api.cancel();
            const cancelledCheck=(await cancelledRun).result;
            return {invalid,locked,guided:check.status,checked:check.coverage.length,
              stopped:stopped.accepted && cancelledCheck.status==='cancelled',
              state:result.status,sources:result.collectionCoverage.length,notes:updated.caseNotes.length,
              readings:result.performance?.diagnostics.length,profile:result.profileId};
          `);
          assert.equal(scan.profile,'slow');
          assert.equal(scan.notes,1);
          assert.equal(scan.invalid,true);
          assert.equal(scan.locked,true);
          assert.equal(scan.stopped,true);
          assert.equal(scan.checked,3);
          assert.ok(['read','partial','unavailable'].includes(scan.guided),JSON.stringify(scan));
          assert.ok(scan.readings>0 && scan.sources>=scan.readings);
          assert.ok(['completed','partial'].includes(scan.state));
          report.liveCase=scan;
          const runner = await import(pathToFileURL(path.join(root,'lib/collector-runner.mjs')).href);
          const sourceCount = Object.values(runner.EVENT_SOURCES).flat().length + runner.NETWORK_SOURCES.length + runner.HEALTH_SOURCES.length + 10;
          assert.equal(status.providers.length,sourceCount);
          assert.ok(status.providers.every(item=>item.status && item.detail));
          const unexpected = status.providers.filter(item=>!['Read','Partial','Unavailable','Unsupported','Denied'].includes(item.status));
          assert.deepEqual(unexpected.map(({name,status,code})=>({name,status,code})),[]);
          assert.equal(status.logging.dropped,0);
          Object.assign(report,{cancelled,sources:status.providers.length,fullyRead:status.providers.filter(item=>item.status==='Read').length,
            limitations:status.providers.filter(item=>item.status!=='Read').map(({name,status,code})=>({name,status,code}))});
        }
        const preview = await invoke('return api.previewSupport()');
        assert.doesNotMatch(preview.text,/fixture-private|investigationId|operationId|deviceName|username|Users\\/i);
        assert.ok(Buffer.byteLength(preview.text)<=256*1024);
        const save = 'return api.exportSupport('+JSON.stringify(preview.id)+')';
        assert.equal((await invoke(save)).saved,true);
        assert.equal(fs.readFileSync(output,'utf8'),preview.text);
        await assert.rejects(invoke(save),/fresh support preview/);
        assert.equal(saveCalls,1);
        fs.writeFileSync(path.join(profile,'checks.json'),JSON.stringify({...report,reviewedExport:true}));
        win.close();
      } catch (error) { fail(error); }
    });
  });
  await import(pathToFileURL(path.join(root,pkg.main)).href);
}

if (process.versions.electron) desktop().catch(error=>{console.error(error);require('electron').app.exit(1);});
else launch();
