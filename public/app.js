const paths = {
  check:'m5 12 4 4L19 6', monitor:'M3 4h18v13H3z M8 21h8 M12 17v4', grid:'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z',
  layers:'m12 3 10 6-10 6L2 9z M2 14l10 6 10-6 M2 18l10 6 10-6', history:'M3 11a9 9 0 1 1 2 7 M3 4v7h7 M12 7v5l3 2',
  shield:'m12 3 8 3v6c0 5-8 9-8 9s-8-4-8-9V6z m-4 9 3 3 5-6', settings:'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8 M12 2v3 M12 19v3 M2 12h3 M19 12h3 M5 5l2 2 M17 17l2 2 M5 19l2-2 M17 7l2-2',
  lock:'M5 10h14v11H5z M8 10V7a4 4 0 0 1 8 0v3', download:'M12 3v12 m-5-5 5 5 5-5 M4 16v5h16v-5', spark:'m12 3 2.5 6.5L21 12l-6.5 2.5L12 21l-2.5-6.5L3 12l6.5-2.5z',
  scan:'M8 3H3v5 M16 3h5v5 M21 16v5h-5 M8 21H3v-5 M7 12h10', arrow:'M4 12h16 m-6-6 6 6-6 6', clock:'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18 M12 7v5l3 2',
  alert:'m12 3 10 18H2z M12 9v5 M12 17v.1', search:'M10 3a7 7 0 1 0 0 14 7 7 0 0 0 0-14 m5 12 6 6', bookmark:'M6 3h12v18l-6-4-6 4z',
  info:'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18 M12 11v6 M12 7v.1', hand:'M8 12V5a2 2 0 0 1 4 0v7 M12 10V4a2 2 0 0 1 4 0v9 M16 10V7a2 2 0 0 1 4 0v9c0 5-3 6-6 6H9l-6-8a2 2 0 0 1 3-2l2 2',
  close:'m6 6 12 12 M6 18 18 6', app:'M3 4h18v16H3z M3 9h18 M6 6.5h.1 M9 6.5h.1', update:'M20 8a8 8 0 0 0-14-3L3 8 M3 3v5h5 M4 16a8 8 0 0 0 14 3l3-3 M21 21v-5h-5',
  service:'M4 5h16v5H4z M4 14h16v5H4z M7 7.5h.1 M7 16.5h.1 M13 7.5h4 M13 16.5h4', folder:'M3 6h7l2 3h9v12H3z', file:'M5 3h9l5 5v13H5z M14 3v6h5 M8 13h8 M8 17h6', repeat:'M4 7h14l3 3 M18 4l3 3-3 3 M20 17H6l-3-3 M6 20l-3-3 3-3'
};
const icon = name => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${paths[name] || paths.info}"/></svg>`;
const $ = id => document.getElementById(id);
const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
document.querySelectorAll('[data-icon]').forEach(el => el.innerHTML = icon(el.dataset.icon));
const desktop = window.clearpath;
let report, session, category = 'All', view = 'overview', busy = false, saving = false, storageAvailable = true;
let reviewed = new Set(), tried = new Map();
let saved = [];
const severityLabel = { attention:'Needs attention', review:'Worth checking', background:'Low priority' };
const tone = f => ({attention:'amber',review:'blue',background:'green'}[f.severity]);
const findingIcon = f => ({crash:'app',update:'update',installer:'download',power:'alert',service:'service',generic:'info'}[f.kind]);
const sourceNames = {'Application':'Application events','System':'System events','Setup':'Installation events','Microsoft-Windows-WindowsUpdateClient/Operational':'Windows Update','Microsoft-Windows-DeviceSetupManager/Admin':'Device setup'};
function ago(time) {
  const minutes = Math.max(0,Math.floor((Date.now()-new Date(time))/60000));
  return minutes < 1 ? 'Just now' : minutes < 60 ? `${minutes} min ago` : minutes < 1440 ? `${Math.floor(minutes/60)} hr ago` : `${Math.floor(minutes/1440)} days ago`;
}
const date = value => new Date(value).toLocaleString(undefined,{dateStyle:'medium',timeStyle:'short'});
function notify(message) { $('toast').textContent = message; $('toast').hidden = false; clearTimeout(notify.timer); notify.timer = setTimeout(() => $('toast').hidden = true, 4000); }
function setReport(data) { report = data; reviewed = new Set(); tried = new Map(); render(); }
function render() {
  if (!report) return;
  const fs = report.findings;
  $('nav-count').textContent = fs.length;
  $('finding-count').textContent = fs.length;
  $('attention-count').textContent = fs.filter(f => f.severity === 'attention').length;
  $('review-count').textContent = fs.filter(f => f.severity === 'review').length;
  $('event-count').textContent = report.eventCount;
  $('mode-tag').textContent = report.mode === 'demo' ? 'SAMPLE DATA' : 'LIVE SCAN';
  $('mode-tag').classList.toggle('live',report.mode === 'live');
  $('scan-description').textContent = report.mode === 'demo' ? 'Illustrative findings. These are not from your PC.' : `${report.device.name} · ${report.device.os}`;
  $('scan-time').textContent = `Scanned ${date(report.collectedAt)}`;
  $('sources').innerHTML = report.sources.map(s => `<div class="source"><span class="source-icon">${icon(s.name === 'Application' ? 'app' : s.name === 'System' ? 'monitor' : s.name === 'Setup' ? 'folder' : s.name.includes('Update') ? 'update' : 'settings')}</span><span>${esc(sourceNames[s.name] || s.name)}</span><span class="source-status ${s.status === 'read' ? '' : 'unavailable'}" title="${esc(s.reason || `${s.count} matching events${s.capped ? '; collection limit reached' : ''}`)}">${icon(s.status === 'read' ? 'check' : 'info')}${s.status === 'read' ? (s.capped ? 'Limited' : 'Checked') : 'Skipped'}</span></div>`).join('');
  const available = report.sources.filter(s => s.status === 'read').length;
  $('coverage-summary').textContent = `${available} of ${report.sources.length} sources checked`;
  $('next-title').textContent = fs.length ? 'Recognize something?' : 'Nothing surfaced here.';
  $('next-copy').textContent = fs.length ? 'Open a finding that matches what you experienced. We’ll walk through the evidence and a few things to try.' : 'No matching warnings or failures were collected in this window. That doesn’t rule out a problem. Try a wider window or another diagnostic source.';
  $('next-button').hidden = !fs.length;
  $('save-button').disabled = !storageAvailable;
  renderFindings(); renderHistory();
}
function renderFindings() {
  if (!report) return;
  const query = $('search').value.trim().toLowerCase();
  const findings = report.findings.filter(f => (category === 'All' || (category === 'Apps' ? ['Apps','Installs'].includes(f.category) : category === 'Windows' ? ['System','Updates'].includes(f.category) : f.category === 'Devices')) && `${f.title} ${f.summary} ${f.evidence.map(e => `${e.id} ${e.provider} ${e.message}`).join(' ')}`.toLowerCase().includes(query));
  $('findings').innerHTML = findings.length ? findings.map(f => `<article class="finding" role="button" tabindex="0" data-finding="${esc(f.id)}" aria-label="Investigate ${esc(f.title)}"><span class="finding-icon ${tone(f)}">${icon(findingIcon(f))}</span><div class="finding-body"><div class="finding-title-row"><div class="finding-title"><h3>${esc(f.title)}</h3>${reviewed.has(f.id) ? '<span class="reviewed-label">Reviewed ✓</span>' : ''}</div><span class="severity ${f.severity}">${severityLabel[f.severity]}</span></div><p>${esc(f.summary)}</p><div class="finding-footer"><div class="finding-meta"><span>${icon('clock')}${ago(f.lastSeen)}</span><span>·</span><span>${f.count > 1 ? icon('repeat') : ''}${f.count} ${f.count === 1 ? 'event' : 'events'}</span><span>·</span><span>${esc(f.category)}</span></div><span class="finding-action">Investigate ${icon('arrow')}</span></div></div></article>`).join('') : `<div class="empty-state">${icon('check')}<h3>${report.findings.length ? 'No findings match this view.' : 'No matching events collected.'}</h3><p>${report.findings.length ? 'Try another category or clear your search.' : 'Try a wider time window. Unavailable sources and issues that do not produce events may still need investigation.'}</p></div>`;
}
function showFinding(id) {
  const f = report.findings.find(f => f.id === id); if (!f) return;
  const completed = tried.get(id) || new Set();
  $('detail-content').innerHTML = `<div class="detail-header"><span class="severity ${f.severity}">${severityLabel[f.severity]}</span><h2>${esc(f.title)}</h2><p>${esc(f.summary)}</p><div class="detail-meta"><span>${esc(f.category)}</span><span>${f.count} recorded ${f.count === 1 ? 'event' : 'events'}</span><span>Latest: ${esc(date(f.lastSeen))}</span></div></div><div class="confidence-note"><strong>${esc(f.confidence)}</strong><br>${report.mode === 'demo' ? 'Sample evidence only. ' : ''}These logs describe past events. Match them to your symptoms before deciding what to change.</div><section class="detail-section"><h3>What this means</h3><p>${esc(f.meaning)}</p></section><section class="detail-section"><h3>Things to try, in order</h3>${f.steps.map((step,i) => `<label class="step"><input type="checkbox" data-step="${i}" data-id="${id}" ${completed.has(i) ? 'checked' : ''}><span>${esc(step)}</span></label>`).join('')}<p class="steps-note">Check a step to record that you tried it. This does not confirm the issue is fixed.</p></section><section class="detail-section"><h3>The original evidence</h3>${f.evidence.map((e,i) => `<details class="evidence" ${i === 0 ? 'open' : ''}><summary>${esc(e.provider)} · Event ${e.id} · ${esc(date(e.time))}</summary><div class="evidence-meta">Log: ${esc(e.log)}<br>Record: ${esc(e.recordId)} · Level: ${esc(({1:'Critical',2:'Error',3:'Warning'})[e.level] || e.level)}</div><pre>${esc(e.message)}</pre></details>`).join('')}</section>${f.link ? `<a class="doc-link" href="${esc(f.link)}" target="_blank" rel="noopener noreferrer">Microsoft troubleshooting reference ↗</a>` : ''}<div class="detail-bottom"><button class="button primary" id="review-finding">${reviewed.has(id) ? 'Reviewed ✓' : 'Mark as reviewed'}</button><button class="button secondary" id="export-finding">${icon('download')}Export finding</button></div>`;
  $('review-finding').onclick = () => { reviewed.add(id); $('review-finding').textContent = 'Reviewed ✓'; renderFindings(); notify('Marked as reviewed. No system changes made.'); };
  $('export-finding').onclick = () => download([f]);
  $('detail-content').querySelectorAll('[data-step]').forEach(el => el.onchange = () => { const steps = tried.get(id) || new Set(); el.checked ? steps.add(Number(el.dataset.step)) : steps.delete(Number(el.dataset.step)); tried.set(id,steps); });
  if (!$('detail-dialog').open) $('detail-dialog').showModal();
  $('detail-dialog').scrollTop = 0;
}
async function download(findings = report.findings) {
  if (!report) return;
  const lines = ['# Clearpath diagnostic report', '', `Mode: ${report.mode === 'demo' ? 'SAMPLE DATA — not from this device' : 'Live Windows scan'}`, `Device: ${report.device.name}`, `Operating system: ${report.device.os}`, `Collected: ${report.collectedAt}`, `Time window: ${report.hours} hours`, `Events collected: ${report.eventCount}`, '', '## Collection scope', ...report.sources.map(s => `- ${s.name}: ${s.status}; ${s.count} events${s.capped ? ' (250-event limit reached)' : ''}${s.reason ? `; ${s.reason}` : ''}`), '', 'Historical events are clues, not proof that a problem is currently active. No repairs were performed.', 'This report may contain device names, file paths, or other personal information from logs. Review it before sharing.', ''];
  findings.forEach(f => lines.push(`## ${f.title}`, `${severityLabel[f.severity]} | ${f.confidence} | ${f.count} event(s)`, `Reviewed by user: ${reviewed.has(f.id) ? 'Yes' : 'No'}`, '', f.summary, '', f.meaning, '', 'Suggested checks:', ...f.steps.map((s,i) => `- [${tried.get(f.id)?.has(i) ? 'x' : ' '}] ${s}`), '', 'Original evidence:', ...f.evidence.map(e => `\n${e.time} | ${e.log} | ${e.provider} | Event ${e.id} | Record ${e.recordId}\n${e.message}`), f.link ? `\nReference: ${f.link}` : '', ''));
  try {
    const result = await desktop.exportReport({text:lines.join('\n'),name:`clearpath-${report.mode}-${new Date(report.collectedAt).toISOString().slice(0,10)}.md`});
    if (result.saved) notify('Report exported. Review log details before sharing.');
  } catch(error) { notify(error.message); }
}
async function scan() {
  if (busy) return;
  busy = true; $('scan-button').disabled = true; $('demo-button').disabled = true; $('hours').disabled = true; $('notice').hidden = true; $('scan-progress').hidden = false; document.body.classList.add('scanning');
  let timer;
  try {
    timer = setTimeout(() => $('progress-label').textContent = 'Still collecting diagnostic evidence…',10000);
    const data = await desktop.scan(Number($('hours').value));
    setReport(data);
    const skipped = data.sources.filter(s => s.status !== 'read').length;
    const capped = data.sources.some(s => s.capped);
    if (skipped || capped) { $('notice').textContent = `Scan complete with limited coverage. ${skipped ? `${skipped} source(s) could not be read. ` : ''}${capped ? 'At least one source reached the 250-event limit. ' : ''}Open “View scope” for details.`; $('notice').hidden = false; }
    notify('Scan complete. No changes were made to Windows.');
  } catch(e) { $('notice').textContent = `${e.message} ${report?.mode === 'demo' ? 'The findings below are still sample data.' : 'The previous scan is still displayed.'}`; $('notice').hidden = false; }
  finally { clearTimeout(timer); busy = false; $('scan-button').disabled = false; $('demo-button').disabled = false; $('hours').disabled = false; $('scan-progress').hidden = true; $('progress-label').textContent = 'Reading Windows event logs…'; document.body.classList.remove('scanning'); }
}
function setView(next) {
  view = next; document.querySelectorAll('[data-view]').forEach(b => b.classList.toggle('active',b.dataset.view === view));
  $('page-name').textContent = ({overview:'Overview',findings:'All findings',history:'Saved scans'})[view];
  $('overview-content').hidden = view !== 'overview'; $('results-layout').hidden = view === 'history'; $('history-content').hidden = view !== 'history';
  $('findings-heading').firstChild.textContent = view === 'findings' ? 'All findings ' : 'Your findings ';
  renderHistory();
}
function renderHistory() {
  $('clear-history').disabled = !saved.length;
  $('history-list').innerHTML = saved.length ? saved.map((r,i) => `<article class="history-card"><div><h3>${esc(r.device.name)} <span class="mode-tag">${r.mode === 'demo' ? 'SAMPLE' : 'LIVE'}</span></h3><p>${esc(date(r.collectedAt))} · ${r.findings.length} findings · ${r.hours}-hour window</p></div><button class="button secondary" data-load="${i}">Open scan ${icon('arrow')}</button></article>`).join('') : `<div class="empty-state">${icon('bookmark')}<h3>Your saved scans will appear here.</h3><p>Use the bookmark button above your findings to save a scan.<br>Saved reports stay on this device and may contain personal log details.</p></div>`;
}
function showInfo(kind) {
  $('info-title').textContent = kind === 'how' ? 'Meet your troubleshooting sidekick.' : kind === 'scope' ? 'What this scan covers' : 'Scan settings';
  $('info-content').innerHTML = kind === 'how' ? '<p>Clearpath helps turn Windows event logs into understandable leads. It groups identical repeated events and applies a small library of explanations for known providers and event IDs.</p><h3>You stay in the driver’s seat</h3><p>A scan only reads logs. Suggested checks are manual. There is no AI service, telemetry, automatic repair, or upload in this prototype.</p><h3>A useful lead, not a final diagnosis</h3><p>Findings show historical failures. They can be unrelated to your current issue or already resolved. Some events have no translation yet; the original evidence is always available.</p>' : kind === 'scope' ? `<p>${report.mode === 'demo' ? 'You are viewing sample data. ' : ''}The prototype checks five selected event-log channels. It does not scan all logs, caches, installer text logs, or crash dump contents.</p>${report.sources.map(s => `<div class="setting-row"><span>${esc(sourceNames[s.name] || s.name)}</span><strong>${s.status === 'read' ? `${s.count} events${s.capped ? ' · limit reached' : ''}` : esc(s.reason || 'Unavailable')}</strong></div>`).join('')}<h3>Collection limits</h3><p>Only Critical, Error, and Warning events within the chosen window are read, up to 250 per channel. Successful retry events are not collected. An empty result does not establish that the device is healthy.</p><p>The Security log, browser history, and cache contents are outside this prototype’s scope.</p>` : '<p>Choose your time window beside the scan button. These are the collector’s current settings.</p><div class="setting-row"><span>Collection mode</span><strong>Read-only · on this device</strong></div><div class="setting-row"><span>Event levels</span><strong>Critical, error, warning</strong></div><div class="setting-row"><span>Event-log sources</span><strong>5 selected channels</strong></div><div class="setting-row"><span>Limit per source</span><strong>250 events</strong></div><div class="setting-row"><span>External services</span><strong>None</strong></div><h3>Keeping a scan</h3><p>Scans are not automatically saved. The bookmark button saves a report in Clearpath on this device. Export lets you choose a file location in a Windows save dialog. Both can include device names and personal information from Windows logs.</p>';
  $('info-dialog').showModal();
}
$('scan-button').onclick = scan;
$('demo-button').onclick = async () => { try { setReport(await desktop.getDemo(Number($('hours').value))); $('notice').hidden = true; notify('Sample scan loaded. This is illustrative data.'); } catch(e) { notify(e.message); } };
$('export-button').onclick = () => download();
$('next-button').onclick = () => report.findings[0] && showFinding(report.findings[0].id);
$('findings').onclick = e => { const card = e.target.closest('[data-finding]'); if (card) showFinding(card.dataset.finding); };
$('findings').onkeydown = e => { if (['Enter',' '].includes(e.key) && e.target.dataset.finding) { e.preventDefault(); showFinding(e.target.dataset.finding); } };
document.querySelectorAll('[data-category]').forEach(b => b.onclick = () => { category = b.dataset.category; document.querySelectorAll('[data-category]').forEach(t => t.classList.toggle('active',t === b)); renderFindings(); });
document.querySelectorAll('[data-view]').forEach(b => b.onclick = () => setView(b.dataset.view));
$('search-toggle').onclick = () => { $('search-box').hidden = !$('search-box').hidden; if (!$('search-box').hidden) $('search').focus(); else { $('search').value=''; renderFindings(); } };
$('search').oninput = renderFindings;
$('close-detail').onclick = () => $('detail-dialog').close();
$('close-info').onclick = () => $('info-dialog').close();
['detail-dialog','info-dialog'].forEach(id => $(id).onclick = e => { if (e.target !== $(id)) return; const r = $(id).getBoundingClientRect(); if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) $(id).close(); });
$('how-button').onclick = () => showInfo('how'); $('settings-button').onclick = () => showInfo('settings'); $('coverage-button').onclick = () => showInfo('scope');
$('save-button').onclick = async () => {
  if (!report || saving || !storageAvailable) return;
  if (saved.some(r => r.collectedAt === report.collectedAt && r.mode === report.mode)) return notify('This scan is already saved.');
  const next = [report,...saved].slice(0,10);
  saving = true;
  try { await desktop.saveScans(next); saved = next; renderHistory(); notify('Scan saved on this device. Up to 10 scans are kept.'); } catch(error) { notify(`Could not save this scan. ${error.message}`); }
  finally { saving = false; }
};
$('history-list').onclick = e => { const b = e.target.closest('[data-load]'); if (b) { setReport(saved[Number(b.dataset.load)]); setView('overview'); notify('Saved scan loaded. Run a new scan for current evidence.'); } };
$('clear-history').onclick = async () => { if (saving) return; saving = true; try { await desktop.saveScans([]); saved=[]; renderHistory(); notify('Saved scans cleared from this device.'); } catch(error) { notify(error.message); } finally { saving=false; } };
document.querySelector('.brand').onclick = e => { e.preventDefault(); setView('overview'); };
document.addEventListener('click', async e => { const a = e.target.closest('a.doc-link'); if (!a) return; e.preventDefault(); try { await desktop.openReference(a.href); } catch(error) { notify(error.message); } });
try {
  if (!desktop) throw new Error('Launch Clearpath using the desktop application.');
  setReport(await desktop.getDemo(24)); session = await desktop.getSession();
  if (!session.liveAvailable) { $('notice').textContent = 'Live collection needs Windows. You can explore the prototype with sample data here.'; $('notice').hidden=false; }
  try { saved = await desktop.loadScans(); renderHistory(); }
  catch(error) { storageAvailable=false; $('save-button').disabled=true; notify(error.message); }
} catch(e) { $('notice').textContent = `Could not load the prototype: ${e.message}`; $('notice').hidden=false; }
