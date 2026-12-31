import {initGuided,inspectorGuide,caseActivity,activityMarkup} from './guided.js';
import {initDiagnostics} from './diagnostics.js';
import {PROFILES,CASE_STATUSES,caseStatusName,profileById} from '../lib/profiles.mjs';
import {overview, coverage, duration, resources, priority, signal, esc, date, names} from './workbench.js';
import {initEventLog,level} from './event-log.js';
import { icon } from './icons.js';
import { buildReport, buildShareReport } from './report.js';
import { healthMarkup, deviceChangesMarkup } from './health.js';
import { deviceHealth } from '../lib/health.mjs';
import { compareInvestigation } from '../lib/comparison.mjs';
import { initPerformance } from './performance.js';
import { buildPerformanceReport } from './performance-report.js';

const $ = id => document.getElementById(id);
const clock = value => new Date(value).toLocaleTimeString(undefined, {hour:'numeric', minute:'2-digit', second:'2-digit'});
const localInput = value => { const d = new Date(value); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0,16); };
const api = window.clearpath;
const states = {observation:'Observation','recovery-observed':'Later success recorded', 'failure-after-success':'Failed again after a success', 'no-recovery-observed':'No later success collected', context:'Background event', unknown:'Needs interpretation'};
const fields = {bugCheckCode:'Bug check code',deviceName:'Device',packageName:'Package',dependency:'Dependency',serviceState:'Service state',appName:'Application', faultingModule:'Faulting module', exceptionCode:'Exception code', updateTitle:'Update', updateRevision:'Update revision', productName:'Product', errorCode:'Error code', network:'Network', queryName:'DNS query', serviceName:'Service', reasonCode:'Reason code', rebootState:'Restart status'};
let report, saved = [], mode = 'general', manual = false, busy = false, saving = false, switching = false, liveAvailable = true;
let view = 'overview', resultTab = 'overview', planVersion = 0, timelineLimit = 60, detailId, detailRun;
let revision = 0, savedRevision = -1, savedAt, pendingNotes = 0, noteQueue = Promise.resolve(), confirmationResolve;
let performanceUI,performanceBusy=false,shareContext='investigation';
let noticeView='overview', selected, status;
const eventLog=initEventLog(()=>report);
const diagnostics=initDiagnostics({api,toast,onStatus:setStatus});
const defaultHours=$('default-hours');
defaultHours.innerHTML=$('hours').innerHTML;
try {
  const hours=localStorage.getItem('eventtrail-hours');
  if(['1','24','72','168'].includes(hours)) defaultHours.value=hours;
} catch {}
$('hours').value=defaultHours.value;
defaultHours.onchange=()=>{ try { localStorage.setItem('eventtrail-hours', defaultHours.value); } catch { toast('Could not persist this preference.'); } };
for(const item of PROFILES.slice(1)) $('profile-select').add(new Option(item.name,item.id));
$('case-filter').add(new Option('All case statuses',''));
for(const item of CASE_STATUSES) for(const id of ['case-filter','case-status']) $(id).add(new Option(item.name,item.id));
const currentProfile=()=>mode==='general'?'general':$('profile-select').value;
$('profile-select').onchange=()=>{
  manual=false;
  $('problem').required=!currentProfile();
  $('profile-help').textContent=profileById(currentProfile())?.description || '';
  updatePlan();
};
$('case-search').oninput=$('case-filter').onchange=renderHistory;
$('note-kind').onchange=()=>{ $('status-control').hidden=$('note-kind').value!=='case-status'; };
$('case-form').onsubmit=event=>{
  event.preventDefault();
  const type=$('note-kind').value;
  const text=$('case-entry').value.trim();
  if(!text) return toast('Enter a note or verification result first.');
  note({type,text,...(type==='case-status'?{status:$('case-status').value}:{})});
};
const checkboxes = [...document.querySelectorAll('.module-options input')];
document.querySelectorAll('[data-icon]').forEach(el => el.innerHTML = icon(el.dataset.icon));
const dirty = () => Boolean(report && revision !== savedRevision);
let checking=false;
const locked = () => checking || busy || saving || switching || performanceBusy;
const guided=initGuided({api,locked:()=>locked() || pendingNotes>0,lock:value=>{checking=value;updateControls();},
  update:session=>{report={...session,comparison:report.comparison};revision++;render();},annotate:note,toast});
