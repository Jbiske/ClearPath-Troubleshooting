import { icon } from './icons.js';
import { buildReport } from './report.js';
const $=id=>document.getElementById(id);
const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const date=value=>value?new Date(value).toLocaleString(undefined,{dateStyle:'medium',timeStyle:'medium'}):'Not available';
const api=window.clearpath;
const names={applications:'Applications','windows-update':'Windows Update',networking:'Networking',system:'System context'};
const states={'recovery-observed':'Later success recorded','failure-after-success':'Failure after success','no-recovery-observed':'No recovery collected',context:'Context',unknown:'Outcome unclassified'};
let report,saved=[],mode='targeted',manual=false,busy=false,saving=false,view='investigation',planVersion=0,evidenceLimit=80,detailId,detailLimit=20;
document.querySelectorAll('[data-icon]').forEach(el=>el.innerHTML=icon(el.dataset.icon));
const checkboxes=[...document.querySelectorAll('.module-options input')];
function notify(message,error=false) { $('notice').textContent=message;$('notice').hidden=false;$('notice').classList.toggle('coverage-error',error); }
function toast(message) { $('toast').textContent=message;$('toast').hidden=false;clearTimeout(toast.timer);toast.timer=setTimeout(()=>$('toast').hidden=true,4500); }
function request() { const input={mode,problemDescription:$('problem').value.trim(),hours:Number($('hours').value)};if(manual)input.categories=checkboxes.filter(c=>c.checked).map(c=>c.value);return input; }
async function updatePlan() {
  const version=++planVersion,input=request();
  if(!input.problemDescription && mode==='targeted') { $('selection-reason').textContent=manual?'Manual module selection. Add the problem description before collecting.':'Describe the problem to suggest modules, or choose them yourself.';if(!manual)checkboxes.forEach(c=>c.checked=false);return; }
  if(manual && !input.categories.length) { $('selection-reason').textContent='Select at least one module, or use suggested modules.';return; }
  try { const plan=await api.getPlan(input);if(version!==planVersion)return;if(!manual)checkboxes.forEach(c=>c.checked=plan.categories.includes(c.value));$('selection-reason').textContent=`${plan.method==='manual'?'Manual selection':plan.method==='fallback'?'No keywords matched — core modules selected for exploration':plan.method==='general'?'General scan': 'Suggested from your description'}: ${plan.reasons.map(r=>`${names[r.moduleId]} — ${r.reason}`).join(' · ')}`; }
  catch(error) { if(version===planVersion)$('selection-reason').textContent=error.message; }
}
function setMode(value) { mode=value;manual=false;$('problem').required=mode==='targeted';$('problem').placeholder=mode==='targeted'?'For example: Outlook crashes when I open an email, and Wi-Fi keeps disconnecting.':'Optional: describe a symptom to keep with the general scan.';for(const key of ['targeted','general']){$(`${key}-mode`).classList.toggle('active',mode===key);$(`${key}-mode`).setAttribute('aria-pressed',String(mode===key));}$('mode-help').textContent=mode==='targeted'?'Describe the affected app or feature and what goes wrong. Keywords suggest diagnostic modules; you can change them below.':'Check all diagnostic modules for general context. Findings still need to match an actual symptom.';updatePlan(); }
function setBusy(value) { busy=value;$('scan-progress').hidden=!value;document.querySelectorAll('#investigation-form button,#investigation-form input,#investigation-form textarea,#investigation-form select').forEach(el=>el.disabled=value);for(const id of ['rerun-button','save-button','export-button','clear-history'])$(id).disabled=value;$('cancel-button').disabled=false;$('cancel-button').textContent='Cancel collection';if(value)$('scan-progress').scrollIntoView({block:'start'}); }
async function collect(input,example=false) {
  if(busy)return;
  if(input.mode==='targeted' && !input.problemDescription)return notify('Describe the problem before investigating.',true);
  if(input.categories && !input.categories.length)return notify('Select at least one diagnostic module.',true);
  $('notice').hidden=true;
  try {
    if(!example) {setBusy(true);$('module-progress').textContent='Preparing diagnostic modules…';}
    const data=await (example?api.getDemo(input):api.investigate(input));setReport(data);
    if(data.status==='cancelled')notify('Collection cancelled. Evidence from completed modules is retained.');
    else if(['partial','failed'].includes(data.status))notify('Collection is incomplete. Review source errors and limitations before drawing conclusions.',true);
    else if(example)notify('Sample investigation loaded. These events are illustrative; no device data was read.');
  } catch(error) {notify(error.message,true);} finally {if(!example)setBusy(false);}
}
function setReport(data) {report=data;evidenceLimit=80;detailId=undefined;$('detail-dialog').close();$('investigation-result').hidden=false;render();setView('investigation');$('investigation-result').scrollIntoView({block:'start'});}
function render() {
  if(!report)return;
  $('nav-count').textContent=report.events.length;
  $('mode-tag').textContent=report.mode==='demo'?'SAMPLE DATA':'DEVICE EVIDENCE';$('result-status').textContent=report.status;$('result-problem').textContent=report.problemDescription||'General device health scan';$('result-window').textContent=`${report.device.name} · ${date(report.timeWindow.start)} → ${date(report.timeWindow.end)} · ${report.diagnosticCategories.map(id=>names[id]).join(', ')}`;
  const relevant=report.findings.filter(f=>f.relevance.rank<=1 && !['context','unknown'].includes(f.status));
  $('metrics').innerHTML=[[relevant.length,'Relevant failure groups','Compare to the symptom'],[report.findings.filter(f=>f.status==='recovery-observed').length,'Later successes recorded','Successful attempts, not a health verdict'],[report.events.length,'Unique events retained','Full evidence remains available']].map(([count,label,caption])=>`<div class="metric"><div><span>${esc(label)}</span><strong>${count}</strong><span class="metric-caption">${esc(caption)}</span></div></div>`).join('');
  $('summary').innerHTML='<h2>Investigation summary</h2>'+[['evidence','Relevant evidence'],['explanations','Plausible explanations'],['nextSteps','Targeted next steps']].map(([key,title])=>`<div class="summary-section"><h3>${title}</h3>${report.summary[key].length?`<ul>${report.summary[key].map(item=>`<li>${item.findingId?`<button class="summary-link" data-finding="${esc(item.findingId)}">${esc(item.text)}</button>`:esc(item.text)}</li>`).join('')}</ul>`:'<p>No specific lead was established in the collected evidence.</p>'}</div>`).join('')+`<details class="summary-section" ${report.status!=='completed'?'open':''}><summary>Unknowns and limitations (${report.summary.unknowns.length})</summary><ul>${report.summary.unknowns.map(text=>`<li>${esc(text)}</li>`).join('')}</ul></details>`;
  $('sources').innerHTML=report.diagnosticCategories.map(id=>`<div class="coverage-item"><strong>${esc(names[id])} · ${esc(report.moduleProgress.find(m=>m.moduleId===id)?.status||'unknown')}</strong><p>${esc(report.selection.reasons.find(r=>r.moduleId===id)?.reason||'')}</p></div>`+report.collectionCoverage.filter(c=>c.moduleId===id).map(c=>`<div class="coverage-item"><strong>${esc(c.name)}</strong><p>${esc(c.kind==='snapshot'?'Local snapshot':c.log||'Event source')} · ${esc(c.status)} · ${c.count||0} entries${c.capped?' · limit reached':''}</p>${c.error?`<p class="coverage-error">${esc(c.error.code)}: ${esc(c.error.message)}</p><details><summary>Error details</summary><pre>${esc(JSON.stringify(c.error,null,2))}</pre></details>`:''}${c.reason?`<p>${esc(c.reason)}</p>`:''}${c.filter?`<details><summary>Query scope${c.limit?` · cap ${c.limit}`:''}</summary><pre>${esc(JSON.stringify(c.filter,null,2))}</pre></details>`:''}</div>`).join('')).join('');
  $('snapshots').innerHTML=report.snapshots.length?report.snapshots.map(s=>`<details class="coverage-item"><summary>${esc(s.name)}</summary><p>Collected ${esc(date(s.collectedAt))}; current configuration only.</p><pre>${esc(JSON.stringify(s.details,null,2))}</pre></details>`).join(''):'<p class="empty-state">No configuration snapshots collected.</p>';
  $('activity').innerHTML=`<p class="muted">${report.runs.length} prior run summary(s). Detailed evidence belongs to this run.</p>`+report.history.slice(-8).reverse().map(h=>`<div class="activity-item"><time>${esc(date(h.time))}</time>${esc(h.detail)}</div>`).join('')+`<details><summary>Full activity and prior runs</summary><pre>${esc(JSON.stringify({history:report.history,runs:report.runs},null,2))}</pre></details>`;
  renderFindings();renderEvidence();
}
function renderFindings() {
  if(!report)return;const q=$('finding-search').value.toLowerCase(),cat=$('category').value;
  const results=report.findings.filter(f=>(cat==='all'||f.category===cat)&&($('show-context').checked||f.severity!=='background')&&(!q||`${f.title} ${f.component} ${f.evidence.map(e=>`${e.provider} ${e.id} ${e.message}`).join(' ')}`.toLowerCase().includes(q)));
  $('findings').innerHTML=results.length?results.map(f=>`<button class="finding-card" data-finding="${esc(f.id)}"><span class="finding-icon ${f.severity==='attention'?'amber':'blue'}">${icon(f.category==='applications'?'app':f.category==='windows-update'?'update':'info')}</span><div class="finding-main"><span class="finding-status ${esc(f.status)}">${esc(states[f.status])}</span><h3>${esc(f.title)}</h3><p>${esc(f.summary)}</p><div class="finding-meta"><span>${esc(f.relevance.label)}</span><span>${f.count} ${f.status==='context'?'context':f.status==='unknown'?'unclassified':'failure'} event(s)</span><span>Latest ${esc(date(f.lastSeen))}</span>${report.notes.reviewed.includes(f.id)?'<span>Reviewed</span>':''}</div></div><span>${icon('arrow')}</span></button>`).join(''):'<p class="empty-state">No findings match these filters. Check original evidence, collection coverage, or enable background context. An empty result does not establish a healthy device.</p>';
}
function rawEvent(e,open=false) {
  return `<details class="raw-event" ${open?'open':''}><summary>${esc(e.provider)} · ID ${e.id} · ${esc(date(e.time))} · ${esc(e.outcome)}</summary><dl class="detail-meta">${[['Event key',e.eventKey],['Log',e.log],['Source',e.sourceName||e.moduleId],['Record ID',e.recordId],['Time (UTC)',e.time],['Level',e.level],['Activity ID',e.activityId||'Not supplied']].map(([key,value])=>`<dt>${key}</dt><dd>${esc(value)}</dd>`).join('')}</dl>${e.truncatedFields?.length?`<p class="coverage-error">Truncated: ${esc(e.truncatedFields.join(', '))}</p>`:''}${e.renderError?`<p class="coverage-error">Message rendering error: ${esc(e.renderError)}</p>`:''}<h3>Original message</h3><pre>${esc(e.message||'(No rendered message)')}</pre><h3>Named event fields</h3><pre>${esc(JSON.stringify(e.data,null,2))}</pre><h3>Ordered event properties</h3><pre>${esc(JSON.stringify(e.properties,null,2))}</pre><h3>Raw XML</h3><pre>${esc(e.xml||'(Not collected in this report)')}</pre><details><summary>All raw and normalized details</summary><pre>${esc(JSON.stringify(e,null,2))}</pre></details></details>`;
}
function showFinding(id,reset=true) {
  const f=report?.findings.find(f=>f.id===id);if(!f)return;detailId=id;if(reset)detailLimit=20;
  const related=report.correlations.filter(c=>c.findingIds.includes(f.id));
  $('detail-content').innerHTML=`<span class="finding-status ${esc(f.status)}">${esc(states[f.status])}</span><h2>${esc(f.title)}</h2><p>${esc(f.certainty)} · ${f.count} ${f.status==='context'?'context':f.status==='unknown'?'unclassified':'failure'} event(s)</p><h3>What this means</h3><p>${esc(f.meaning)}</p><h3>Why it is relevant</h3><p>${esc(f.relevance.reason)}</p><h3>Recovery evidence</h3><p>${f.status==='recovery-observed'?'A matching success followed the latest failure. It shows a successful attempt, not proof that the reported symptom is resolved.':f.status==='failure-after-success'?'A matching success was followed by another failure. Check the latest attempt and the current symptom.':f.status==='context'?'This entry is context, not a confirmed fault.':'No matching later success was collected. This may reflect collection scope, missing logs, or a failure without a recorded recovery. It does not prove a current fault.'}</p><h3>Structured symptom</h3><pre>${esc(JSON.stringify(f.structured,null,2))}</pre>${related.length?`<h3>Related evidence — causation not established</h3>${related.map(c=>`<p>${esc(c.reason)}</p>${c.findingIds.filter(fid=>fid!==f.id).map(fid=>`<button class="text-button" data-finding="${esc(fid)}">${esc(report.findings.find(other=>other.id===fid)?.title||'Related finding')}</button>`).join('')}`).join('')}`:''}<h3>Targeted manual steps</h3>${f.steps.map((step,i)=>`<label class="manual-step"><input type="checkbox" data-step="${i}" ${report.notes.tried[id]?.includes(i)?'checked':''}><span>${esc(step)}</span></label>`).join('')}<p>Checking a step records that you tried it. It does not mark the problem fixed. Save the investigation to retain notes after closing.</p><button id="review-finding" class="button secondary" ${report.notes.reviewed.includes(id)?'disabled':''}>${report.notes.reviewed.includes(id)?'Reviewed':'Mark reviewed'}</button>${f.link?` <button class="text-button" data-reference="${esc(f.link)}">Microsoft reference ↗</button>`:''}<h3>Original evidence (${f.evidence.length})</h3><p>Includes matched successes and any later failures used to assess recovery. Timestamps are displayed locally; exact UTC values remain in the details.</p>${f.evidence.slice(0,detailLimit).map(e=>rawEvent(e)).join('')}${f.evidence.length>detailLimit?'<button id="more-detail" class="button secondary">Load more evidence</button>':''}`;
  if(!$('detail-dialog').open)$('detail-dialog').showModal();
}
function renderEvidence() {
  const q=$('evidence-search').value.toLowerCase();const list=(report?.events||[]).filter(e=>!q||`${e.id} ${e.provider} ${e.log} ${e.component} ${e.message}`.toLowerCase().includes(q));
  $('evidence-list').innerHTML=!report?'<p class="empty-state">Start an investigation or open a saved one to see evidence.</p>':list.length?list.slice(0,evidenceLimit).map(e=>`<button class="evidence-row" data-event="${esc(e.eventKey)}"><strong>${esc(e.provider)} · ID ${e.id} · ${esc(e.component||'Component unknown')}</strong><span>${esc(date(e.time))} · ${esc(e.outcome)} · ${esc(e.log)}</span></button>`).join(''):'<p class="empty-state">No matching evidence. Review collection coverage before ruling out a cause.</p>';
  $('more-evidence').hidden=list.length<=evidenceLimit;
}
function renderHistory() { $('history-list').innerHTML=saved.length?saved.map(s=>`<button class="history-card" data-saved="${esc(s.id)}"><strong>${esc(s.problemDescription||'General device health scan')}</strong><p>${s.mode==='demo'?'SAMPLE · ':''}${esc(s.status)} · ${esc(date(s.collectedAt||s.updatedAt))} · ${s.events?.length||0} events · ${s.history?.length||0} activity entries</p></button>`).join(''):'<p class="empty-state">No saved investigations. Save a completed or partial investigation to keep its evidence and notes here.</p>'; }
function setView(next) {window.scrollTo({top:0});view=next;for(const name of ['investigation','evidence','history'])$(`${name}-view`).hidden=name!==view;document.querySelectorAll('[data-view]').forEach(el=>el.classList.toggle('active',el.dataset.view===view));$('page-name').textContent=view[0].toUpperCase()+view.slice(1);if(view==='history')renderHistory();if(view==='evidence')renderEvidence();}
async function note(action) { try {report=await api.note({sessionId:report.id,findingId:detailId,...action});render();if(action.type==='review')showFinding(detailId,false);} catch(error) {toast(error.message);if(detailId)showFinding(detailId,false);} }
$('investigation-form').addEventListener('submit',event=>{event.preventDefault();collect(request());});
$('problem').addEventListener('input',()=>{clearTimeout(updatePlan.timer);++planVersion;updatePlan.timer=setTimeout(updatePlan,180);});
$('hours').addEventListener('change',updatePlan);
checkboxes.forEach(c=>c.addEventListener('change',()=>{manual=true;updatePlan();}));
$('suggest-modules').onclick=()=>{manual=false;updatePlan();};
$('targeted-mode').onclick=()=>setMode('targeted');$('general-mode').onclick=()=>setMode('general');
$('demo-button').onclick=()=>{const input=request();if(input.mode==='targeted'&&!input.problemDescription){input.problemDescription='Outlook crashes when Wi-Fi disconnects; Windows updates also fail.';$('problem').value=input.problemDescription;manual=false;delete input.categories;updatePlan();}collect(input,true);};
$('rerun-button').onclick=()=>{if(report)collect({mode:report.scanMode,problemDescription:report.problemDescription,hours:report.timeWindow.hours,categories:report.diagnosticCategories,sessionId:report.id});};
$('cancel-button').onclick=async()=>{try {const result=await api.cancel();if(result.accepted){$('cancel-button').disabled=true;$('cancel-button').textContent='Cancelling…';}}catch(error){notify(error.message,true);}};
$('save-button').onclick=async()=>{if(!report||saving)return;saving=true;$('save-button').disabled=true;try{saved=await api.saveInvestigation(report.id);renderHistory();toast('Investigation saved on this device.');}catch(error){notify(error.message,true);}finally{saving=false;$('save-button').disabled=busy;}};
$('export-button').onclick=async()=>{if(!report)return;try {const result=await api.exportReport({name:`clearpath-${report.mode}-${new Date().toISOString().slice(0,10)}.md`,text:buildReport(report)});if(result.saved)toast('Evidence report exported.');}catch(error){notify(error.message,true);}};
$('clear-history').onclick=async()=>{try{saved=await api.clearHistory();renderHistory();toast('Saved history cleared. The current investigation remains open.');}catch(error){notify(error.message,true);}};
for(const id of ['category','finding-search','show-context'])$(id).addEventListener(id==='finding-search'?'input':'change',renderFindings);
$('evidence-search').oninput=()=>{evidenceLimit=80;renderEvidence();};$('more-evidence').onclick=()=>{evidenceLimit+=80;renderEvidence();};
$('close-detail').onclick=()=>$('detail-dialog').close();$('close-info').onclick=()=>$('info-dialog').close();$('how-button').onclick=()=>$('info-dialog').showModal();
$('detail-content').addEventListener('change',event=>{const step=event.target.dataset.step;if(step!==undefined)note({type:'step',step:Number(step),checked:event.target.checked});});
document.addEventListener('click',async event=>{
  const el=event.target.closest('button');if(!el)return;
  if(el.dataset.view)setView(el.dataset.view);
  if(el.dataset.finding)showFinding(el.dataset.finding);
  if(el.dataset.event){const e=report.events.find(e=>e.eventKey===el.dataset.event);detailId=undefined;$('detail-content').innerHTML=`<h2>Original event evidence</h2>${rawEvent(e,true)}`;$('detail-dialog').showModal();}
  if(el.dataset.saved){if(busy)return toast('Wait for collection to finish before opening another investigation.');try {setReport(await api.openInvestigation(el.dataset.saved));$('problem').value=report.problemDescription;$('hours').value=report.timeWindow.hours;setMode(report.scanMode);manual=true;checkboxes.forEach(c=>c.checked=report.diagnosticCategories.includes(c.value));updatePlan();}catch(error){notify(error.message,true);}}
  if(el.dataset.reference)try{await api.openReference(el.dataset.reference);}catch(error){toast(error.message);}
  if(el.id==='review-finding')note({type:'review'});
  if(el.id==='more-detail'){detailLimit+=20;const scroll=$('detail-dialog').scrollTop;showFinding(detailId,false);$('detail-dialog').scrollTop=scroll;}
});
if(!api) {notify('Open Clearpath using the desktop launcher. The isolated desktop bridge is unavailable.',true);$('investigate-button').disabled=true;$('demo-button').disabled=true;}
else {
  api.onProgress(progress=>{if(!busy)return;$('module-progress').innerHTML=progress.moduleProgress.map(m=>`<div class="progress-row ${esc(m.status)}"><span>${esc(names[m.moduleId])}</span><span>${esc(m.status)}${m.eventCount!==undefined?` · ${m.eventCount} events`:''}${m.error?` · ${esc(m.error.message)}`:''}</span></div>`).join('');});
  api.getSession().then(session=>{$('version').textContent=`Desktop · v${session.version}`;if(!session.liveAvailable){$('investigate-button').disabled=true;notify('Live collection requires Windows. Sample investigations remain available.');}}).catch(error=>notify(error.message,true));
  api.loadScans().then(scans=>{saved=scans;renderHistory();}).catch(error=>notify(error.message,true));
}
renderEvidence();renderHistory();
