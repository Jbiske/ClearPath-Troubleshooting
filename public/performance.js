import {resources} from './workbench.js';
import { icon } from './icons.js';
import { PERFORMANCE_STATUSES } from '../lib/performance-analysis.mjs';
import { mountTrends, samplePeriod, trendPanel } from './performance-trends.js';
const esc=value=>String(value ?? '').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const bytes=value=>typeof value==='number'&&Number.isFinite(value)?`${(value/1048576).toFixed(1)} MB`:'Unavailable';
const date=value=>new Date(value).toLocaleString(undefined,{dateStyle:'medium',timeStyle:'short'});
const actionNames={'temp.preview':'Review cleanup','startup.open':'Open Startup Apps','updates.open':'Open Windows Update','task-manager.open':'Open Task Manager','restart.guide':'Restart checklist'};
const skippedText=value=>Object.entries(value || {}).map(([key,count])=>`${key.charAt(0).toUpperCase()+key.slice(1)}: ${count}`).join(' · ') || 'None reported';
const symbols={cpu:'cpu',memory:'memory',capacity:'drive',activity:'pulse',restart:'repeat',updates:'update',health:'shield',uptime:'clock',temp:'folder',startup:'app'};
export function initPerformance({api,onBusyChange,openExport,navigate,confirmReplace,notice}) {
  const $=id=>document.getElementById(id); let session,history=[],busy=false,externalBusy=false,dirty=false,preview;
  $('performance-run').insertAdjacentHTML('beforebegin',`<label class="performance-preset">Sample duration
    <select id="performance-preset"><option value="quick">Quick · 5 s</option>
      <option value="standard">Standard · 30 s</option><option value="extended">Extended · 60 s</option>
    </select></label>`);
  function controls() {
    $('performance-run').disabled=busy || externalBusy || !api;
    $('performance-preset').disabled=busy || externalBusy || !api;
    if($('performance-symptom')) $('performance-symptom').disabled=busy || externalBusy || !api;
    $('performance-run-label').textContent=session?'Check Again':'Run Performance Check';
    $('performance-save').disabled=busy || externalBusy || !session || !dirty;
    $('performance-save').textContent=dirty?'Save':'Saved';
    $('performance-save').hidden=$('performance-export').hidden=!session;
    $('performance-export').disabled=busy || externalBusy;
    $('performance-cancel').hidden=!busy || $('performance-progress').hidden;
    document.querySelectorAll('[data-perf-action],#performance-confirm-cleanup').forEach(button=>button.disabled=busy || externalBusy || button.id==='performance-confirm-cleanup' && !preview?.files?.length);
    $('performance-save-state').textContent=session?dirty?'Not saved on this PC':'Saved on this PC':'';
  }
  async function task(work,progress=true) {
    if(busy || externalBusy)return;
    busy=true;notice('');onBusyChange(true);$('performance-progress').hidden=!progress;$('performance-stage').textContent='Preparing the performance check…';controls();
    try {await work();} catch(error){notice(error.message,true);} finally {busy=false;onBusyChange(false);$('performance-progress').hidden=true;controls();}
  }
  const rawReadings=s=>JSON.stringify({...s,runs:undefined,diagnostics:undefined,comparison:undefined},null,2);
  function recordSymptom(symptom) {
    task(async()=>{
      try {
        session=await api.recordPerformanceSymptom({sessionId:session.id,symptom});
        dirty=true;
        $('performance-raw').textContent=rawReadings(session);
      } finally {
        $('performance-symptom').value=session.symptom ?? 'unknown';
      }
    },false);
  }
  function processChanges(s) {
    const rows=s.memory?.processChanges || [];
    if(!s.preset && !rows.length) return '';
    const errors=(s.cpu?.processErrors || []).map(error=>esc(error)).join(' ');
    return `<h3>Largest working-set changes</h3>
      <p class="muted">${esc(s.cpu?.matchedProcesses ?? 0)} process identities matched by PID and start time. ${s.cpu?.processCapped?'Process limit reached. ':''}${errors}</p>
      ${rows.length?`<div class="table-scroll"><table class="changes-table"><thead><tr><th>Process</th><th>PID</th><th>Start</th><th>End</th><th>Change</th><th>Mean CPU</th></tr></thead>
        <tbody>${rows.map(row=>`<tr><th scope="row">${esc(row.name)}</th><td>${esc(row.pid)}</td><td>${bytes(row.beforeBytes)}</td><td>${bytes(row.afterBytes)}</td>
          <td>${row.deltaBytes>0?'+':''}${bytes(row.deltaBytes)}</td><td>${esc(row.percent)}%</td></tr>`).join('')}</tbody></table></div>`:
          '<p class="muted">No comparable process readings.</p>'}
      <p class="muted">Working sets include shared pages. A change alone cannot establish a memory leak.</p>`;
  }
  function processTable(items,key,label) {
    return items?.length?`<div class="table-scroll"><table class="changes-table"><thead><tr><th>Process</th><th>PID</th><th>${label}</th></tr></thead><tbody>${items.slice(0,5).map(item=>`<tr><th scope="row">${esc(item.name)}</th><td>${esc(item.pid)}</td><td>${key==='percent'?`${esc(item.percent)}%`:bytes(item[key])}</td></tr>`).join('')}</tbody></table></div>`:'<p class="muted">Process counters were unavailable or processes exited during the sample.</p>';
  }
  function render() {
    $('performance-outcome').hidden=true;
    if(!session){$('performance-results').innerHTML='<div class="performance-empty"><span class="empty-symbol">'+icon('pulse')+'</span><h2>Start with an observation.</h2><p>Sample common bottlenecks, review the evidence, and choose the next check. Your existing investigations stay available.</p></div>';controls();return;}
    const s=session;
    const summary=`<section class="performance-summary"><span class="eyebrow">${s.cancelled?'Partial observation':'Performance observation'} · ${esc(samplePeriod(s))}</span><h2>${esc(s.summary)}</h2><p>${esc(s.device?.os || 'Windows')} · Collected ${esc(new Date(s.collectedAt).toLocaleString())}</p><p class="muted">Healthy describes an observed component reading within these rules, not the overall condition of this PC.</p></section>`;
    const renderCard=d=>`<article class="performance-card status-${d.status}"><div class="performance-card-heading"><span class="hardware-mark mark-${d.id==='memory'?'memory':d.id==='capacity'||d.id==='activity'?'drive':d.id==='restart'?'pulse':'battery'}">${icon(symbols[d.id])}</span><div><h2>${esc(d.name)}</h2><strong>${esc(d.reading)}</strong></div><span class="performance-status ${d.status}">${esc(PERFORMANCE_STATUSES[d.status])}</span></div><p>${esc(d.explanation)}</p>${d.id==='cpu'||d.id==='memory'?`<details class="performance-processes"><summary>Top processes by ${d.id==='cpu'?'CPU':'working set'}</summary>${d.id==='cpu'?processTable(s.cpu?.topProcesses,'percent','CPU'):processTable(s.memory?.topProcesses,'workingSetBytes','Working set')}</details>`:''}${d.id==='uptime' && s.uptime?.lastBootTime?`<p class="muted">Last kernel boot: ${esc(date(s.uptime.lastBootTime))}</p>`:''}<div class="performance-next"><span>Next check</span><p>${esc(d.nextCheck)}</p>${d.action?`<button class="button secondary" data-perf-action="${d.action}">${actionNames[d.action]}</button>`:''}</div></article>`;
    const priority=s.diagnostics.filter(d=>['investigate','attention'].includes(d.status));
    const leading=priority.length?priority:s.diagnostics.slice(0,3),other=s.diagnostics.filter(d=>!leading.includes(d));
    const cards=leading.map(renderCard).join('')+(other.length?`<details class="performance-other"><summary>Other checked areas (${other.length})</summary><div class="performance-cards">${other.map(renderCard).join('')}</div></details>`:'');
    const comparison=s.comparison?.available?`<section class="device-changes"><span class="eyebrow">Follow-up measurements</span><h2>Compared with ${esc(date(s.comparison.collectedAt))}</h2><p class="muted">${esc(s.comparison.reason)}</p><div class="table-scroll"><table class="changes-table"><thead><tr><th>Reading</th><th>Previous</th><th>Current</th></tr></thead><tbody>${s.comparison.readings.map(r=>`<tr><th scope="row">${esc(r.name)}</th><td>${r.before===null?'Unavailable':`${Number(r.before.toFixed(1))} ${esc(r.unit)}`}</td><td>${r.after===null?'Unavailable':`${Number(r.after.toFixed(1))} ${esc(r.unit)}`}</td></tr>`).join('')}</tbody></table></div></section>`:`<p class="performance-scope">${esc(s.comparison?.reason)}</p>`;
    const details=`<details class="performance-evidence"><summary>Processes, startup entries & original measurements</summary><div class="health-grid"><section class="health-panel"><h2>Top processes by CPU</h2>${processTable(s.cpu?.topProcesses,'percent','CPU')}<p class="muted">Normalized to total machine capacity. ${s.cpu?.skippedProcesses || 0} inaccessible or exited process readings were skipped.</p></section><section class="health-panel"><h2>Top processes by working set</h2>${processTable(s.memory?.topProcesses,'workingSetBytes','Working set')}<p class="muted">Available RAM: ${bytes(s.memory?.availableBytes)}. Pages/sec: ${s.memory?.pagesPerSecond?.toFixed(1) ?? 'Unavailable'}. Paging is supporting context.</p></section></div>${processChanges(s)}<h3>Common startup entries</h3>${s.startup?.entries?.length?`<ul>${s.startup.entries.map(entry=>`<li><strong>${esc(entry.name)}</strong> — ${esc(entry.state)} · ${esc(entry.source)} · Impact: ${esc(entry.impact)}</li>`).join('')}</ul>`:'<p>No readable entries in the selected sources.</p>'}<h3>Collection limits</h3><ul>${(s.conditions || []).map(item=>`<li>${esc(item)}</li>`).join('')}<li>Temporary files: ${s.temp?.inspected || 0} items inspected; ${s.temp?.capped?'bounded scan limit reached':'no scan limit reached'}. Exclusions: ${esc(JSON.stringify(s.temp?.skipped || {}))}.</li></ul><details><summary>Original measurements and configured thresholds</summary><pre id="performance-raw">${esc(rawReadings(s))}</pre></details></details>`;
    const actions=`<section class="performance-actions"><h2>Actions & outcomes</h2>${s.actions.length?s.actions.slice(-10).reverse().map(action=>`<details><summary>${esc(action.operation)} · ${esc(date(action.at))}</summary><pre>${esc(JSON.stringify(action.outcome,null,2))}</pre></details>`).join(''):'<p class="muted">No corrective actions have been attempted. Opening Windows tools does not change configuration.</p>'}</section>`;
    $('performance-results').innerHTML=summary+`<div class="panel resource-strip-wrap">${resources(s)}</div>`+trendPanel+
      `<div class="performance-cards">${cards}</div>`+comparison+details+actions;
    mountTrends(s,recordSymptom);
    controls();
  }
  async function save() {history=await api.savePerformance(session.id);dirty=false;renderHistory();controls();}
  function renderHistory() {$('performance-history').innerHTML=history.length?history.map(item=>`<button class="history-card" data-performance-saved="${esc(item.id)}"><strong>Performance check · ${esc(item.device?.name || 'Windows PC')}</strong><p>${esc(date(item.collectedAt))} · ${esc(samplePeriod(item))} · Symptom ${esc(item.symptom ?? 'unknown')} · ${item.runs?.length || 0} earlier observation(s)</p></button>`).join(''):'<p class="empty-state">No saved performance checks yet.</p>';}
  async function action(operation) {
    await task(async()=>{
      const response=await api.performanceAction({operation,sessionId:session.id});session=response.session;
      if(operation==='temp.preview') {
        preview=response.result;
        $('cleanup-preview-content').innerHTML=`<p><strong>${preview.files?.length || 0} eligible file(s) · ${bytes(preview.eligibleBytes)}</strong></p><p class="muted">Only allowlisted current-user Temp files older than ${preview.minimumAgeDays || 7} days. A Windows confirmation is required before permanent deletion. Every file is checked again.</p>${preview.error?`<p class="coverage-error">${esc(preview.error)}</p>`:''}<p class="muted">Skipped/excluded: ${esc(skippedText(preview.skipped))}${preview.capped?' · Preview limit reached; only listed files are eligible.':''}</p><div class="cleanup-files">${preview.files?.length?`<ul>${preview.files.map(file=>`<li><span>${esc(file.path)}</span><span>${bytes(file.size)}</span></li>`).join('')}</ul>`:'<p>No eligible files to clean. No files will be deleted.</p>'}</div>`;
        $('cleanup-dialog').showModal();
      } else {dirty=true;render();if(operation==='restart.guide'){$('performance-guide-content').innerHTML=`<ol>${response.result.checklist.map(item=>`<li>${esc(item)}</li>`).join('')}</ol>`;$('performance-guide-dialog').showModal();}else if(response.result.status==='failed')notice(response.result.message,true);}
    });
  }
  $('performance-run').onclick=()=>task(async()=>{
    const preset=$('performance-preset').value;
    session=await api.scanPerformance(session?{sessionId:session.id,preset}:{preset});
    dirty=true;preview=undefined;render();
  });
  $('performance-cancel').onclick=()=>api.cancelPerformance().catch(error=>notice(error.message,true));
  $('performance-save').onclick=()=>task(save);
  $('performance-export').onclick=()=>openExport(session);
  $('cleanup-close').onclick=$('cleanup-cancel').onclick=()=>{$('cleanup-dialog').close();preview=undefined;};
  $('performance-confirm-cleanup').onclick=()=>task(async()=>{
    const response=await api.performanceAction({operation:'temp.clean',sessionId:session.id,previewId:preview.previewId});session=response.session;dirty=true;preview=undefined;$('cleanup-dialog').close();render();
    const result=response.result;
    $('performance-outcome').textContent=result.status==='failed'?result.message:result.cancelled?`Cleanup cancelled. ${result.deletedFiles || 0} file(s) deleted before cancellation.`:`Deleted ${result.deletedFiles} file(s), ${bytes(result.deletedBytes)} verified file bytes. Skipped ${result.skippedFiles}; not attempted ${result.notAttempted}. Observed volume free-space increase: ${bytes(result.observedFreeSpaceIncrease)} (affected by concurrent activity).`;
    $('performance-outcome').hidden=false;
  });
  $('performance-guide-close').onclick=()=>$('performance-guide-dialog').close();
  document.addEventListener('click',event=>{
    const button=event.target.closest('button');if(!button || button.disabled)return;
    if(button.dataset.perfAction)action(button.dataset.perfAction);
    if(button.dataset.performanceSaved)task(async()=>{
      if(dirty){const choice=await confirmReplace();if(choice==='cancel')return;if(choice==='save')await save();}
      session=await api.openPerformance(button.dataset.performanceSaved);
      $('performance-preset').value=session.preset ?? 'quick';
      dirty=false;render();navigate('performance');
    });
  });
  api?.onPerformanceProgress(stage=>{$('performance-stage').textContent=stage;});
  api?.getPerformanceHistory().then(items=>{history=items;renderHistory();}).catch(error=>notice(error.message,true));
  render();renderHistory();
  return {getSession:()=>session,hasUnsaved:()=>dirty,setExternalBusy:value=>{externalBusy=value;controls();},renderHistory};
}