function notify(message, error = false) { noticeView=view; $('notice').textContent = message; $('notice').hidden = !message; $('notice').classList.toggle('coverage-error', error); }
function toast(message) { $('toast').textContent = message; $('toast').hidden = false; clearTimeout(toast.timer); toast.timer = setTimeout(() => $('toast').hidden = true, 4500); }
function updateControls() {
  updateBar();guided.sync();
  for(const id of ['overview-new','overview-quick','overview-export','note-add']) $(id).disabled=locked() || pendingNotes>0;
  if(!report) $('overview-export').disabled=true;
  document.querySelectorAll('[data-sample]').forEach(button=>button.disabled=locked() || !api);
  if(!liveAvailable || !api) $('overview-quick').disabled=true;
  performanceUI?.setExternalBusy(checking || busy || saving || switching);
  document.querySelectorAll('#investigation-form button,#investigation-form input,#investigation-form textarea,#investigation-form select').forEach(el => el.disabled = locked());
  $('problem').disabled = locked() || mode !== 'targeted';
  $('investigate-button').disabled = locked() || !liveAvailable || !api;
  $('demo-button').disabled = locked() || !api;
  for (const id of ['rerun-button','export-button','new-button','clear-history']) $(id).disabled = locked() || pendingNotes > 0;
  $('save-button').disabled = locked() || !report || !dirty();
  $('health-save').disabled = locked() || !report || !dirty();
  $('health-save').textContent = saving ? 'Saving…' : report && !dirty() ? 'Saved' : 'Save';
  $('health-refresh').disabled = locked() || pendingNotes > 0 || !api || (!liveAvailable && report?.mode !== 'demo');
  $('health-refresh-label').textContent = report?.mode === 'demo' ? 'Check sample again' : report ? 'Refresh health' : 'Scan this PC';
  document.querySelectorAll('[data-health-sample]').forEach(el => el.disabled = locked());
  $('save-button').textContent = saving ? 'Saving…' : dirty() ? 'Save' : 'Saved';
  $('save-status').textContent = pendingNotes ? 'Updating notes…' : saving ? 'Saving on this PC…' : dirty() ? 'Not saved on this PC' : report ? `Saved${savedAt ? ` · ${date(savedAt)}` : ' on this PC'}` : '';
  $('save-status').classList.toggle('unsaved', dirty());
  document.querySelectorAll('#detail-content input,#review-finding').forEach(el => el.disabled = locked() || pendingNotes > 0 || Boolean(detailRun) || (el.id === 'review-finding' && report?.notes.reviewed.includes(detailId)));
}
function request() {
  const input = {mode,...(currentProfile()?{profileId:currentProfile()}:{}), problemDescription:mode === 'targeted' ? $('problem').value.trim() : '', hours:Number($('hours').value)};
  if (manual) input.categories = checkboxes.filter(c => c.checked).map(c => c.value);
  if (mode === 'targeted' && $('time-mode').value === 'incident') {
    const time = new Date($('incident-time').value);
    if (!Number.isFinite(time.getTime())) throw new Error('Choose when the problem happened.');
    if (time.getTime() > Date.now()) throw new Error('Choose a problem time in the past.');
    input.incidentTime = time.toISOString(); input.incidentWindowMinutes = 30;
  }
  return input;
}
async function updatePlan() {
  const version = ++planVersion;
  const input = {mode,...(currentProfile()?{profileId:currentProfile()}:{}), problemDescription:mode === 'targeted' ? $('problem').value.trim() : '', hours:Number($('hours').value)};
  if (manual) input.categories = checkboxes.filter(c => c.checked).map(c => c.value);
  if (!input.problemDescription && !input.profileId && mode === 'targeted') {
    $('selection-reason').textContent = 'Describe the problem to suggest sources, or select them here.';
    $('plan-label').textContent = manual ? 'Custom sources' : 'Automatic selection';
    if (!manual) checkboxes.forEach(c => c.checked = false);
    return;
  }
  if (manual && !input.categories.length) { $('selection-reason').textContent = 'Choose at least one source.'; return; }
  try {
    const plan = await api.getPlan(input); if (version !== planVersion) return;
    if (!manual) checkboxes.forEach(c => c.checked = plan.categories.includes(c.value));
    $('plan-label').textContent = plan.method === 'general' ? 'All 4 sources' : `${plan.categories.length} sources · ${plan.method === 'manual' ? 'custom' : 'suggested'}`;
    if (mode === 'general') $('general-intro').textContent = plan.method === 'manual' ? `Custom check: ${plan.categories.map(id => names[id]).join(', ')}. No description needed.` : 'Checks device health, applications, Windows Update, networking, and system events.';
    $('selection-reason').textContent = plan.reasons.map(r => `${names[r.moduleId]}: ${r.reason}`).join(' ');
  } catch (error) { if (version === planVersion) $('selection-reason').textContent = error.message; }
}
function setMode(value) {
  mode = value; manual = false; $('problem').required = mode === 'targeted' && !currentProfile();
  $('problem-fields').hidden = mode !== 'targeted'; $('general-intro').hidden = mode !== 'general';
  $('time-mode-control').hidden = mode !== 'targeted';
  $('investigate-label').textContent = mode === 'general' ? 'Scan this PC' : 'Investigate problem';
  $('investigate-button').querySelector('[data-icon]').innerHTML = icon(mode === 'general' ? 'scan' : 'search');
  $('suggest-modules').textContent = mode === 'general' ? 'Reset to all sources' : 'Reset to suggested sources';
  for (const key of ['targeted','general']) { $(`${key}-mode`).classList.toggle('active', mode === key); $(`${key}-mode`).setAttribute('aria-pressed', String(mode === key)); }
  $('mode-help').textContent = mode === 'targeted' ? 'We suggest sources from your description. You can change them here.' : 'All four sources are selected by default. You can change them here.';
  if (mode === 'general') checkboxes.forEach(c => c.checked = true);
  changeTiming(); updateControls(); updatePlan();
}
function changeTiming() {
  const incident = mode === 'targeted' && $('time-mode').value === 'incident';
  $('lookback-control').hidden = incident; $('incident-control').hidden = !incident; $('time-help').hidden = !incident;
  $('incident-time').required = incident;
  if (incident && !$('incident-time').value) $('incident-time').value = localInput(Date.now() - 15 * 60000);
}
function setBusy(value, example = false) {
  clearInterval(setBusy.timer);
  if(value) {
    setBusy.started=performance.now();
    setBusy.timer=setInterval(()=>{ $('elapsed').textContent=((performance.now()-setBusy.started)/1000).toFixed(1)+' s'; },500);
  }
  busy = value; $('scan-progress').hidden = !value;
  $('cancel-button').hidden = example; $('cancel-button').disabled = false; $('cancel-button').textContent = 'Cancel';
  updateControls();
  if (value) $('scan-progress').scrollIntoView({block:'start', behavior:'smooth'});
}
function confirmChoice({title = 'Save this investigation?', message = 'Your latest evidence and notes haven’t been saved on this PC.', destructive = false} = {}) {
  $('confirm-title').textContent = title; $('confirm-message').textContent = message;
  $('confirm-save').hidden = destructive; $('confirm-discard').textContent = destructive ? 'Clear saved investigations' : 'Continue without saving';
  $('confirm-cancel').textContent = destructive ? 'Cancel' : 'Keep editing';
  $('confirm-dialog').showModal(); $('confirm-cancel').focus();
  return new Promise(resolve => confirmationResolve = resolve);
}
function finishConfirmation(value) { $('confirm-dialog').close(); const resolve = confirmationResolve; confirmationResolve = undefined; resolve?.(value); }
async function saveCurrent() {
  if (!report || saving) return false;
  saving = true; updateControls();
  await noteQueue;
  const id = report.id, currentRevision = revision;
  try {
    saved = await api.saveInvestigation(id);
    if (report?.id === id && revision === currentRevision) { savedRevision = currentRevision; savedAt = new Date().toISOString(); }
    renderHistory(); toast('Saved on this PC.'); return true;
  } catch (error) { notify(error.message, true); return false; }
  finally { saving = false; updateControls(); }
}
async function ensureSaved() {
  await noteQueue;
  if (!dirty()) return true;
  const choice = await confirmChoice();
  return choice === 'discard' || (choice === 'save' && await saveCurrent());
}
async function replaceCurrent(work) {
  if (locked() || pendingNotes) return;
  switching = true; updateControls();
  try { if (await ensureSaved()) await work(); }
  catch (error) { notify(error.message, true); }
  finally { switching = false; updateControls(); }
}
async function collect(input, example = false) {
  if (busy) return;
  if (input.mode === 'targeted' && !input.problemDescription && !input.profileId) return notify('Describe the problem before investigating.', true);
  if (input.categories && !input.categories.length) return notify('Choose at least one source.', true);
  $('notice').hidden = true; setBusy(true, example); $('module-progress').textContent = example ? 'Loading illustrative evidence…' : 'Preparing sources…';
  try {
    const data = await (example ? api.getDemo(input) : api.investigate(input)); setReport(data);
    if (data.status === 'cancelled') notify('Cancelled. Evidence from completed sources is available.');
    else if (data.status === 'failed') notify('Collection failed. Open Collection details for the reported errors, then try again.', true);
    else if (data.status === 'partial') notify('Some evidence is missing. Check collection details before ruling out a cause.', true);
    else if (example) toast('Sample investigation. No device logs were read.');
  } catch (error) { notify(error.message, true); }
  finally { setBusy(false, example); }
}
function setReport(data, fromSaved = false) {
  data = {...data, comparison:compareInvestigation(data)};
  report = data; revision++; savedRevision = fromSaved ? revision : -1; savedAt = fromSaved ? data.updatedAt : undefined;
  selected=undefined; eventLog.reset(); $('case-entry').value=''; $('case-status').value=data.caseStatus || 'new'; timelineLimit = 60; detailId = detailRun = undefined;
  $('detail-dialog').close(); $('investigation-result').hidden = false; $('investigation-form').hidden = $('setup-heading').hidden = true;
  $('category').value = 'all'; $('finding-search').value = ''; $('evidence-search').value = '';
  $('show-context').checked = $('timeline-context').checked = false;
  render(); setView('investigation'); setResultTab(data.comparison?.available ? 'changes' : 'overview');
  window.scrollTo({top:0}); updateControls();
}
function focusFindings() { return report.findings.filter(f => f.relevance.rank <= 1 && !f.noise && !['context','unknown'].includes(f.status)); }
function needsCollectionFirst() {
  const noEvidence = report.collectionState?.noDiagnosticEvidence ?? !(report.events.length || report.snapshots.some(s => Array.isArray(s.details) ? s.details.length : s.details && Object.keys(s.details).length));
  return noEvidence && report.status !== 'cancelled' && (['failed','partial'].includes(report.status) || report.collectionCoverage.some(c => c.status !== 'read'));
}
function summaryStep() {
  const focus = focusFindings();
  const active = focus.find(f => f.status !== 'recovery-observed');
  const step = active?.steps?.[0] || report.summary.nextSteps[0]?.text || 'Confirm whether the problem still happens, then collect evidence around that time.';
  return {active, focus, step};
}
function render() {
  if (!report) return;
  $('nav-count').textContent = report.events.length; $('nav-count').hidden = false;
  $('mode-tag').textContent = report.mode === 'demo' ? 'SAMPLE INVESTIGATION' : 'THIS PC';
  $('result-problem').textContent = report.problemDescription || profileById(report.profileId)?.name || 'General device check';
  $('mode-tag').textContent += '  ·  '+ (report.device?.name || 'Device unknown')+'  ·  '+ (profileById(report.profileId)?.name || 'Custom sources')+'  ·  '+ caseStatusName(report.caseStatus || 'new');
  $('result-window').textContent = `${date(report.timeWindow.start)} – ${date(report.timeWindow.end)} · ${report.events.length} events${report.incidentTime ? ` · Problem at ${date(report.incidentTime)}` : ''}`;
  $('result-window').textContent += ' · Collected '+date(report.collectedAt)+' · Case '+report.id;
  const limited = report.collectionCoverage.filter(c => c.status !== 'read' || c.capped);
  const complete = report.status === 'completed';
  $('result-status').textContent = complete ? 'Collection complete' : report.status === 'cancelled' ? 'Collection cancelled' : report.status === 'failed' ? 'Collection failed' : 'Collection incomplete';
  $('result-status').classList.toggle('coverage-error', !complete);
  $('coverage-summary').textContent = limited.length ? `${limited.length} limited or unavailable` : `${report.collectionCoverage.length} sources read`;
  const {active, focus, step} = summaryStep();
  const collectionFirst = needsCollectionFirst();
  const facts = focus.slice(0,3).map(f => `<button class="fact" data-finding="${esc(f.id)}"><strong>${esc(f.title)}</strong><span>${f.count} recorded ${f.count === 1 ? 'occurrence' : 'occurrences'} · latest ${esc(date(f.lastSeen))}</span><span>${esc(states[f.status])}</span></button>`).join('');
  const pressure = report.profileId==='slow' && report.performance?.diagnostics.find(d=>['investigate','attention'].includes(d.status));
  const context = [...report.summary.evidence,...report.summary.explanations].filter(item=>item.text);
  const heading = collectionFirst ? 'Collection needs attention' : pressure || active ? 'Start here' : focus.length ? 'Check the current symptom' : 'Next check';
  const advice = collectionFirst ? 'Review the collection errors, then try again.' : pressure ? pressure.nextCheck : step;
  const reason = collectionFirst ? 'No diagnostic evidence was collected. Device health cannot be assessed from this scan.' :
    pressure ? pressure.name+' · '+pressure.reading+' · Current sample only' :
    active ? active.title+' · '+active.relevance.label : 'Compare the collected evidence with what you experienced.';
  const action = collectionFirst ? '<button class="text-button" data-collection>Open Collection details</button>' :
    pressure ? '<button class="text-button" data-readings>Review resource observations</button>' :
    active ? `<button class="text-button" data-finding="${esc(active.id)}">See evidence &amp; steps ${icon('arrow')}</button>` : '';
  $('summary').innerHTML=`<span class="eyebrow">${heading}</span><h2>${esc(advice)}</h2><p>${esc(reason)}</p>${action}
    ${limited.length && !collectionFirst ? '<p class="warning">Some sources are missing or limited. <button class="text-button" data-collection>Check source coverage</button></p>' : ''}
    ${facts || context.length ? `<details><summary>Supporting evidence and context</summary>
      <div class="supporting-facts">${facts}</div>${context.map(item=>`<p>${esc(item.text)}</p>`).join('')}</details>` : ''}`;
  $('sources').innerHTML = [...new Set([...report.diagnosticCategories,...report.collectionCoverage.map(c=>c.moduleId)])].map(id => `<details class="coverage-item"><summary>${esc(names[id] || (id==='performance'?'Current resource readings':id))} <span class="muted">${esc(report.moduleProgress.find(m => m.moduleId === id)?.status || 'unknown')}</span></summary>${report.collectionCoverage.filter(c => c.moduleId === id).map(c => `<div class="coverage-item"><strong>${esc(c.name)}</strong><p>${esc(c.status)} · ${c.count || 0} entries${c.capped ? ' · event limit reached' : ''}</p>${c.error ? `<p class="coverage-error">${esc(c.error.message)}</p>` : ''}${c.reason ? `<p>${esc(c.reason)}</p>` : ''}<details><summary>Technical details</summary><pre>${esc(JSON.stringify(c,null,2))}</pre></details></div>`).join('')}</details>`).join('') + `<details><summary>Limits of this investigation</summary><ul>${report.summary.unknowns.map(u => `<li>${esc(u)}</li>`).join('')}</ul></details>`;
  $('snapshots').innerHTML = report.snapshots.length ? report.snapshots.map(s => `<details class="coverage-item"><summary>${esc(s.name)}</summary><p>Current at ${esc(date(s.collectedAt))}; not a historical record.</p><pre>${esc(JSON.stringify(s.details,null,2))}</pre></details>`).join('') : '<p class="muted">No configuration snapshots collected.</p>';
  $('activity').innerHTML = report.history.slice(-6).reverse().map(h => `<div class="activity-item"><time>${esc(date(h.time))}</time>${esc(h.detail)}</div>`).join('') + `<details><summary>Full activity</summary><pre>${esc(JSON.stringify(report.history,null,2))}</pre></details>`;
  renderFindings(); renderTimeline(); renderComparison(); eventLog.render(); renderHealth(); renderNotes(); renderOverview(); updateControls();
}
function renderHealth() {
  $('health-content').innerHTML = healthMarkup(report);
  const h = report ? deviceHealth(report) : null;
  const readable = h && [h.inventory,h.batteries,h.disks,h.volumes].some(source => source.available);
  $('health-shortcut').hidden = !report || resultTab !== 'overview';
  $('health-shortcut').innerHTML = report ? `<span>${icon('pulse')}<span>${readable ? 'Device health snapshot available' : 'Hardware readings not collected in this run'}</span></span><button class="text-button" data-view="health">View device health ${icon('arrow')}</button>` : '';
}
function explain(f) {
  const list=(heading,lines)=>lines?.length?`<h3>${heading}</h3><ul>${lines.map(text=>`<li>${esc(text)}</li>`).join('')}</ul>`:'';
  const code=f.codeExplanation;
  return `${code?`<h3>Documented code</h3><p>${esc(code.code)} · ${esc(code.symbol)} · ${esc(code.meaning)}</p>`:''}${list('Possible explanations',f.possibleCauses)}${list('Related observations',f.context)}${list('Limitations',f.limitations)}
    <h3>Verify the outcome</h3><p>${esc(f.verification || 'Repeat the reported action, record what happened, then compare a fresh collection.')}</p>`;
}
function renderLinked(f) {
  selected=f?.id;
  guided.display(report,f);
  $('linked-evidence').innerHTML='<h2 class="panel-heading">Event evidence</h2>';
  $('finding-guide').innerHTML='<h2 class="panel-heading">Next check</h2>';
  if(!f) {
    $('linked-evidence').innerHTML+='<p class="empty-state">No finding selected</p>';
    $('finding-guide').innerHTML+='<p class="empty-state">Review coverage and the original events.</p>';
    return;
  }
  const related=report.events.filter(e=>(f.relatedEventKeys?.includes(e.eventKey) || f.successEventKeys?.includes(e.eventKey)) && !f.evidence.some(item=>item.eventKey===e.eventKey));
  const rows=events=>events.slice().sort((a,b)=>Date.parse(a.time)-Date.parse(b.time)).slice(-10).map(e=>
    `<button class="event-link" data-event="${esc(e.eventKey)}"><strong>${esc(eventTitle(e))}</strong><small>${esc(date(e.time))} · ${esc(e.provider)} · ID ${esc(e.id)}</small></button>`).join('');
  $('linked-evidence').innerHTML+=`<p class="inset">${esc(f.count)} occurrences · ${esc(date(f.firstSeen))} – ${esc(date(f.lastSeen))}</p>${rows(f.evidence)}
    ${related.length?'<h3 class="inset">Related events</h3>'+rows(related):''}
    <button class="text-button inset" data-related="${esc(f.id)}">All linked events ${icon('arrow')}</button>`;
  $('finding-guide').innerHTML+=`<div class="inset"><strong>${esc(f.steps[0] || 'Review the original evidence.')}</strong>
    <p>${esc(f.meaning)}</p><button class="text-button" data-finding="${esc(f.id)}">Details &amp; checklist ${icon('arrow')}</button>${explain(f)}</div>`;
}
function renderFindings() {
  if (!report) return;
  const q=$('finding-search').value.toLowerCase(), category=$('category').value;
  const findings=report.findings.filter(f=>(category==='all' || f.category===category) &&
    ($('show-context').checked || f.severity!=='background') &&
    (!q || [f.title,f.component,...f.evidence.map(e=>[e.provider,e.id,e.message].join(' '))].join(' ').toLowerCase().includes(q)));
  renderLinked(findings.find(f=>f.id===selected) || findings[0]);
  $('findings').innerHTML=findings.map(f=>`<button class="finding-card" data-finding="${esc(f.id)}" aria-pressed="${selected===f.id}">
    ${signal(priority(f))}<span><strong>${esc(f.title)}</strong><small>${esc(names[f.category])} · ${esc(f.count)} recorded</small>
    <small>${esc(states[f.status])}${report.notes.reviewed.includes(f.id)?' · Reviewed':''}</small></span>${icon('chevron')}</button>`).join('') ||
    `<p class="empty-state">${needsCollectionFirst()?'No diagnostic evidence was collected. Review Collection details.':'No matching findings. Check the original evidence or include background events.'}</p>`;
}
function renderNotes() {
  const notes=report.caseNotes || [];
  $('case-log').innerHTML=`<h2>${esc(caseStatusName(report.caseStatus || 'new'))}</h2>`+
    (notes.length?notes.slice().reverse().map(entry=>`<article><strong>${esc(entry.status?caseStatusName(entry.status):entry.type)}</strong><small>${esc(date(entry.at))}</small><p>${esc(entry.text)}</p></article>`).join(''):'<p class="muted">No technician entries yet.</p>');
  const readings=report.performance?.diagnostics || [];
  const perf=report.performance;
  const processes=(items,label,format)=>items?.length?`<details class="inset"><summary>${label}</summary><ul>${items.slice(0,10).map(p=>`<li>${esc(p.name)} · PID ${esc(p.pid)} · ${esc(format(p))}</li>`).join('')}</ul></details>`:'';
  const measured=perf ? processes(perf.cpu?.topProcesses,'Processes by CPU',p=>p.percent+'%')+
    processes(perf.memory?.topProcesses,'Processes by working set',p=>(p.workingSetBytes/1048576).toFixed(1)+' MiB')+
    (perf.startup?.entries?.length?`<details class="inset"><summary>Startup entries</summary><ul>${perf.startup.entries.map(item=>`<li>${esc(item.name)} · ${esc(item.state)} · ${esc(item.source)}</li>`).join('')}</ul></details>`:''):'';

  $('profile-readings').innerHTML=readings.length?`<details class="panel"><summary>Resource observations · ${esc(date(report.performance.collectedAt))} (${readings.length})</summary>
    ${resources(report.performance)}${measured}${readings.map(d=>`<div class="inset"><strong>${esc(d.name)} · ${esc(d.reading)}</strong><p>${esc(d.explanation)} ${esc(d.nextCheck)}</p></div>`).join('')}</details>`:'';
}
function renderHistory() {
  const q=$('case-search').value.toLowerCase(), filter=$('case-filter').value;
  const matches=saved.filter(s=>(!filter || (s.caseStatus || 'new')===filter) && (!q ||
    [s.id,s.device?.name,s.problemDescription,...(s.caseNotes || []).map(n=>n.text)].join(' ').toLowerCase().includes(q)));
  $('history-list').innerHTML=matches.map(s=>`<button class="history-card" data-saved="${esc(s.id)}">
    <span>${icon('folder')}<strong>${esc(s.problemDescription || profileById(s.profileId)?.name || 'General device check')}</strong></span>
    <span class="status-chip">${esc(caseStatusName(s.caseStatus || 'new'))}</span>
    <p>${s.mode==='demo'?'SAMPLE · ':''}${esc(s.device?.name)} · ${esc(date(s.collectedAt || s.updatedAt))} · ${s.findings?.length || 0} findings · ${s.caseNotes?.length || 0} ${s.caseNotes?.length===1?'note':'notes'} · ${s.runs?.length || 0} earlier runs</p>
    <small>Case ${esc(s.id)}</small></button>`).join('') || `<p class="empty-state">${saved.length?'No cases match your filters.':'No saved investigations yet. Save a result to keep its evidence and notes here.'}</p>`;
  $('clear-history').hidden=!saved.length;
}
function renderOverview() {
  const device=report?.device;
  const inventory=report?.snapshots.find(s=>s.name==='Device inventory')?.details?.[0];
  const build=report ? inventory?.OSBuild : status?.build;
  $('overview-device').textContent=[device?.name || status?.deviceName || 'Local device',device?.os || status?.edition,build && 'Build '+build,
    report?'Collected '+date(report.collectedAt):'No collection open'].filter(Boolean).join('  ·  ');
  $('overview-content').innerHTML=overview(report,status,performanceUI?.getSession());
}
function setStatus(snapshot) {
  status=snapshot;
  $('local-name').textContent=status.deviceName || 'This PC';
  $('privilege').textContent=status.privilege==='Standard'?'Standard user':status.privilege==='Elevated'?'Elevated':'Privilege unknown';
  renderOverview();
}
function updateBar() {
  const {complete,total}=coverage(report);
  $('operation').textContent=checking?'Running diagnostic check…':busy?'Collecting evidence…':performanceBusy?'Performance operation…':saving?'Saving case…':'Ready';
  $('coverage-state').textContent=total?`${complete}/${total} case sources · ${report.mode==='demo'?'Sample':report.status}`:'No investigation open';
  $('elapsed').textContent=busy ? ((performance.now()-setBusy.started)/1000).toFixed(1)+' s' : duration(report);
  $('sample-flag').hidden=report?.mode!=='demo' || !['overview','investigation','health','evidence'].includes(view);
}

