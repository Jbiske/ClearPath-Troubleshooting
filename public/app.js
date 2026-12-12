import { icon } from './icons.js';
import { buildReport, buildShareReport } from './report.js';
import { healthMarkup, deviceChangesMarkup } from './health.js';
import { deviceHealth } from '../lib/health.mjs';
import { compareInvestigation } from '../lib/comparison.mjs';
import { initPerformance } from './performance.js';
import { buildPerformanceReport } from './performance-report.js';

const $ = id => document.getElementById(id);
const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const date = value => value ? new Date(value).toLocaleString(undefined, {dateStyle:'medium', timeStyle:'short'}) : 'Not available';
const clock = value => new Date(value).toLocaleTimeString(undefined, {hour:'numeric', minute:'2-digit', second:'2-digit'});
const localInput = value => { const d = new Date(value); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0,16); };
const api = window.clearpath;
const names = {applications:'Applications', 'windows-update':'Windows Update', networking:'Networking', system:'System'};
const states = {'recovery-observed':'Later success recorded', 'failure-after-success':'Failed again after a success', 'no-recovery-observed':'No later success collected', context:'Background event', unknown:'Needs interpretation'};
const fields = {appName:'Application', faultingModule:'Faulting module', exceptionCode:'Exception code', updateTitle:'Update', updateRevision:'Update revision', productName:'Product', errorCode:'Error code', network:'Network', queryName:'DNS query', serviceName:'Service', reasonCode:'Reason code', rebootState:'Restart status'};
let report, saved = [], mode = 'general', manual = false, busy = false, saving = false, switching = false, liveAvailable = true;
let view = 'investigation', resultTab = 'overview', planVersion = 0, evidenceLimit = 60, timelineLimit = 60, detailId, detailRun;
let revision = 0, savedRevision = -1, savedAt, pendingNotes = 0, noteQueue = Promise.resolve(), confirmationResolve;
let performanceUI,performanceBusy=false,shareContext='investigation';
let noticeView='investigation';
const checkboxes = [...document.querySelectorAll('.module-options input')];
document.querySelectorAll('[data-icon]').forEach(el => el.innerHTML = icon(el.dataset.icon));
const dirty = () => Boolean(report && revision !== savedRevision);
const locked = () => busy || saving || switching || performanceBusy;
function notify(message, error = false) { noticeView=view; $('notice').textContent = message; $('notice').hidden = !message; $('notice').classList.toggle('coverage-error', error); }
function toast(message) { $('toast').textContent = message; $('toast').hidden = false; clearTimeout(toast.timer); toast.timer = setTimeout(() => $('toast').hidden = true, 4500); }
function updateControls() {
  performanceUI?.setExternalBusy(busy || saving || switching);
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
  const input = {mode, problemDescription:mode === 'targeted' ? $('problem').value.trim() : '', hours:Number($('hours').value)};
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
  const input = {mode, problemDescription:mode === 'targeted' ? $('problem').value.trim() : '', hours:Number($('hours').value)};
  if (manual) input.categories = checkboxes.filter(c => c.checked).map(c => c.value);
  if (!input.problemDescription && mode === 'targeted') {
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
  mode = value; manual = false; $('problem').required = mode === 'targeted';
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
  if (input.mode === 'targeted' && !input.problemDescription) return notify('Describe the problem before investigating.', true);
  if (input.categories && !input.categories.length) return notify('Choose at least one source.', true);
  $('notice').hidden = true; setBusy(true, example); $('module-progress').textContent = example ? 'Loading illustrative evidence…' : 'Preparing sources…';
  try {
    const data = await (example ? api.getDemo(input) : api.investigate(input)); setReport(data);
    if (data.status === 'cancelled') notify('Cancelled. Evidence from completed sources is available.');
    else if (data.status === 'failed') notify('Collection failed. Open Collection details for the reported errors, then try again.', true);
    else if (data.status === 'partial') notify('Some evidence is missing. Check collection details before ruling out a cause.', true);
    else if (example) notify('Sample investigation. These events are illustrative; no device logs were read.');
  } catch (error) { notify(error.message, true); }
  finally { setBusy(false, example); }
}
function setReport(data, fromSaved = false) {
  data = {...data, comparison:compareInvestigation(data)};
  report = data; revision++; savedRevision = fromSaved ? revision : -1; savedAt = fromSaved ? data.updatedAt : undefined;
  evidenceLimit = timelineLimit = 60; detailId = detailRun = undefined;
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
  $('result-problem').textContent = report.problemDescription || 'General device check';
  $('result-window').textContent = `${date(report.timeWindow.start)} – ${date(report.timeWindow.end)} · ${report.events.length} events${report.incidentTime ? ` · Problem at ${date(report.incidentTime)}` : ''}`;
  const limited = report.collectionCoverage.filter(c => c.status !== 'read' || c.capped);
  const complete = report.status === 'completed';
  $('result-status').textContent = complete ? 'Collection complete' : report.status === 'cancelled' ? 'Collection cancelled' : report.status === 'failed' ? 'Collection failed' : 'Collection incomplete';
  $('result-status').classList.toggle('coverage-error', !complete);
  $('coverage-summary').textContent = limited.length ? `${limited.length} limited or unavailable` : `${report.collectionCoverage.length} sources read`;
  const {active, focus, step} = summaryStep();
  const collectionFirst = needsCollectionFirst();
  const facts = focus.slice(0,3).map(f => `<button class="fact" data-finding="${esc(f.id)}"><strong>${esc(f.title)}</strong><span>${f.count} recorded ${f.count === 1 ? 'failure' : 'failures'} · latest ${esc(date(f.lastSeen))}</span><span>${esc(states[f.status])}</span></button>`).join('');
  $('summary').innerHTML = `<span class="eyebrow">${collectionFirst ? 'Collection needs attention' : active ? 'Start here' : focus.length ? 'Check the current symptom' : 'Next check'}</span><h2>${esc(collectionFirst ? 'Review the collection errors, then try again.' : step)}</h2><p>${esc(collectionFirst ? 'No diagnostic evidence was collected. Device health cannot be assessed from this scan.' : active ? `Suggested because: ${active.title}. ${active.relevance.label}.` : 'Compare the collected evidence with what you experienced.')}</p>${collectionFirst ? `<button class="text-button" data-collection>Open Collection details ${icon('arrow')}</button>` : active ? `<button class="text-button" data-finding="${esc(active.id)}">See evidence & steps ${icon('arrow')}</button>` : ''}${limited.length && !collectionFirst ? '<p class="coverage-error">Some sources are missing or limited. Open Collection details below.</p>' : ''}${facts ? `<div class="supporting-facts">${facts}</div>` : ''}`;
  $('sources').innerHTML = report.diagnosticCategories.map(id => `<details class="coverage-item"><summary>${esc(names[id])} <span class="muted">${esc(report.moduleProgress.find(m => m.moduleId === id)?.status || 'unknown')}</span></summary>${report.collectionCoverage.filter(c => c.moduleId === id).map(c => `<div class="coverage-item"><strong>${esc(c.name)}</strong><p>${esc(c.status)} · ${c.count || 0} entries${c.capped ? ' · event limit reached' : ''}</p>${c.error ? `<p class="coverage-error">${esc(c.error.message)}</p>` : ''}${c.reason ? `<p>${esc(c.reason)}</p>` : ''}<details><summary>Technical details</summary><pre>${esc(JSON.stringify(c,null,2))}</pre></details></div>`).join('')}</details>`).join('') + `<details><summary>Limits of this investigation</summary><ul>${report.summary.unknowns.map(u => `<li>${esc(u)}</li>`).join('')}</ul></details>`;
  $('snapshots').innerHTML = report.snapshots.length ? report.snapshots.map(s => `<details class="coverage-item"><summary>${esc(s.name)}</summary><p>Current at ${esc(date(s.collectedAt))}; not a historical record.</p><pre>${esc(JSON.stringify(s.details,null,2))}</pre></details>`).join('') : '<p class="muted">No configuration snapshots collected.</p>';
  $('activity').innerHTML = report.history.slice(-6).reverse().map(h => `<div class="activity-item"><time>${esc(date(h.time))}</time>${esc(h.detail)}</div>`).join('') + `<details><summary>Full activity</summary><pre>${esc(JSON.stringify(report.history,null,2))}</pre></details>`;
  renderFindings(); renderTimeline(); renderComparison(); renderEvidence(); renderHealth(); updateControls();
}
function renderHealth() {
  $('health-content').innerHTML = healthMarkup(report);
  const h = report ? deviceHealth(report) : null;
  const readable = h && [h.inventory,h.batteries,h.disks,h.volumes].some(source => source.available);
  $('health-shortcut').hidden = !report || resultTab !== 'overview';
  $('health-shortcut').innerHTML = report ? `<span>${icon('pulse')}<span>${readable ? 'Device health snapshot available' : 'Hardware readings not collected in this run'}</span></span><button class="text-button" data-view="health">View device health ${icon('arrow')}</button>` : '';
}
function renderFindings() {
  if (!report) return;
  if (needsCollectionFirst()) { $('findings').innerHTML = '<p class="empty-state">No diagnostic evidence was collected. Review Collection details and run the check again.</p>'; return; }
  const q = $('finding-search').value.toLowerCase(), category = $('category').value;
  const findings = report.findings.filter(f => (category === 'all' || f.category === category) && ($('show-context').checked || f.severity !== 'background') && (!q || `${f.title} ${f.component} ${f.evidence.map(e => `${e.provider} ${e.id} ${e.message}`).join(' ')}`.toLowerCase().includes(q)));
  $('findings').innerHTML = findings.length ? findings.map(f => `<button class="finding-card" data-finding="${esc(f.id)}"><span class="finding-icon ${f.status === 'recovery-observed' ? 'green' : f.severity === 'attention' ? 'amber' : 'blue'}">${icon(f.category === 'applications' ? 'app' : f.category === 'windows-update' ? 'update' : 'info')}</span><div class="finding-main"><h3>${esc(f.title)}</h3><p>${f.count} recorded ${f.status === 'context' ? 'background events' : f.status === 'unknown' ? 'unclassified events' : f.count === 1 ? 'failure' : 'failures'} · latest ${esc(date(f.lastSeen))}</p><span class="finding-status ${esc(f.status)}">${esc(states[f.status])}</span>${report.notes.reviewed.includes(f.id) ? '<span class="reviewed-label">Reviewed</span>' : ''}</div><span>${icon('arrow')}</span></button>`).join('') : '<p class="empty-state">No matching findings. Check the original evidence or include background events. Empty results don’t establish that the PC is healthy.</p>';
}
function eventTitle(e) {
  const target = e.component || names[e.category] || 'Windows';
  const suffix = e.outcome === 'success' ? 'successful attempt' : e.failureType === 'app-crash' ? 'crashed' : e.failureType === 'app-hang' ? 'stopped responding' : e.failureType === 'dns-timeout' ? 'DNS lookup timed out' : e.failureType === 'unexpected-shutdown' ? 'unexpected restart' : e.failureType === 'network-disconnection' ? 'disconnected' : e.outcome === 'failure' ? 'failed attempt' : 'background event';
  return `${target} · ${suffix}`;
}
function renderTimeline() {
  if (!report) return;
  const events = report.events.filter(e => $('timeline-context').checked || !['context','unknown'].includes(e.outcome)).slice().sort((a,b) => Date.parse(a.time)-Date.parse(b.time));
  const items = events.map(e => ({time:e.time, event:e}));
  if (report.incidentTime) items.push({time:report.incidentTime, marker:true});
  items.sort((a,b) => Date.parse(a.time)-Date.parse(b.time));
  let day = '';
  $('timeline-list').innerHTML = items.slice(0,timelineLimit).map(item => {
    const label = new Date(item.time).toLocaleDateString(undefined, {weekday:'short', month:'short', day:'numeric'});
    const heading = day !== label ? `<h3 class="timeline-day">${esc(label)}</h3>` : ''; day = label;
    if (item.marker) return `${heading}<div class="timeline-marker"><time>${esc(clock(item.time))}</time><strong>Reported problem time</strong></div>`;
    const e = item.event;
    return `${heading}<button class="timeline-row ${esc(e.outcome)}" data-event="${esc(e.eventKey)}"><time class="timeline-time">${esc(clock(e.time))}</time><span class="timeline-dot" aria-hidden="true"></span><span class="timeline-body"><strong>${esc(eventTitle(e))}</strong><span>${esc(e.provider)} · Event ${e.id}${e.structured.errorCode ? ` · ${esc(e.structured.errorCode)}` : ''}</span></span><span>${icon('arrow')}</span></button>`;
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
  const recovery = f.status === 'recovery-observed' ? 'A matching later success was collected. Confirm whether your symptom is resolved.' : f.status === 'failure-after-success' ? 'A failure followed an earlier successful attempt.' : f.status === 'context' ? 'This event provides background context. It does not establish a fault.' : f.status === 'unknown' ? 'This event’s outcome is unclassified. Review the original evidence before treating it as a failure.' : 'No matching later success was collected. This does not establish a current fault.';
  const related = (source.correlations || []).filter(c => c.findingIds.includes(id));
  $('detail-content').innerHTML = `${prior ? '<span class="mode-tag">PREVIOUS RUN</span>' : ''}<h2>${esc(f.title)}</h2><span class="finding-status ${esc(f.status)}">${esc(states[f.status])}</span>${readableFields(f.structured,[['First recorded',date(f.firstSeen)],['Latest recorded',date(f.lastSeen)],['Occurrences',f.count]])}<h3>What this tells us</h3><p>${esc(f.meaning)}</p><p>${esc(recovery)}</p><h3>Manual checks</h3>${f.steps.map((step,i) => `<label class="manual-step"><input type="checkbox" data-step="${i}" ${source.notes?.tried?.[id]?.includes(i) ? 'checked' : ''} ${prior ? 'disabled' : ''}><span>${esc(step)}</span></label>`).join('')}${!prior ? `<p class="muted">Tick steps you’ve tried, then save to keep your notes.</p><button id="review-finding" class="button secondary" ${report.notes.reviewed.includes(id) ? 'disabled' : ''}>${report.notes.reviewed.includes(id) ? 'Reviewed' : 'Mark reviewed'}</button>` : ''}${f.link ? ` <button class="text-button" data-reference="${esc(f.link)}">Microsoft guidance ↗</button>` : ''}<details class="detail-section"><summary>Why this was included</summary><p>${esc(f.relevance.reason)}</p>${related.map(c => `<p>${esc(c.reason)}</p>`).join('')}</details><details class="detail-section"><summary>Original evidence (${f.evidence.length} events)</summary>${f.evidence.map(rawEvent).join('')}<details><summary>Structured signature</summary><pre>${esc(JSON.stringify(f.structured,null,2))}</pre></details></details>`;
  if (!$('detail-dialog').open) $('detail-dialog').showModal(); updateControls();
  if (!prior && report.notes.reviewed.includes(id)) $('review-finding').disabled = true;
}
function showEvent(key) {
  const e = report.events.find(e => e.eventKey === key); if (!e) return;
  detailId = detailRun = undefined;
  $('detail-content').innerHTML = `<h2>${esc(eventTitle(e))}</h2>${readableFields(e.structured,[['Recorded',date(e.time)],['Source',e.provider],['Event ID',e.id],['Outcome',e.outcome]])}<h3>Original message</h3><p>${esc(e.message || 'No rendered message available.')}</p><details><summary>Technical evidence</summary><pre>${esc(JSON.stringify(e,null,2))}</pre></details>`;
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
function renderEvidence() {
  const q = $('evidence-search').value.toLowerCase();
  const events = (report?.events || []).filter(e => !q || `${e.id} ${e.provider} ${e.log} ${e.component} ${e.message}`.toLowerCase().includes(q));
  $('evidence-list').innerHTML = !report ? '<p class="empty-state">Start an investigation or open a saved one to see evidence.</p>' : events.length ? events.slice(0,evidenceLimit).map(e => `<button class="evidence-row" data-event="${esc(e.eventKey)}"><strong>${esc(eventTitle(e))}</strong><span>${esc(date(e.time))} · ${esc(e.provider)} · Event ${e.id}</span></button>`).join('') : '<p class="empty-state">No matching events. Review collection coverage before ruling out a cause.</p>';
  $('more-evidence').hidden = events.length <= evidenceLimit;
}
function renderHistory() {
  $('history-list').innerHTML = saved.length ? saved.map(s => `<button class="history-card" data-saved="${esc(s.id)}"><strong>${esc(s.problemDescription || 'General device check')}</strong><p>${s.mode === 'demo' ? 'SAMPLE · ' : ''}${esc(date(s.collectedAt || s.updatedAt))} · ${s.events?.length || 0} events · ${s.runs?.length || 0} earlier runs</p></button>`).join('') : '<p class="empty-state">No saved investigations yet. Save a result to keep its evidence and notes here.</p>';
  $('clear-history').hidden = !saved.length;
}
function setView(next) {
  view = next; for (const name of ['investigation','health','performance','evidence','history']) $(`${name}-view`).hidden = name !== view;
  $('notice').hidden=noticeView!==view || !$('notice').textContent;
  document.querySelectorAll('[data-view]').forEach(el => { el.classList.toggle('active', el.dataset.view === view); el.setAttribute('aria-current', el.dataset.view === view ? 'page' : 'false'); });
  $('page-name').textContent = {investigation:'Investigation',health:'Device health',performance:'Performance',evidence:'Evidence',history:'Saved investigations'}[view];
  $('page-icon').innerHTML = icon({investigation:'search',health:'pulse',performance:'cpu',evidence:'layers',history:'history'}[view]);
  document.querySelector('.private-pill').innerHTML=icon('shield')+(view==='performance'?'Local & controlled':'Read-only & local');
  if (view === 'history') renderHistory(); if (view === 'evidence') renderEvidence(); if (view === 'health') { renderHealth(); updateControls(); } window.scrollTo({top:0});
  if(view==='history')performanceUI?.renderHistory();
}
function setResultTab(next) {
  resultTab = next;
  $('summary').hidden = next !== 'overview';
  $('health-shortcut').hidden = next !== 'overview' || !report;
  for (const name of ['overview','timeline','changes']) { $(`result-${name}`).hidden = name !== next; $(`tab-${name}`).classList.toggle('active', name === next); $(`tab-${name}`).setAttribute('aria-selected', String(name === next)); $(`tab-${name}`).tabIndex = name === next ? 0 : -1; }
}
function note(action) {
  if (locked() || !report || detailRun) return;
  const sessionId = report.id, findingId = detailId; pendingNotes++; updateControls();
  noteQueue = noteQueue.then(async () => {
    try {
      const updated = await api.note({sessionId,findingId,...action});
      if (report?.id === sessionId) { report = updated; revision++; render(); }
    } catch (error) { toast(`Notes not updated: ${error.message}`); }
    finally { pendingNotes--; updateControls(); if (report?.id === sessionId && detailId === findingId && $('detail-dialog').open) showFinding(findingId); }
  });
}
function renderSharePreview() {
  document.querySelector('#share-dialog h2').textContent=shareContext==='performance'?'Export performance check':'Export investigation';
  const full = $('export-format').value === 'full';
  $('share-options').hidden = full;
  $('share-help').textContent = full ? 'Full evidence is unredacted, including raw messages, configuration and earlier runs. Review it carefully before sharing.' : 'The summary omits raw logs. Review this preview for personal details before sharing.';
  const options = {redactUsernames:$('redact-usernames').checked,redactPaths:$('redact-paths').checked,redactIPs:$('redact-ips').checked,redactNetworks:$('redact-networks').checked};
  $('share-preview').textContent = shareContext==='performance' ? buildPerformanceReport(performanceUI.getSession(),{...options,full}) : full ? buildReport(report) : buildShareReport(report,options);
}

$('investigation-form').addEventListener('submit', event => { event.preventDefault(); let input; try { input = request(); } catch (error) { return notify(error.message,true); } replaceCurrent(() => collect(input)); });
$('problem').addEventListener('input', () => { clearTimeout(updatePlan.timer); ++planVersion; updatePlan.timer = setTimeout(updatePlan,180); });
$('hours').onchange = updatePlan; $('time-mode').onchange = changeTiming;
checkboxes.forEach(c => c.onchange = () => { manual = true; updatePlan(); });
$('suggest-modules').onclick = () => { manual = false; updatePlan(); };
$('targeted-mode').onclick = () => setMode('targeted'); $('general-mode').onclick = () => setMode('general');
$('demo-button').onclick = () => replaceCurrent(async () => {
  const input = {mode:'targeted',problemDescription:'Outlook crashes when Wi-Fi disconnects; Windows updates also fail.',hours:24,categories:['applications','windows-update','networking','system']};
  $('problem').value = input.problemDescription; await collect(input,true);
});
$('new-button').onclick = () => replaceCurrent(async () => {
  report = undefined; revision++; savedRevision = -1; $('investigation-result').hidden = true; $('investigation-form').hidden = $('setup-heading').hidden = false;
  $('notice').hidden = true; $('problem').value = ''; $('hours').value = '24'; $('time-mode').value = 'lookback'; setMode('general'); $('nav-count').hidden = true; renderEvidence(); renderHealth(); $('investigate-button').focus();
});
$('health-save').onclick = () => { if (!locked()) saveCurrent(); };
$('health-refresh').onclick = () => replaceCurrent(async () => {
  const sample = report?.mode === 'demo';
  const input = {mode:'general',problemDescription:'',hours:report?.timeWindow.hours || 24,...(report ? {sessionId:report.id} : {})};
  setView('investigation');
  await collect(input,sample);
  setView('health');
});
$('rerun-button').onclick = () => replaceCurrent(() => collect({mode:report.scanMode,problemDescription:report.problemDescription,hours:report.timeWindow.hours,categories:report.diagnosticCategories,sessionId:report.id}, report.mode === 'demo'));
$('rerun-button').title = 'Collect a fresh lookback window ending now and compare it with this run.';
$('save-button').onclick = () => { if (!locked()) saveCurrent(); };
$('cancel-button').onclick = async () => { try { const result = await api.cancel(); if (result.accepted) { $('cancel-button').disabled = true; $('cancel-button').textContent = 'Cancelling…'; } } catch (error) { notify(error.message,true); } };
$('export-button').onclick = async () => { if (locked() || !report) return; await noteQueue; shareContext='investigation'; $('export-format').value = 'summary'; renderSharePreview(); $('share-dialog').showModal(); };
for (const id of ['export-format','redact-usernames','redact-paths','redact-ips','redact-networks']) $(id).onchange = renderSharePreview;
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
$('evidence-search').oninput = () => { evidenceLimit = 60; renderEvidence(); }; $('more-evidence').onclick = () => { evidenceLimit += 60; renderEvidence(); };
$('close-detail').onclick = () => $('detail-dialog').close(); $('close-info').onclick = () => $('info-dialog').close(); $('how-button').onclick = () => $('info-dialog').showModal();
$('detail-content').addEventListener('change', event => { if (event.target.dataset.step !== undefined) note({type:'step',step:Number(event.target.dataset.step),checked:event.target.checked}); });
document.querySelector('.result-tabs').addEventListener('keydown', event => { if (!['ArrowLeft','ArrowRight','Home','End'].includes(event.key)) return; event.preventDefault(); const keys = ['overview','timeline','changes']; const index = keys.indexOf(resultTab); const next = event.key === 'Home' ? keys[0] : event.key === 'End' ? keys.at(-1) : keys[(index+(event.key === 'ArrowRight' ? 1 : 2))%3]; setResultTab(next); $(`tab-${next}`).focus(); });
document.addEventListener('click', async event => {
  const el = event.target.closest('button'); if (!el || el.disabled) return;
  if (el.hasAttribute('data-collection')) {
    const details = $('sources').closest('details'); details.open = true;
    const firstSource = $('sources').querySelector('details'); if (firstSource) firstSource.open = true;
    details.querySelector('summary').focus(); details.scrollIntoView({block:'start',behavior:'smooth'});
  }
  if (el.dataset.view) setView(el.dataset.view);
  if (el.hasAttribute('data-health-changes')) { setView('investigation'); setResultTab('changes'); document.querySelector('.result-tabs').scrollIntoView({block:'start'}); }
  if (el.hasAttribute('data-health-sample')) replaceCurrent(async () => { await collect({mode:'general',problemDescription:'',hours:24},true); setView('health'); });
  if (el.dataset.resultTab) setResultTab(el.dataset.resultTab);
  if (el.dataset.finding) showFinding(el.dataset.finding,el.dataset.prior === 'true');
  if (el.dataset.event) showEvent(el.dataset.event);
  if (el.dataset.run !== undefined) showRun(Number(el.dataset.run));
  if (el.dataset.saved) replaceCurrent(async () => {
    const data = await api.openInvestigation(el.dataset.saved); setReport(data,true);
    $('problem').value = report.problemDescription; $('hours').value = report.timeWindow.hours; setMode(report.scanMode); manual = true;
    checkboxes.forEach(c => c.checked = report.diagnosticCategories.includes(c.value)); updatePlan();
  });
  if (el.dataset.reference) try { await api.openReference(el.dataset.reference); } catch (error) { toast(error.message); }
  if (el.id === 'review-finding') note({type:'review'});
});
window.addEventListener('beforeunload', event => { if (dirty() || pendingNotes || performanceBusy || performanceUI?.hasUnsaved()) { event.preventDefault(); event.returnValue = ''; } });
if (!api) { notify('Open EventTrail using the desktop launcher.',true); $('investigate-button').disabled = $('demo-button').disabled = true; }
else {
  api.onProgress(progress => { if (!busy) return; $('module-progress').innerHTML = progress.moduleProgress.map(m => `<div class="progress-row ${esc(m.status)}"><span>${esc(names[m.moduleId])}</span><span>${esc(m.status)}${m.eventCount !== undefined ? ` · ${m.eventCount} events` : ''}${m.error ? ` · ${esc(m.error.message)}` : ''}</span></div>`).join(''); });
  api.getSession().then(session => { $('version').textContent = `Desktop · v${session.version}`; liveAvailable = session.liveAvailable; updateControls(); if (!liveAvailable) notify('Live collection requires Windows. You can still try a sample.'); }).catch(error => notify(error.message,true));
  api.loadScans().then(scans => { saved = scans; renderHistory(); }).catch(error => notify(error.message,true));
}
const themeQuery = matchMedia('(prefers-color-scheme: dark)');
let preferredTheme = 'system';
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
renderEvidence(); renderHistory(); renderHealth(); setMode('general');
