// Renderer lifecycle checks with in-memory fixtures. This never imports desktop/main.mjs,
// reads Windows logs, opens export dialogs, or touches the user's saved investigations.
const {app, BrowserWindow, ipcMain, nativeTheme} = require('electron');
const fs = require('node:fs/promises');
const path = require('node:path');
const {pathToFileURL} = require('node:url');
const root = path.resolve(__dirname, '..');
const output = path.join(root, 'artifacts', 'ui');
const userData = process.argv[2];
if (!userData) throw new Error('Run this harness with npm run test:ui.');
app.setName('EventTrail UI smoke checks');
app.setPath('userData', path.resolve(userData));
const sessions = new Map(), checks = [], rendererErrors = [], investigationRequests = [];
<<<<<<< HEAD
let saved = [], exportedReports = [], win, failNextSave = false;
let performanceSaved=[],performanceScans=0,cleanupApproved=false,cleanupExecutions=0;
=======
let saved = [], exportedReports = [], win, failNextSave = false, nextInvestigation;
>>>>>>> daa68f8c5c39f94a6385a364cd8b40dc24841fee

async function start() {
  await fs.mkdir(output, {recursive:true});
  const {demo} = await import(pathToFileURL(path.join(root, 'lib/demo.mjs')).href);
  const {selectModules} = await import(pathToFileURL(path.join(root, 'lib/modules.mjs')).href);
  const {recordAction} = await import(pathToFileURL(path.join(root, 'lib/investigation.mjs')).href);
  const {windowFrame,updateWindowAppearance} = await import(pathToFileURL(path.join(root, 'desktop/window-style.mjs')).href);
  const {createPerformanceService} = await import(pathToFileURL(path.join(root, 'lib/performance-service.mjs')).href);
  const {performanceFixture} = await import(pathToFileURL(path.join(root, 'lib/performance-fixture.mjs')).href);
  const handle = (name, fn) => ipcMain.handle(`clearpath:${name}`, (_event, ...args) => fn(...args));
  handle('session', () => ({liveAvailable:true, version:require(path.join(root, 'package.json')).version}));
  handle('theme', theme => { nativeTheme.themeSource=theme; updateWindowAppearance(win,nativeTheme.shouldUseDarkColors); return {theme}; });
  handle('plan', selectModules);
  handle('demo', request => {
    const result = demo(request, request.sessionId ? sessions.get(request.sessionId) : undefined);
    sessions.set(result.id, result);
    return result;
  });
  handle('investigate', request => {
    investigationRequests.push(structuredClone(request));
    if (nextInvestigation) { const result = nextInvestigation; nextInvestigation = undefined; sessions.set(result.id,result); return result; }
    throw new Error('Live collection is unavailable in UI smoke checks.');
  });
  handle('cancel', () => ({accepted:false}));
  handle('load-scans', () => saved);
  handle('save-investigation', async id => {
    await new Promise(resolve => setTimeout(resolve, 60));
    if (failNextSave) { failNextSave = false; throw new Error('Simulated save failure.'); }
    const result = sessions.get(id);
    if (!result) throw new Error('Fixture investigation not found.');
    saved = [structuredClone(result), ...saved.filter(session => session.id !== id)];
    return saved;
  });
  handle('open-investigation', id => {
    const result = structuredClone(saved.find(session => session.id === id));
    sessions.set(result.id, result);
    return result;
  });
  handle('clear-history', () => (saved = []));
  handle('note', async action => {
    await new Promise(resolve => setTimeout(resolve, 100));
    return recordAction(sessions.get(action.sessionId), action);
  });
  handle('export', payload => { exportedReports.push(payload); return {saved:true}; });
  handle('reference', () => undefined);
  const performance=createPerformanceService({executable:'unused',tempRoot:'C:\\Users\\sample-user\\AppData\\Local\\Temp',confirmCleanup:async()=>cleanupApproved,openAction:async()=>{},loadHistory:async()=>performanceSaved,saveHistory:async items=>{performanceSaved=items;},onProgress:stage=>win.webContents.send('clearpath:performance-progress',stage),runner:async(_exe,request,{onProgress,signal})=>{
    if(request.operation==='performance.collect'){onProgress('Sampling fixture CPU, memory and disk activity');await new Promise(resolve=>setTimeout(resolve,250));return {...performanceFixture({followUp:performanceScans++>0}),cancelled:signal.aborted};}
    if(request.operation==='temp.preview')return {root:'C:\\Users\\sample-user\\AppData\\Local\\Temp',files:[{path:'C:\\Users\\sample-user\\AppData\\Local\\Temp\\example.tmp',identity:'000000010000000200000003',size:10485760,modifiedTicks:'639000000000000000',createdTicks:'639000000000000000'}],eligibleBytes:10485760,minimumAgeDays:7,skipped:{recent:1,locked:1,excluded:1},capped:false};
    if(request.operation==='temp.clean'){cleanupExecutions++;return {deletedFiles:1,deletedBytes:10485760,skippedFiles:0,notAttempted:0,observedFreeSpaceIncrease:10485760};}
    throw new Error('Unexpected fixture operation.');
  }});
  handle('performance-scan',request=>performance.scan(request));
  handle('performance-action',request=>performance.action(request));
  handle('performance-cancel',()=>performance.cancel());
  handle('performance-history',()=>performance.history());
  handle('performance-save',id=>performance.save(id));
  handle('performance-open',id=>performance.open(id));
  win = new BrowserWindow({
<<<<<<< HEAD
    width:1400, height:980, show:false, ...windowFrame(nativeTheme.shouldUseDarkColors),
=======
    width:1400, height:980, show:false, backgroundColor:'#e8e5e0',
>>>>>>> daa68f8c5c39f94a6385a364cd8b40dc24841fee
    webPreferences:{preload:path.join(root, 'desktop', 'preload.cjs'), sandbox:true, contextIsolation:true, nodeIntegration:false, backgroundThrottling:false},
  });
  win.webContents.on('console-message', (_event, ...args) => {
    const details = args[0];
    if (details && typeof details === 'object') {
      if (details.level === 'error') rendererErrors.push(details.message);
    } else if (args[0] >= 2) rendererErrors.push(String(args[1]));
  });
  win.webContents.on('render-process-gone', (_event, details) => rendererErrors.push(JSON.stringify(details)));
  await win.loadFile(path.join(root, 'public', 'index.html'));
  const run = expression => win.webContents.executeJavaScript(expression, true);
  const settle = () => new Promise(resolve => setTimeout(resolve, 150));
  const click = async selector => {
    await run(`document.querySelector(${JSON.stringify(selector)}).click()`);
    await settle();
  };
  const check = async (name, expression) => {
    const passed = Boolean(await run(expression));
    checks.push({name, passed});
    if (!passed) throw new Error(`Failed: ${name}`);
  };
  const capture = async name => {
    // Toasts are transient and should not obscure review screenshots.
    await run(`document.getElementById('toast').hidden = true`);
    await run(`new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))`);
    await settle();
    await fs.writeFile(path.join(output, `${name}.png`), (await win.webContents.capturePage()).toPNG());
  };
  const scrollToTabs = () => run(`window.scrollTo({top:document.querySelector('.result-tabs').getBoundingClientRect().top + scrollY - 72,behavior:'instant'})`);
  const layout = () => run(`({width:innerWidth,height:innerHeight,scrollWidth:document.documentElement.scrollWidth})`);
  const closeButtonAccessible = `(() => {
    const button=document.getElementById('close-detail'), rect=button.getBoundingClientRect();
    const caption=navigator.windowControlsOverlay?.getTitlebarAreaRect();
    const safeTop=caption?.height ? caption.y+caption.height : 0;
    const hit=document.elementFromPoint(rect.x+rect.width/2,rect.y+rect.height/2);
    return rect.top>=safeTop && rect.bottom<=innerHeight && rect.right<=innerWidth && hit?.closest('button')===button && getComputedStyle(button).getPropertyValue('-webkit-app-region')==='no-drag';
  })()`;
  await settle();
  await run(`document.getElementById('theme-select').value='light';document.getElementById('theme-select').dispatchEvent(new Event('change'))`);
  await check('light appearance updates and persists the preference', `document.documentElement.dataset.theme==='light' && localStorage.getItem('eventtrail-theme')==='light'`);
  await settle();
  if (!win.getBackgroundColor().toLowerCase().endsWith('f3f6f8')) throw new Error(`Native window did not adopt the light surface: ${win.getBackgroundColor()}`);
  await capture('00-start-light');
  await run(`document.getElementById('theme-select').value='dark';document.getElementById('theme-select').dispatchEvent(new Event('change'))`);
  await check('dark appearance updates and persists the preference', `document.documentElement.dataset.theme==='dark' && localStorage.getItem('eventtrail-theme')==='dark'`);
  await settle();
  if (!win.getBackgroundColor().toLowerCase().endsWith('11161c')) throw new Error(`Native window did not adopt the dark surface: ${win.getBackgroundColor()}`);
  await check('header blends with the page and defines a window drag region', `getComputedStyle(document.querySelector('.topbar')).backgroundColor===getComputedStyle(document.body).backgroundColor && getComputedStyle(document.querySelector('.topbar')).borderBottomWidth==='0px' && getComputedStyle(document.querySelector('.topbar')).getPropertyValue('-webkit-app-region')==='drag'`);
  if (process.platform==='win32') await check('native caption controls have space beside the header content', `(() => { const area=navigator.windowControlsOverlay.getTitlebarAreaRect(); return area.height>0 && document.querySelector('.private-pill').getBoundingClientRect().right<=area.x+area.width; })()`);
  await click('[data-view=health]');
  await check('health starts with a clear empty state and a scan action', `!document.getElementById('health-view').hidden && document.getElementById('health-content').textContent.includes('Get to know this PC') && !document.getElementById('health-refresh').disabled`);
  await capture('11-health-empty');
  await click('[data-view=investigation]');
  await check('General check is selected and visible outside advanced options', `document.getElementById('general-mode').getAttribute('aria-pressed')==='true' && !document.getElementById('general-mode').closest('details') && !document.getElementById('targeted-mode').closest('details') && document.getElementById('general-mode').getClientRects().length>0 && document.getElementById('targeted-mode').getClientRects().length>0`);
  await check('general scan needs no description or incident time', `document.getElementById('problem-fields').hidden && document.getElementById('problem').disabled && !document.getElementById('problem').required && !document.getElementById('incident-time').required && document.getElementById('investigate-label').textContent==='Scan this PC' && document.querySelectorAll('.module-options input:checked').length===4`);
  const theme = await run(`(() => {
    const root=getComputedStyle(document.documentElement), card=getComputedStyle(document.getElementById('investigation-form')), primary=getComputedStyle(document.getElementById('investigate-button'));
    const context=document.createElement('canvas').getContext('2d',{willReadFrequently:true});
    const rgba=value=>{context.clearRect(0,0,1,1);context.fillStyle=value;context.fillRect(0,0,1,1);return [...context.getImageData(0,0,1,1).data];};
    const luminance=rgb=>rgb.slice(0,3).map(channel=>{const value=channel/255;return value<=.04045?value/12.92:((value+.055)/1.055)**2.4;}).reduce((total,value,index)=>total+value*[.2126,.7152,.0722][index],0);
    const foreground=rgba(primary.color), background=rgba(primary.backgroundImage==='none'?primary.backgroundColor:root.getPropertyValue('--primary').trim());
    const luminances=[luminance(foreground),luminance(background)].sort((a,b)=>b-a);
    return {colorScheme:root.colorScheme,backdropFilter:card.backdropFilter,surfaceAlpha:rgba(card.backgroundColor)[3]/255,primaryOpaque:foreground[3]===255&&background[3]===255,primaryContrast:(luminances[0]+.05)/(luminances[1]+.05)};
  })()`);
  const glassThemeReady=theme.colorScheme.split(/\s+/).includes('light') && /blur\([1-9]/.test(theme.backdropFilter) && theme.surfaceAlpha>0 && theme.surfaceAlpha<1 && theme.primaryOpaque && theme.primaryContrast>=4.5;
  checks.push({name:'light glass surfaces retain readable primary button contrast',passed:glassThemeReady});
  if (!glassThemeReady) throw new Error(`Glass theme failed readability or surface checks: ${JSON.stringify(theme)}`);
  await capture('01-start');
  const fallbackCSS=await win.webContents.insertCSS('*,*::before,*::after{backdrop-filter:none!important;-webkit-backdrop-filter:none!important;}');
  try {
    win.setSize(840,640); await settle();
    await check('general scan controls remain visible and fit without backdrop blur', `getComputedStyle(document.getElementById('investigation-form')).backdropFilter==='none' && document.documentElement.scrollWidth<=innerWidth && ['general-mode','targeted-mode','investigate-button'].every(id=>{const element=document.getElementById(id),rect=element.getBoundingClientRect();return rect.width>0&&rect.height>0&&rect.left>=0&&rect.right<=innerWidth&&rect.top>=0&&rect.bottom<=innerHeight&&!element.disabled;})`);
    await capture('13-glass-fallback');
  } finally {
    await win.webContents.removeInsertedCSS(fallbackCSS);
    win.setSize(1400,980); await settle();
  }
  console.log('Checking one-button general scan against a rejecting fixture (the following IPC error is expected).');
  await click('#investigate-button');
  const generalRequest=investigationRequests[0];
  const generalReady=investigationRequests.length===1 && generalRequest.mode==='general' && generalRequest.problemDescription==='' && generalRequest.hours===24 && !generalRequest.incidentTime && !generalRequest.categories && selectModules(generalRequest).categories.length===4;
  checks.push({name:'one button submits a general scan of all four sources',passed:generalReady});
  if (!generalReady) throw new Error('The default scan required description or did not select every source.');
  await click('#demo-button');
  await check('sample starts unsaved', `document.getElementById('save-status').textContent.includes('Not saved') && !document.getElementById('investigation-result').hidden`);
  await capture('02-findings');
  await click('[data-view=health]');
  await check('sample hardware is labeled and shows capacity separate from charge', `document.querySelector('.sample-banner').textContent.includes('SAMPLE DATA') && document.querySelector('.battery-reading').textContent.includes('65%') && document.getElementById('health-content').textContent.includes('39.0 Wh') && document.getElementById('health-content').textContent.includes('468')`);
  await check('each summary card and hardware reading has a decorative icon', `document.querySelectorAll('.health-metric .hardware-mark svg').length===4 && document.querySelectorAll('.hardware-values .reading-label svg').length===7 && [...document.querySelectorAll('.hardware-mark svg')].every(el=>el.getAttribute('aria-hidden')==='true')`);
  await capture('12-health-dark');
  await run(`document.getElementById('theme-select').value='light';document.getElementById('theme-select').dispatchEvent(new Event('change'))`);
  await capture('13-health-light');
  await run(`document.getElementById('theme-select').value='dark';document.getElementById('theme-select').dispatchEvent(new Event('change'))`);
  await click('[data-view=investigation]');
  await click('[data-view=evidence]'); await click('.evidence-row[data-event]');
  await check('event close button stays below native window controls',closeButtonAccessible);
  await capture('16-event-close-desktop');
  await click('#close-detail');
  await check('event close returns to original evidence',`!document.getElementById('detail-dialog').open && !document.getElementById('evidence-view').hidden`);
  win.setSize(840,640); await click('.evidence-row[data-event]');
  await check('event close stays accessible in a compact window',closeButtonAccessible);
  await capture('17-event-close-840');
  win.webContents.setZoomFactor(1.25); await settle();
  await check('event close stays accessible at increased zoom',closeButtonAccessible);
  win.webContents.setZoomFactor(1); win.setSize(1400,980); await click('#close-detail');
  await click('[data-view=investigation]');
  await click('#new-button');
  await check('replacing dirty evidence asks to save', `document.getElementById('confirm-dialog').open`);
  await click('#confirm-cancel');
  await check('Keep editing retains current evidence', `!document.getElementById('confirm-dialog').open && !document.getElementById('investigation-result').hidden`);
  console.log('Checking a simulated save failure (the following IPC error is expected).');
  failNextSave = true;
  await click('#new-button'); await click('#confirm-save');
  await check('failed save preserves evidence and unsaved status', `!document.getElementById('investigation-result').hidden && document.getElementById('save-status').textContent.includes('Not saved') && document.getElementById('notice').textContent.includes('Simulated save failure')`);
  await click('#new-button'); await click('#confirm-save');
  await check('Save and continue opens a new investigation', `!document.getElementById('investigation-form').hidden && document.getElementById('investigation-result').hidden`);
  if (saved.length !== 1) throw new Error('Expected exactly one saved fixture.');
  await click('[data-view=history]'); await capture('12-saved-investigations'); await click('[data-saved]');
  await check('saved evidence reopens without unsaved changes', `document.getElementById('save-button').disabled && document.getElementById('save-status').textContent.startsWith('Saved')`);
  await click('[data-view=evidence]');
  await check('Original evidence navigation shows the events behind a saved investigation', `!document.getElementById('evidence-view').hidden && document.querySelectorAll('#evidence-list .evidence-row').length>0`);
  await capture('14-original-evidence');
  await click('[data-view=investigation]');
  await check('returning from Original evidence preserves the saved investigation', `document.getElementById('evidence-view').hidden && !document.getElementById('investigation-result').hidden && document.getElementById('save-button').disabled && document.getElementById('save-status').textContent.startsWith('Saved')`);
  await click('.finding-card[data-finding]');
  await check('readable fields are shown with raw evidence collapsed', `document.querySelectorAll('#detail-content .detail-fields dt').length > 2 && [...document.querySelectorAll('#detail-content details')].every(detail=>!detail.open)`);
  await run(`document.querySelector('#detail-content .detail-section').open=true;document.getElementById('detail-dialog').scrollTop=300`);
  await check('finding close stays accessible after scrolling the drawer',closeButtonAccessible);
  await run(`document.querySelector('#detail-content .detail-section').open=false;document.getElementById('detail-dialog').scrollTop=0`);
  await capture('03-evidence-details');
  await run(`document.querySelector('#detail-content [data-step="0"]').click()`);
  await check('pending note prevents rerun', `document.getElementById('rerun-button').disabled`);
  await settle();
  await check('updated note marks evidence unsaved', `document.querySelector('#detail-content [data-step="0"]').checked && document.getElementById('save-status').textContent.includes('Not saved')`);
  await click('#close-detail'); await click('#new-button'); await click('#confirm-save');
  await click('[data-view=history]'); await click('[data-saved]'); await click('.finding-card[data-finding]');
  await check('saved manual note survives reopening', `document.querySelector('#detail-content [data-step="0"]').checked`);
  await click('#close-detail'); await click('#export-button');
  await check('sharing summary omits raw XML and private DNS identity', `!document.getElementById('share-preview').textContent.includes('Sample XML') && !document.getElementById('share-preview').textContent.includes('sample.example')`);
  await click('#redact-usernames');
  await check('redaction selection updates the sharing preview', `document.getElementById('share-preview').textContent.includes('sample.example')`);
  await click('#redact-usernames');
  await run(`document.getElementById('export-format').value='full';document.getElementById('export-format').dispatchEvent(new Event('change',{bubbles:true}))`);
  await check('full export shows raw evidence and identifies unredacted content', `document.getElementById('share-options').hidden && document.getElementById('share-preview').textContent.includes('Sample XML') && document.getElementById('share-help').textContent.includes('unredacted')`);
  await run(`document.getElementById('export-format').value='summary';document.getElementById('export-format').dispatchEvent(new Event('change',{bubbles:true}))`);
  await capture('04-sharing-preview');
  const expectedExport = await run(`document.getElementById('share-preview').textContent`);
  await click('#confirm-export');
  if (exportedReports.length !== 1 || exportedReports[0].text !== expectedExport) throw new Error('The exported report did not exactly match its preview.');
  checks.push({name:'export saves exactly the reviewed preview', passed:true});
  await click('#rerun-button');
  await check('rerun opens Changes and retains the earlier run', `document.getElementById('tab-changes').getAttribute('aria-selected')==='true' && document.querySelectorAll('[data-run]').length===1`);
  await check('Changes shows comparison without the next-check panel', `document.getElementById('summary').hidden && !document.getElementById('result-changes').hidden`);
  await check('What changed shows BIOS, Windows, DNS and storage snapshot differences', `document.querySelector('.changes-table').textContent.includes('BIOS version') && document.querySelector('.changes-table').textContent.includes('Windows build') && document.querySelector('.changes-table').textContent.includes('DNS servers') && document.querySelector('.changes-table').textContent.includes('free space')`);
  await scrollToTabs(); await capture('05-run-comparison');
  await run(`document.querySelector('.prior-runs').open=true`); await click('[data-run]');
  await check('previous run contains its original events', `document.getElementById('detail-content').textContent.includes('PREVIOUS RUN') && document.getElementById('detail-content').textContent.includes('All original events')`);
  await click('#close-detail'); await click('[data-result-tab=timeline]');
  await check('Timeline shows events without the next-check panel', `document.getElementById('summary').hidden && !document.getElementById('result-timeline').hidden`);
  await scrollToTabs(); await capture('06-timeline');
  await check('timeline shows exact event times', `document.querySelectorAll('.timeline-row').length>0 && document.querySelector('.timeline-time').textContent.split(':').length>=3`);
  await click('[data-result-tab=overview]'); await run(`window.scrollTo({top:0,behavior:'instant'})`);
  await check('Findings restores the recommended next check', `!document.getElementById('summary').hidden`);
  const desktop = await layout();
  win.setSize(1000, 760); await capture('07-findings-1000'); const compact = await layout();
  win.setSize(840, 640); await capture('08-findings-840'); const small = await layout();
  await click('[data-view=health]');
  await check('health fits a compact window without horizontal overflow', `document.documentElement.scrollWidth<=innerWidth && document.getElementById('health-content').textContent.includes('Battery')`);
  await capture('14-health-840');
  await click('[data-health-changes]');
  await check('health links to What changed without losing the investigation', `!document.getElementById('investigation-view').hidden && document.getElementById('tab-changes').getAttribute('aria-selected')==='true' && document.querySelectorAll('[data-run]').length===1`);
  await check('snapshot change table fits a compact window', `document.documentElement.scrollWidth<=innerWidth`);
  await capture('15-changes-840');
  const noOverflow = [desktop, compact, small].every(size => size.scrollWidth <= size.width);
  checks.push({name:'no horizontal overflow at 1400, 1000 or 840 window widths', passed:noOverflow});
  if (!noOverflow) throw new Error('The workspace overflowed horizontally.');
  await click('#new-button'); await click('#confirm-discard');
  await check('Continue without saving returns to the form', `!document.getElementById('investigation-form').hidden && document.getElementById('investigation-result').hidden`);
  await check('new investigation resets to a ready general scan', `document.getElementById('general-mode').getAttribute('aria-pressed')==='true' && document.getElementById('problem-fields').hidden && document.getElementById('hours').value==='24' && document.querySelectorAll('.module-options input:checked').length===4`);
  await check('primary general scan button is visible without scrolling in a compact window', `document.getElementById('investigate-button').getBoundingClientRect().bottom<=innerHeight && document.getElementById('investigate-button').getBoundingClientRect().top>=0`);
  await capture('10-general-840');
  win.setSize(1400,980);
  await click('#targeted-mode');
  await check('Specific problem shows description and timing controls', `!document.getElementById('problem-fields').hidden && !document.getElementById('problem').disabled && document.getElementById('problem').required && !document.getElementById('time-mode-control').hidden && document.getElementById('investigate-label').textContent==='Investigate problem'`);
  await capture('09-specific-problem');
  const expectedIncident = await run(`(() => {
    document.getElementById('time-mode').value='incident';
    document.getElementById('time-mode').dispatchEvent(new Event('change',{bubbles:true}));
    const past=new Date(Date.now()-2*3600000);
    document.getElementById('incident-time').value=new Date(past.getTime()-past.getTimezoneOffset()*60000).toISOString().slice(0,16);
    document.getElementById('problem').value='Outlook crashes when opening an attachment.';
    document.getElementById('problem').dispatchEvent(new Event('input',{bubbles:true}));
    document.querySelectorAll('.module-options input').forEach(input=>{
      input.checked=['applications','system'].includes(input.value);
      input.dispatchEvent(new Event('change',{bubbles:true}));
    });
    return {time:new Date(document.getElementById('incident-time').value).toISOString(),hours:Number(document.getElementById('hours').value)};
  })()`);
  await check('specific-time mode shows incident input and hides lookback', `!document.getElementById('incident-control').hidden && document.getElementById('lookback-control').hidden && !document.getElementById('time-help').hidden`);
  console.log('Checking incident submission against a rejecting fixture (the following IPC error is expected).');
  await run(`document.getElementById('investigation-form').requestSubmit()`); await settle();
  const request = investigationRequests[1];
  const validIncidentRequest = investigationRequests.length === 2 && request.incidentTime === expectedIncident.time
    && request.incidentWindowMinutes === 30 && request.mode === 'targeted' && request.hours === expectedIncident.hours
    && request.problemDescription === 'Outlook crashes when opening an attachment.'
    && JSON.stringify(request.categories) === JSON.stringify(['applications','system']);
  checks.push({name:'incident request preserves ISO time, 30-minute radius, symptom and chosen sources', passed:validIncidentRequest});
  if (!validIncidentRequest) throw new Error('Specific-time submission did not preserve its form values.');
  await check('collector error retains the incident form and entered symptom', `!document.getElementById('investigation-form').hidden && !document.getElementById('investigate-button').disabled && document.getElementById('problem').value==='Outlook crashes when opening an attachment.' && document.getElementById('notice').textContent.includes('Live collection is unavailable')`);
  await run(`(() => {
    const future=new Date(Date.now()+3600000);
    document.getElementById('incident-time').value=new Date(future.getTime()-future.getTimezoneOffset()*60000).toISOString().slice(0,16);
    document.getElementById('investigation-form').requestSubmit();
  })()`); await settle();
  await check('future incident time displays a validation message', `!document.getElementById('notice').hidden && document.getElementById('notice').textContent.includes('Choose a problem time in the past')`);
  const rejectedBeforeCollection = investigationRequests.length === 2;
  checks.push({name:'future incident time never reaches the collector fixture', passed:rejectedBeforeCollection});
  if (!rejectedBeforeCollection) throw new Error('A future incident time reached the collector fixture.');
  await click('#general-mode');
  await check('switching to general disables hidden requirements and restores all sources', `document.getElementById('problem-fields').hidden && document.getElementById('problem').disabled && !document.getElementById('problem').required && !document.getElementById('incident-time').required && document.getElementById('incident-control').hidden && !document.getElementById('lookback-control').hidden && document.querySelectorAll('.module-options input:checked').length===4`);
  await click('#investigate-button');
  const cleanGeneral=investigationRequests.at(-1);
  const noStaleFilters=investigationRequests.length===3 && cleanGeneral.mode==='general' && cleanGeneral.problemDescription==='' && !cleanGeneral.incidentTime && !cleanGeneral.incidentWindowMinutes && !cleanGeneral.categories && selectModules(cleanGeneral).categories.length===4;
  checks.push({name:'general scan ignores stale symptom, future incident time and custom targeted sources',passed:noStaleFilters});
  if (!noStaleFilters) throw new Error('Specific-problem fields leaked into the general scan.');
  await click('#targeted-mode');
  await check('switching back preserves the specific problem draft', `document.getElementById('problem').value==='Outlook crashes when opening an attachment.' && !document.getElementById('problem-fields').hidden && document.getElementById('problem').required`);
<<<<<<< HEAD
  await click('[data-view=health]');
  await click('[data-health-sample]');
  await check('health sample can be explored from an empty dashboard', `!document.getElementById('health-view').hidden && document.querySelector('.sample-banner') && !document.getElementById('health-save').disabled`);
  await click('#health-save');
  await check('health readings can be saved from the dashboard', `document.getElementById('health-save').disabled && document.getElementById('health-save').textContent==='Saved'`);
  const requestsBeforeHealthRefresh=investigationRequests.length;
  await click('#health-refresh');
  await check('sample health refresh retains a baseline and never collects from the PC', `!document.getElementById('health-view').hidden && document.getElementById('health-refresh-label').textContent==='Check sample again' && document.querySelectorAll('[data-run]').length===1`);
  if (investigationRequests.length!==requestsBeforeHealthRefresh) throw new Error('Sample health refresh requested live collection.');
  await click('#health-refresh');
  await check('refreshing unsaved health asks to preserve the current readings', `document.getElementById('confirm-dialog').open`);
  await click('#confirm-cancel');
  await check('cancelling replacement retains the health dashboard', `!document.getElementById('confirm-dialog').open && !document.getElementById('health-view').hidden && document.querySelectorAll('[data-run]').length===1`);
  await click('[data-view=performance]');
  await check('Performance navigation opens the dedicated slow-PC workflow',`!document.getElementById('performance-view').hidden && document.querySelector('#performance-view h1').textContent==='Why is this PC slow?' && document.getElementById('performance-run-label').textContent==='Run Performance Check'`);
  await run(`document.getElementById('performance-run').click()`);
  await check('performance collection exposes real progress and cancellation',`!document.getElementById('performance-progress').hidden && !document.getElementById('performance-cancel').hidden && document.getElementById('performance-run').disabled`);
  await new Promise(resolve=>setTimeout(resolve,350));
  await check('performance findings rank investigation needs before attention',`document.querySelector('.performance-card').classList.contains('status-investigate') && document.querySelectorAll('.performance-card').length===10 && document.getElementById('performance-results').textContent.includes('not the overall condition')`);
  await capture('18-performance-dark');
  await click('[data-perf-action="temp.preview"]');
  await check('cleanup opens a preview with explicit file and policy information',`document.getElementById('cleanup-dialog').open && document.getElementById('cleanup-preview-content').textContent.includes('example.tmp') && document.getElementById('cleanup-preview-content').textContent.includes('confirmation')`);
  await capture('19-cleanup-preview');
  await click('#cleanup-cancel');
  if(cleanupExecutions!==0)throw new Error('Cancelling a preview ran cleanup.');
  await click('[data-perf-action="temp.preview"]');await click('#performance-confirm-cleanup');
  await check('declining the native confirmation leaves files unchanged',`document.getElementById('performance-outcome').textContent.includes('cancelled')`);
  if(cleanupExecutions!==0)throw new Error('Cleanup bypassed native confirmation.');
  cleanupApproved=true;
  await click('[data-perf-action="temp.preview"]');await click('#performance-confirm-cleanup');
  await check('approved cleanup displays verified deletion and skipped-file outcomes',`document.getElementById('performance-outcome').textContent.includes('Deleted 1 file') && document.getElementById('performance-outcome').textContent.includes('concurrent activity')`);
  if(cleanupExecutions!==1)throw new Error('Expected one confirmed fixture cleanup.');
  await click('#performance-save');
  await check('performance checks save independently of investigations',`document.getElementById('performance-save-state').textContent==='Saved on this PC'`);
  await click('#performance-run');await new Promise(resolve=>setTimeout(resolve,350));
  await check('Check Again retains and qualifies before/after readings',`document.getElementById('performance-results').textContent.includes('Compared with') && document.getElementById('performance-results').textContent.includes('different workload')`);
  await click('#performance-export');
  await check('performance export reuses the preview and redacts device/user identities',`document.getElementById('share-preview').textContent.includes('Performance check') && !document.getElementById('share-preview').textContent.includes('PERF-SAMPLE') && !document.getElementById('share-preview').textContent.includes('sample-user')`);
  await click('#cancel-share');await click('#performance-save');await click('[data-view=history]');await click('[data-performance-saved]');
  await check('saved performance evidence reopens with action history and comparisons',`!document.getElementById('performance-view').hidden && document.getElementById('performance-results').textContent.includes('temp.clean') && document.getElementById('performance-results').textContent.includes('Compared with')`);
  await run(`document.getElementById('theme-select').value='light';document.getElementById('theme-select').dispatchEvent(new Event('change'))`);
  await capture('20-performance-light');
  win.setSize(840,640);await settle();
  await check('performance cards fit the compact layout',`document.documentElement.scrollWidth<=innerWidth`);
  await capture('21-performance-840');
=======
  const {collectInvestigation} = await import(pathToFileURL(path.join(root,'lib/collect-investigation.mjs')).href);
  nextInvestigation = await collectInvestigation(root,{mode:'general',problemDescription:'',hours:24},{runner:async () => {throw Object.assign(new Error('Blocked by application control'),{win32Code:1260});}});
  await click('#general-mode'); await click('#investigate-button');
  await check('failed scan leads with collection failure and cannot assess device health', `document.getElementById('result-status').textContent==='Collection failed' && document.getElementById('summary').textContent.includes('Collection needs attention') && document.getElementById('summary').textContent.includes('Device health cannot be assessed') && document.getElementById('findings').textContent.includes('No diagnostic evidence was collected')`);
  await check('failed scan exposes specific native collection errors', `document.getElementById('sources').textContent.includes('Windows security policy blocked') && !document.getElementById('sources').textContent.includes('PowerShell policy')`);
  await capture('11-failed-collection');
  await click('[data-collection]');
  await check('failed scan action opens source errors without exposing technical details', `document.querySelector('.diagnostics').open && document.querySelector('#sources > details').open && !document.querySelector('#sources > details details').open`);
>>>>>>> daa68f8c5c39f94a6385a364cd8b40dc24841fee
  if (rendererErrors.length) throw new Error(`Renderer errors: ${rendererErrors.join('; ')}`);
  const result = {checks, rendererErrors, theme, desktop, compact, small, savedCount:saved.length, exportCount:exportedReports.length};
  await fs.writeFile(path.join(output, 'qa-result.json'), JSON.stringify(result, null, 2));
  console.log(`UI smoke checks passed (${checks.length}). Screenshots: ${output}`);
  win.destroy(); app.quit();
}
app.whenReady().then(start).catch(async error => {
  await fs.mkdir(output, {recursive:true});
  await fs.writeFile(path.join(output, 'qa-result.json'), JSON.stringify({checks, rendererErrors, failure:error.stack}, null, 2));
  console.error(error.stack);
  if (win && !win.isDestroyed()) win.destroy();
  app.exit(1);
});