function eventTitle(e) {
  const target = e.component || names[e.category] || 'Windows';
  if (e.outcome==='observation') return (e.component || e.provider)+' · '+e.failureType.replaceAll('-',' ');
  const suffix = e.outcome === 'success' ? 'successful attempt' : e.failureType === 'app-crash' ? 'crashed' : e.failureType === 'app-hang' ? 'stopped responding' : e.failureType === 'dns-timeout' ? 'DNS lookup timed out' : e.failureType === 'unexpected-shutdown' ? 'unexpected restart' : e.failureType === 'network-disconnection' ? 'disconnected' : e.outcome === 'failure' ? 'failed attempt' : 'background event';
  return `${target} · ${suffix}`;
}
function renderTimeline() {
  if (!report) return;
  const events = report.events.filter(e => $('timeline-context').checked || !['context','unknown'].includes(e.outcome)).slice().sort((a,b) => Date.parse(a.time)-Date.parse(b.time));
  const items = events.map(e => ({time:e.time, event:e}));
  items.push(...caseActivity(report));
  if (report.incidentTime) items.push({time:report.incidentTime, marker:true});
  items.sort((a,b) => Date.parse(a.time)-Date.parse(b.time));
  let day = '';
  $('timeline-list').innerHTML = items.slice(0,timelineLimit).map(item => {
    const label = new Date(item.time).toLocaleDateString(undefined, {weekday:'short', month:'short', day:'numeric'});
    const heading = day !== label ? `<h3 class="timeline-day">${esc(label)}</h3>` : ''; day = label;
    if (item.marker) return `${heading}<div class="timeline-marker"><time>${esc(clock(item.time))}</time><strong>Reported problem time</strong></div>`;
    if(item.label)return heading+activityMarkup(item,clock);
    const e = item.event;
    return `${heading}<button class="timeline-row ${esc(e.outcome)}" data-event="${esc(e.eventKey)}"><time class="timeline-time">${esc(clock(e.time))}</time><span class="timeline-dot" aria-hidden="true"></span><span class="timeline-body"><strong>${esc(eventTitle(e))}</strong><span>Windows · ${esc(e.provider)} · Event ${e.id}${e.structured.errorCode ? ` · ${esc(e.structured.errorCode)}` : ''}</span></span><span>${icon('arrow')}</span></button>`;
  }).join('') || `<p class="empty-state">${needsCollectionFirst() ? 'No diagnostic evidence was collected. Review Collection details and run the check again.' : 'No failures or successes in this window. Include background events or review collection coverage.'}</p>`;
  $('more-timeline').hidden = items.length <= timelineLimit;
}
function renderComparison() {
  const c = report.comparison;
  const snapshots = deviceChangesMarkup(c?.deviceChanges);
  if (!c?.available) {
    const hasPrior = report.runs?.length;
    $('comparison').innerHTML = `${snapshots}<div class="empty-state"><h2>${hasPrior ? 'Event comparison unavailable' : 'See what changes after your next check'}</h2><p>${esc(c?.limitations?.join(' ') || 'Choose Check again to retain this run and compare evidence.')}</p></div>`;
    $('changes-count').hidden = true; return;
  }
  const groups = [['new','New in this run'],['recurring','Also seen in the previous run'],['notObserved','Not observed this time']];
  const count = (c.new?.length || 0) + (c.notObserved?.length || 0) + (c.deviceChanges?.changes.length || 0);
  $('changes-count').textContent = count; $('changes-count').hidden = !count;
  $('comparison').innerHTML = `<div class="comparison-summary"><h2>Compared with ${esc(date(c.baselineCollectedAt))}</h2><p class="muted">${esc(date(report.timeWindow.start))} – ${esc(date(report.timeWindow.end))}</p></div>${snapshots}<div class="event-changes-heading"><span class="eyebrow">Event comparison</span><h2>Changes in collected findings</h2><p class="comparison-note">A missing event doesn’t prove a fix. Different time windows and collection limits affect this comparison.</p>${c.comparability?.reasons?.length ? `<details><summary>Comparison scope</summary><ul>${c.comparability.reasons.map(r => `<li>${esc(r)}</li>`).join('')}</ul></details>` : ''}</div>${groups.map(([key,title]) => `<section class="change-group"><h3>${title} <span class="muted">${c[key]?.length || 0}</span></h3>${c[key]?.length ? c[key].map(f => `<button class="change-row" data-finding="${esc(f.id)}" ${key === 'notObserved' ? 'data-prior="true"' : ''}><span class="change-badge ${key === 'notObserved' ? 'not-observed' : key}">${key === 'new' ? 'New' : key === 'recurring' ? 'Recurring' : 'Not observed'}</span><span><strong>${esc(f.title)}</strong><span class="muted">${key === 'notObserved' ? `${f.count} earlier events · open previous evidence` : key === 'recurring' ? `${f.newEventCount ?? 0} newly collected events · ${f.overlappingEventCount ?? 0} events overlap the earlier run` : `${f.count} recorded events`}</span></span><span>${icon('arrow')}</span></button>`).join('') : '<p class="muted">None recorded.</p>'}</section>`).join('')}<details class="prior-runs"><summary>Earlier runs (${report.runs.length}, kept up to 3)</summary>${report.runs.slice().reverse().map((run,i) => `<button class="evidence-row" data-run="${report.runs.length-1-i}"><strong>${esc(date(run.collectedAt))}</strong><span>${run.events?.length ?? run.eventCount ?? 0} events · ${esc(run.status)}${run.detailAvailable === false ? ' · summary only' : ''}</span></button>`).join('')}</details>`;
}
function readableFields(structured = {}, extra = []) {
  const values = [...extra, ...Object.entries(fields).filter(([key]) => structured[key]).map(([key,label]) => [label,structured[key]])];
  return values.length ? `<dl class="detail-fields">${values.map(([key,value]) => `<dt>${esc(key)}</dt><dd>${esc(value)}</dd>`).join('')}</dl>` : '';
}
function rawEvent(e) {
  return `<details class="raw-event"><summary>${esc(e.provider)} · Event ${e.id} · ${esc(clock(e.time))}</summary><p>${esc(e.message || 'No rendered message available.')}</p>${e.truncatedFields?.length ? `<p class="coverage-error">Truncated: ${esc(e.truncatedFields.join(', '))}</p>` : ''}<details><summary>XML & normalized fields</summary><pre>${esc(JSON.stringify(e,null,2))}</pre></details></details>`;
}
function showFinding(id, prior = false) {
  const source = prior ? report.runs?.at(-1) : report;
  const f = source?.findings?.find(f => f.id === id); if (!f) return;
  detailId = id; detailRun = prior ? source : undefined;
  const recovery = f.status==='observation' ? 'This observation needs corroborating evidence.' : f.status === 'recovery-observed' ? 'A matching later success was collected. Confirm whether your symptom is resolved.' : f.status === 'failure-after-success' ? 'A failure followed an earlier successful attempt.' : f.status === 'context' ? 'This event provides background context. It does not establish a fault.' : f.status === 'unknown' ? 'This event’s outcome is unclassified. Review the original evidence before treating it as a failure.' : 'No matching later success was collected. This does not establish a current fault.';
  const related = (source.correlations || []).filter(c => c.findingIds.includes(id));
  $('detail-content').innerHTML = `${prior ? '<span class="mode-tag">PREVIOUS RUN</span>' : ''}<h2>${esc(f.title)}</h2><span class="finding-status ${esc(f.status)}">${esc(states[f.status])}</span>${readableFields(f.structured,[['First recorded',date(f.firstSeen)],['Latest recorded',date(f.lastSeen)],['Occurrences',f.count]])}<h3>What this tells us</h3><p>${esc(f.meaning)}</p><p>${esc(recovery)}</p>${inspectorGuide(source,f,prior)}${explain(f)}<h3>Manual checks</h3>${f.steps.map((step,i) => `<label class="manual-step"><input type="checkbox" data-step="${i}" ${source.notes?.tried?.[id]?.includes(i) ? 'checked' : ''} ${prior ? 'disabled' : ''}><span>${esc(step)}</span></label>`).join('')}${!prior ? `<p class="muted">Tick steps you’ve tried, then save to keep your notes.</p><button id="review-finding" class="button secondary" ${report.notes.reviewed.includes(id) ? 'disabled' : ''}>${report.notes.reviewed.includes(id) ? 'Reviewed' : 'Mark reviewed'}</button>` : ''}${f.link ? ` <button class="text-button" data-reference="${esc(f.link)}">Microsoft guidance ↗</button>` : ''}<details class="detail-section"><summary>Why this was included</summary><p>${esc(f.relevance.reason)}</p>${related.map(c => `<p>${esc(c.reason)}</p>`).join('')}</details><details class="detail-section"><summary>Original evidence (${f.evidence.length} events)</summary>${f.evidence.map(rawEvent).join('')}<details><summary>Structured signature</summary><pre>${esc(JSON.stringify(f.structured,null,2))}</pre></details></details>`;
  if (!$('detail-dialog').open) $('detail-dialog').showModal(); updateControls();
  if (!prior && report.notes.reviewed.includes(id)) $('review-finding').disabled = true;
}
function showEvent(key) {
  const e = report.events.find(e => e.eventKey === key); if (!e) return;
  detailId = detailRun = undefined;
  $('detail-content').innerHTML = `<h2>${esc(eventTitle(e))}</h2>${readableFields(e.structured,[['Recorded',date(e.time)],['Provider',e.provider],['Channel',e.log],['Record',e.recordId ?? 'Unavailable'],['Level',level(e)],['Event ID',e.id],['Outcome',e.outcome]])}<h3>Original message</h3><p>${esc(e.message || 'No rendered message available.')}</p>${e.truncatedFields?.length?`<p class="coverage-error">Truncated fields · ${esc(e.truncatedFields.join(', '))}</p>`:''}
    <button id="copy-event" class="button secondary">Copy event details</button><h3>Associated findings</h3>
    ${eventLog.related(key).map(f=>`<button class="text-button" data-finding="${esc(f.id)}">${esc(f.title)}</button>`).join('') || 'No linked findings'}
    <details><summary>Technical evidence</summary><pre>${esc(JSON.stringify(e,null,2))}</pre></details>`;
  $('copy-event').onclick=async()=>{ try {await api.copyText(JSON.stringify(e,null,2)); toast('Event details copied.');} catch(error) {toast(error.message);} };
  if (!$('detail-dialog').open) $('detail-dialog').showModal();
}
function showRun(index) {
  const run = report.runs[index]; if (!run) return;
  detailId = undefined; detailRun = run;
  const findings = Array.isArray(run.findings) ? run.findings.length ? run.findings.map(f => `<div class="coverage-item"><strong>${esc(f.title)}</strong><p>${f.count} recorded events · ${esc(states[f.status])}</p><details><summary>Preserved evidence</summary>${f.evidence.map(rawEvent).join('')}</details></div>`).join('') : '<p>No findings recorded in this run. Review its collection coverage before drawing a conclusion.</p>' : '<p>Only a summary was retained for this older run.</p>';
  const coverage = run.collectionCoverage ? `<details><summary>Retained collection coverage</summary>${run.collectionCoverage.map(c => `<div class="coverage-item"><strong>${esc(c.name)} · ${esc(c.status)}</strong><p>${c.count || 0} events${c.capped ? ' · event limit reached' : ''}</p>${c.error ? `<p class="coverage-error">${esc(c.error.message)}</p>` : ''}${c.reason ? `<p>${esc(c.reason)}</p>` : ''}</div>`).join('')}<pre>${esc(JSON.stringify(run.collectionCoverage,null,2))}</pre></details>` : '';
  $('detail-content').innerHTML = `<span class="mode-tag">PREVIOUS RUN</span><h2>${esc(date(run.collectedAt))}</h2><p>${esc(run.problemDescription || report.problemDescription || 'General device check')}</p><p>${run.events?.length ?? run.eventCount ?? 0} events · ${esc(run.status)}</p>${run.timeWindow ? `<p>${esc(date(run.timeWindow.start))} – ${esc(date(run.timeWindow.end))}</p>` : ''}${findings}${coverage}${run.events ? `<details><summary>All original events (${run.events.length})</summary>${run.events.map(rawEvent).join('')}</details>` : ''}${run.snapshots?.length ? `<details><summary>Retained configuration snapshots</summary><pre>${esc(JSON.stringify(run.snapshots,null,2))}</pre></details>` : ''}${run.notes ? `<details><summary>Retained notes</summary><pre>${esc(JSON.stringify(run.notes,null,2))}</pre></details>` : ''}`;
  if (!$('detail-dialog').open) $('detail-dialog').showModal();
}
function setView(next) {
  view = next; for(const page of document.querySelectorAll('main > section')) page.hidden=page.id!==view+'-view';
  updateBar();
  if(view==='overview') renderOverview();
  if(view==='diagnostics') diagnostics.refresh();
  $('notice').hidden=noticeView!==view || !$('notice').textContent;
  document.querySelectorAll('nav [data-view]').forEach(el => { el.classList.toggle('active', el.dataset.view === view); el.setAttribute('aria-current', el.dataset.view === view ? 'page' : 'false'); });
  const nav=document.querySelector('nav [data-view="'+view+'"]');
  $('page-name').textContent=nav.title;
  $('page-icon').innerHTML=icon(nav.querySelector('[data-icon]').dataset.icon);
  if (view === 'history') renderHistory(); if (view === 'evidence') eventLog.render(); if (view === 'health') { renderHealth(); updateControls(); } window.scrollTo({top:0});
  if(view==='history')performanceUI?.renderHistory();
}
function setResultTab(next) {
  resultTab = next;
  $('summary').hidden = next !== 'overview';
  $('health-shortcut').hidden = next !== 'overview' || !report;
  for (const name of ['overview','timeline','changes','notes']) { $(`result-${name}`).hidden = name !== next; $(`tab-${name}`).classList.toggle('active', name === next); $(`tab-${name}`).setAttribute('aria-selected', String(name === next)); $(`tab-${name}`).tabIndex = name === next ? 0 : -1; }
}
function note(action) {
  if (locked() || !report || (detailRun && !action.text && action.type!=='check-symptom')) return;
  const sessionId = report.id, findingId = detailId; pendingNotes++; updateControls();
  noteQueue = noteQueue.then(async () => {
    try {
      const updated = await api.note({sessionId,...(action.text || action.type==='check-symptom'?{}:{findingId}),...action});
      if (report?.id === sessionId) { report = {...updated,comparison:report.comparison}; if(action.text && $('case-entry').value.trim()===action.text) $('case-entry').value=''; revision++; render(); }
    } catch (error) { toast(`Notes not updated: ${error.message}`); }
    finally { pendingNotes--; updateControls(); if (report?.id === sessionId && detailId === findingId && $('detail-dialog').open) showFinding(findingId); }
  });
}
function renderSharePreview() {
  document.querySelector('#share-dialog h2').textContent=shareContext==='performance'?'Export performance check':'Export investigation';
  const full = $('export-format').value === 'full';
  $('share-options').hidden = full;
  $('share-help').textContent = full ? 'Full evidence is unredacted, including raw messages, configuration and earlier runs. Review it carefully before sharing.' : 'The summary omits raw logs. Review this preview for personal details before sharing.';
  $('hide-notes').hidden=shareContext==='performance';
  const options = {includeCaseNotes:!$('redact-notes').checked,redactUsernames:$('redact-usernames').checked,redactPaths:$('redact-paths').checked,redactIPs:$('redact-ips').checked,redactNetworks:$('redact-networks').checked};
  $('share-preview').textContent = shareContext==='performance' ? buildPerformanceReport(performanceUI.getSession(),{...options,full}) : full ? buildReport(report) : buildShareReport(report,options);
}

$('investigation-form').addEventListener('submit', event => { event.preventDefault(); let input; try { input = request(); } catch (error) { return notify(error.message,true); } replaceCurrent(() => collect(input)); });
$('problem').addEventListener('input', () => { clearTimeout(updatePlan.timer); ++planVersion; updatePlan.timer = setTimeout(updatePlan,180); });
$('hours').onchange = updatePlan; $('time-mode').onchange = changeTiming;
checkboxes.forEach(c => c.onchange = () => { manual = true; updatePlan(); });
$('suggest-modules').onclick = () => { manual = false; updatePlan(); };
$('targeted-mode').onclick = () => setMode('targeted'); $('general-mode').onclick = () => setMode('general');
$('demo-button').onclick = () => replaceCurrent(async () => {
  const input = {mode:'targeted',profileId:'general',problemDescription:'Outlook crashes when Wi-Fi disconnects; Windows updates also fail.',hours:24,categories:['applications','windows-update','networking','system']};
  $('problem').value = input.problemDescription; await collect(input,true);
});
$('new-button').onclick = () => replaceCurrent(async () => {
  setView('investigation'); report = undefined; selected=undefined; revision++;
  $('profile-select').value=''; $('profile-help').textContent=''; eventLog.reset(); savedRevision = -1; $('investigation-result').hidden = true; $('investigation-form').hidden = $('setup-heading').hidden = false;
  $('notice').hidden = true; $('problem').value = ''; $('hours').value = defaultHours.value; $('time-mode').value = 'lookback'; setMode('general'); $('nav-count').hidden = true; eventLog.render(); renderHealth(); $('investigate-button').focus();
});
$('overview-new').onclick=()=>$('new-button').click();
$('overview-quick').onclick=()=>replaceCurrent(async()=>{
  setView('investigation');
  await collect({mode:'general',profileId:'general',problemDescription:'',hours:Number(defaultHours.value)});
  if(report && report.status==='completed' && $('notice').hidden) setView('overview');
});
$('overview-export').onclick=()=>$('export-button').click();
$('health-save').onclick = () => { if (!locked()) saveCurrent(); };
$('health-refresh').onclick = () => replaceCurrent(async () => {
  const sample = report?.mode === 'demo';
  const input = report ? {
    sessionId:report.id,mode:report.scanMode,problemDescription:report.problemDescription,
    hours:report.timeWindow.hours,...(report.profileId?{profileId:report.profileId}:{}),
    categories:[...new Set([...report.diagnosticCategories,'system'])]
  } : {mode:'general',problemDescription:'',hours:Number(defaultHours.value)};
  setView('investigation');
  await collect(input,sample);
  setView('health');
});
$('rerun-button').onclick = () => replaceCurrent(() => collect({mode:report.scanMode,...(report.profileId?{profileId:report.profileId}:{}),problemDescription:report.problemDescription,hours:report.timeWindow.hours,categories:report.diagnosticCategories,sessionId:report.id}, report.mode === 'demo'));
$('rerun-button').title = 'Collect a fresh lookback window ending now and compare it with this run.';
$('save-button').onclick = () => { if (!locked()) saveCurrent(); };
$('cancel-button').onclick = async () => { try { const result = await api.cancel(); if (result.accepted) { $('cancel-button').disabled = true; $('cancel-button').textContent = 'Cancelling…'; } } catch (error) { notify(error.message,true); } };
$('export-button').onclick = async () => { if (locked() || !report) return; await noteQueue; shareContext='investigation'; $('export-format').value = 'summary'; renderSharePreview(); $('share-dialog').showModal(); };
for (const id of ['export-format','redact-notes','redact-usernames','redact-paths','redact-ips','redact-networks']) $(id).onchange = renderSharePreview;
$('confirm-export').onclick = async () => {
  $('confirm-export').disabled = true;
  try { const result = await api.exportReport({name:`eventtrail-${shareContext==='performance'?'performance':report.mode}-${new Date().toISOString().slice(0,10)}.md`,text:$('share-preview').textContent}); if (result.saved) { $('share-dialog').close(); toast('Report exported.'); } }
  catch (error) { toast(error.message); } finally { $('confirm-export').disabled = false; }
};
$('close-share').onclick = $('cancel-share').onclick = () => $('share-dialog').close();
$('confirm-cancel').onclick = () => finishConfirmation('cancel'); $('confirm-discard').onclick = () => finishConfirmation('discard'); $('confirm-save').onclick = () => finishConfirmation('save');
$('confirm-dialog').addEventListener('cancel', event => { event.preventDefault(); finishConfirmation('cancel'); });
$('clear-history').onclick = async () => {
  if (locked() || pendingNotes) return;
  switching = true; updateControls();
  try {
    const choice = await confirmChoice({title:'Clear saved investigations?',message:'This removes saved evidence and notes from this PC. The currently open investigation stays in memory.',destructive:true});
    if (choice !== 'discard') return;
    saved = await api.clearHistory(); if (report) savedRevision = -1;
    renderHistory(); toast('Saved investigations cleared.');
  } catch (error) { notify(error.message,true); } finally { switching = false; updateControls(); }
};
for (const id of ['category','finding-search','show-context']) $(id).addEventListener(id === 'finding-search' ? 'input' : 'change',renderFindings);
$('timeline-context').onchange = () => { timelineLimit = 60; renderTimeline(); };
$('more-timeline').onclick = () => { timelineLimit += 60; renderTimeline(); };

$('close-detail').onclick = () => $('detail-dialog').close(); $('close-info').onclick = () => $('info-dialog').close(); $('how-button').onclick = () => $('info-dialog').showModal();
$('detail-content').addEventListener('change', event => { if (event.target.dataset.step !== undefined) note({type:'step',step:Number(event.target.dataset.step),checked:event.target.checked}); });
document.querySelector('.result-tabs').addEventListener('keydown', event => { if (!['ArrowLeft','ArrowRight','Home','End'].includes(event.key)) return; event.preventDefault(); const keys = ['overview','timeline','changes','notes']; const index = keys.indexOf(resultTab); const next = event.key === 'Home' ? keys[0] : event.key === 'End' ? keys.at(-1) : keys[(index+(event.key === 'ArrowRight' ? 1 : keys.length-1))%keys.length]; setResultTab(next); $(`tab-${next}`).focus(); });
document.addEventListener('click', async event => {
  const el = event.target.closest('button'); if (!el || el.disabled) return;
  if(el.hasAttribute('data-readings')) {
    const panel=$('profile-readings').querySelector('details');
    if(panel) {panel.open=true; panel.querySelector('summary').focus(); panel.scrollIntoView({block:'start'});}
  }
  if(el.dataset.guideFinding || el.dataset.checkRun) {
    $('detail-dialog').close();
    setView('investigation');setResultTab('overview');
    if(el.dataset.guideFinding) {
      selected=el.dataset.guideFinding;$('category').value='all';$('finding-search').value='';
      if(report.findings.find(f=>f.id===selected)?.severity==='background')$('show-context').checked=true;
      renderFindings();
    }
    guided.focus(el.dataset.checkRun);
  }
  if (el.hasAttribute('data-collection')) {
    if(view!=='investigation') setView('investigation');
    const details = $('sources').closest('details'); details.open = true;
    const firstSource = $('sources').querySelector('details'); if (firstSource) firstSource.open = true;
    details.querySelector('summary').focus(); details.scrollIntoView({block:'start',behavior:'smooth'});
  }
  if (el.dataset.view) setView(el.dataset.view);
  if (el.hasAttribute('data-health-changes')) { setView('investigation'); setResultTab('changes'); document.querySelector('.result-tabs').scrollIntoView({block:'start'}); }
  if (el.hasAttribute('data-health-sample')) replaceCurrent(async () => { await collect({mode:'general',problemDescription:'',hours:24},true); setView('health'); });
  if (el.dataset.resultTab) setResultTab(el.dataset.resultTab);
  if(el.hasAttribute('data-sample')) replaceCurrent(async()=>{
    setView('investigation');
    await collect({mode:'general',profileId:'general',problemDescription:'',hours:24},true);
    setView('overview');
  });
  if(el.hasAttribute('data-timeline')) { setView('investigation'); setResultTab('timeline'); }
  if(el.dataset.related) {
    eventLog.reset(); $('event-finding').value=el.dataset.related; setView('evidence');
  }
  if(el.dataset.inspect) {
    selected=el.dataset.inspect; $('category').value='all'; $('finding-search').value='';
    setView('investigation'); setResultTab('overview'); renderFindings();
    $('finding-guide').scrollIntoView({block:'nearest'});
    document.querySelector('.finding-card[aria-pressed=true]')?.focus({preventScroll:true});
  }
  if(el.dataset.finding) {
    if(el.dataset.prior!=='true') {
      selected=el.dataset.finding;
      if(el.classList.contains('finding-card') && el.getAttribute('aria-pressed')==='false') {
        renderFindings();
        document.querySelector('.finding-card[aria-pressed=true]')?.focus({preventScroll:true});
        return;
      }
      renderFindings();
    }
    showFinding(el.dataset.finding,el.dataset.prior === 'true');
  }
  if (el.dataset.event) showEvent(el.dataset.event);
  if (el.dataset.run !== undefined) showRun(Number(el.dataset.run));
  if (el.dataset.saved) replaceCurrent(async () => {
    const data = await api.openInvestigation(el.dataset.saved); setReport(data,true);
    $('profile-select').value=report.profileId==='general'?'':report.profileId || '';
    $('problem').value = report.problemDescription; $('hours').value = report.timeWindow.hours; setMode(report.scanMode); manual = true;
    checkboxes.forEach(c => c.checked = report.diagnosticCategories.includes(c.value)); updatePlan();
  });
  if (el.dataset.reference) try { await api.openReference(el.dataset.reference); } catch (error) { toast(error.message); }
  if (el.id === 'review-finding') note({type:'review'});
});
window.addEventListener('beforeunload', event => { if (checking || dirty() || pendingNotes || performanceBusy || performanceUI?.hasUnsaved()) { event.preventDefault(); event.returnValue = ''; } });
if (!api) { notify('Open EventTrail using the desktop launcher.',true); $('investigate-button').disabled = $('demo-button').disabled = true; }
else {
  api.getDiagnostics().then(setStatus).catch(()=>{ $('privilege').textContent='Privilege unknown'; });
  api.onProgress(progress => { if (!busy) return;
    $('operation').textContent='Collecting · '+progress.moduleProgress.filter(m=>!['running','queued','collecting'].includes(m.status)).length+' / '+progress.moduleProgress.length+' stages'; $('module-progress').innerHTML = progress.moduleProgress.map(m => `<div class="progress-row ${esc(m.status)}"><span>${esc(names[m.moduleId] || m.moduleId)}</span><span>${esc(m.status)}${m.eventCount !== undefined ? ` · ${m.eventCount} events` : ''}${m.error ? ` · ${esc(m.error.message)}` : ''}</span></div>`).join(''); });
  api.getSession().then(session => { $('version').textContent = `Desktop · v${session.version}`; liveAvailable = session.liveAvailable; updateControls(); if (!liveAvailable) notify('Live collection requires Windows. You can still try a sample.'); }).catch(error => notify(error.message,true));
  api.loadScans().then(scans => { saved = scans; renderHistory(); }).catch(error => notify(error.message,true));
}
const themeQuery = matchMedia('(prefers-color-scheme: dark)');
let preferredTheme = 'dark';
try { const stored=localStorage.getItem('eventtrail-theme'); if (['dark','light','system'].includes(stored)) preferredTheme=stored; } catch {}
function applyAppearance() {
  document.documentElement.dataset.theme = preferredTheme === 'system' ? themeQuery.matches ? 'dark' : 'light' : preferredTheme;
  $('theme-select').value = preferredTheme;
}
$('theme-select').onchange = () => {
  preferredTheme = $('theme-select').value;
  try { localStorage.setItem('eventtrail-theme',preferredTheme); } catch {}
  applyAppearance();
  api?.setTheme(preferredTheme).catch(error => toast(error.message));
};
themeQuery.addEventListener('change',applyAppearance);
applyAppearance();
api?.setTheme(preferredTheme).catch(error => toast(error.message));
performanceUI=initPerformance({api,onBusyChange:value=>{performanceBusy=value;updateControls();},notice:notify,navigate:setView,confirmReplace:()=>confirmChoice({title:'Save this performance check?',message:'Your latest performance readings and action outcomes have not been saved.'}),openExport:()=>{shareContext='performance';$('export-format').value='summary';renderSharePreview();$('share-dialog').showModal();}});
eventLog.reset(); renderHistory(); renderHealth(); setMode('general'); setView('overview');
