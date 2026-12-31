import {CHECK_VERSION,checkById,initialAssessment,relevantChecks,STRENGTHS,SYMPTOMS} from '../lib/guidance.mjs';
import {validateNetworkInput} from '../lib/network-checks.mjs';
import {caseStatusName,profileById} from '../lib/profiles.mjs';
import {date,esc} from './workbench.js';

const $=id=>document.getElementById(id);
const lines=values=>values.map(s=>`<li>${esc(s)}</li>`).join('');
const latest=row=>row.symptoms?.at(-1)?.assessments || row.assessments;
const status=row=>({read:'Completed',partial:'Partial',cancelled:'Cancelled',error:'Failed',unavailable:'Unavailable'})[row.status];
const duration=row=>(row.durationMs/1000).toFixed(2)+' s';
function reasoning(a) {
  return `<div class="reasoning"><strong>${esc(a.lead)}</strong><div class="guide-strength ${esc(a.strength)}">${esc(STRENGTHS[a.strength])}</div>
    <div class="guide-pair"><div><b>Supporting evidence</b><ul>${lines(a.supporting.length?a.supporting:['No direct support in this observation.'])}</ul></div>
    <div><b>Contradictory evidence</b><ul>${lines(a.contrary.length?a.contrary:['None identified in this observation.'])}</ul></div></div>
    <p><b>Still uncertain</b> · ${esc(a.uncertainty)}</p><p><b>Verify</b> · ${esc(a.verification)}</p></div>`;
}
export function inspectorGuide(session,f,prior) {
  const row=session.guidedChecks?.findLast(r=>r.findingId===f.id && r.caseCollectedAt===session.collectedAt);
  const check=relevantChecks(session,f)[0];
  return `<h3>Evidence assessment</h3>${reasoning(initialAssessment(f))}
    ${row?`<h3>${esc(checkById(row.checkId).name)} · ${esc(date(row.completedAt))}</h3>${reasoning(latest(row)[0])}`:''}
    ${!prior?`<button class="button primary" data-guide-finding="${esc(f.id)}">Review next check · ${esc(check.name)}</button>`:''}`;
}
function resultMarkup(row) {
  const symptom=row.symptoms?.at(-1)?.value || 'unknown';
  return `<div class="check-result">
    <div class="guide-heading"><h3>${esc(checkById(row.checkId).name)}</h3><span>${status(row)} · ${duration(row)} · ${esc(date(row.completedAt))}</span></div>
    <p>${esc(row.findingTitle || 'Case check')}${row.input.preset?' · '+esc(row.input.preset)+' sample':''} · From collection ${esc(date(row.caseCollectedAt))}</p>
    <h3>Observed evidence</h3><ul>${lines(row.facts.length?row.facts:['No usable readings returned.'])}</ul>
    <p><b>Interpretation</b> · ${esc(row.interpretation)}</p>
    ${row.evidence.trends?`<label class="guide-response">Did the symptom occur during this sample?
      <select id="guide-symptom" data-sample-id="${esc(row.id)}">${Object.entries(SYMPTOMS).map(([v,l])=>`<option value="${v}" ${symptom===v?'selected':''}>${l}</option>`).join('')}</select></label>`:''}
    <h3>Updated assessment</h3>${latest(row).map((a,i)=>i?`<details><summary>${esc(a.lead)} · ${esc(STRENGTHS[a.strength])}</summary>${reasoning(a)}</details>`:reasoning(a)).join('')}
    <details ${row.status==='read'?'':'open'}><summary>Coverage and limitations · ${row.coverage.length} sources</summary>
      <ul>${lines(row.coverage.map(s=>s.name+' · '+s.status+' · '+s.count+' returned'+(s.capped?' · capped':'')+(s.error?' · '+s.error.code+' · '+s.error.message:'')))}</ul>
      <ul>${lines(row.limitations)}</ul></details>
    <details><summary>Technical evidence and earlier assessments</summary><pre>${esc(JSON.stringify(row,null,2))}</pre></details>
    <button class="text-button" data-result-tab="notes">Record an action or verification</button></div>`;
}
function fields(check) {
  if(check.id==='performance.sample')return `<label>Duration<select id="guide-preset"><option value="quick">Quick · 5 s</option><option value="standard">Standard · 30 s</option><option value="extended">Extended · 60 s</option></select></label>`;
  if(!check.activeNetwork)return '';
  const tcp=check.id==='network.tcp';
  return `<label>${check.id==='network.ping'?'Gateway IPv4':tcp?'Hostname or IPv4':'Hostname'}<input id="guide-host" required maxlength="253" autocomplete="off" spellcheck="false"></label>
    ${tcp?'<label>Port<input id="guide-port" required type="number" min="1" max="65535" step="1"></label>':''}`;
}
export function initGuided({api,locked,lock,update,annotate,toast}) {
  let session,finding,key,choice,shown,timer,stage,preset='quick';
  const root=$('guided');
  function sync() {
    const demo=session?.mode!=='live' || !api;
    for(const item of root.querySelectorAll('form input,form button,form select,#guide-symptom'))item.disabled=demo || locked();
    if($('guide-history'))$('guide-history').disabled=locked();
    if($('guide-run') && session?.guidedChecks?.length>=40)$('guide-run').disabled=true;
  }
  function display(data,f) {
    if(timer)return;
    session=data;finding=f;
    const group=session.id+'|'+session.collectedAt+'|'+(f?.id || '');
    if(key!==group){
      key=group;choice=undefined;preset='quick';
      shown=session.guidedChecks?.findLast(r=>r.findingId===f?.id && r.caseCollectedAt===session.collectedAt)?.id;
    }
    const checks=relevantChecks(session,f);
    const check=checks.find(c=>c.id===choice) || checks[0];
    choice=check.id;
    const rows=(session.guidedChecks || []).slice().reverse();
    const row=rows.find(r=>r.id===shown);
    const network=check.id.startsWith('network.');
    const options=active=>checks.filter(c=>c.id.startsWith('network.')===active).map(c=>`<option value="${c.id}" ${c===check?'selected':''}>${esc(c.name)}${c===checks[0]?' · Recommended':''}</option>`).join('');
    const net=options(true);
    root.innerHTML=`<div class="guide-heading"><h2>${network?'Network diagnostics':'Guided troubleshooting'}</h2>
      <span>${session.mode==='demo'?'Sample · checks disabled':check.activeNetwork?'Active network test · confirmation required':'Read-only · This PC'}</span></div>
      <div class="guide-target">${f?`<button class="text-button" data-finding="${esc(f.id)}">${esc(f.title)}</button> · `:''}${esc(session.problemDescription || profileById(session.profileId)?.name || 'General investigation')}</div>
      <form id="guide-form"><label>Diagnostic check<select id="guide-check"><optgroup label="Local diagnostics">${options(false)}</optgroup>${net?`<optgroup label="Network diagnostics">${net}</optgroup>`:''}</select></label>
        ${fields(check)}<button id="guide-run" type="submit" class="button primary">${check.activeNetwork?'Review target…':'Run check'}</button></form>
      <p>${esc(check.description)} ${esc(check.duration)}</p>
      ${check.activeNetwork?`<p class="warning">${esc(check.input)} ${esc(check.limits)}</p>`:''}
      <details><summary>${f?'Possible explanation and check details':'Check details and limitations'}</summary>
        ${f?reasoning(initialAssessment(f)):''}<p>${esc(check.permissions)} · ${esc(check.limits)}</p>
        <p>${esc(check.sources.join(' · '))}</p><ul>${lines(check.limitations)}</ul></details>
      <div id="guide-progress" hidden><span role="status" id="guide-stage"></span><button class="button" id="guide-stop">Cancel check</button></div>
      ${rows.length?`<label class="guide-history">Case checks · ${rows.length} of 40
        <select id="guide-history"><option value="">Choose a result</option>${rows.map((r,i)=>`<option value="${esc(r.id)}" ${r===row?'selected':''}>#${rows.length-i} · ${esc(checkById(r.checkId).name)} · ${status(r)} · ${esc(date(r.completedAt))}</option>`).join('')}</select></label>
        ${row?resultMarkup(row):''}`:''}
      ${rows.length>=40?'<p class="warning">Check limit reached. Export this case before starting another.</p>':''}`;
    if($('guide-preset'))$('guide-preset').value=preset;
    sync();
  }
  function tick() {
    $('guide-stage').textContent=stage+' · '+Math.floor((performance.now()-tick.started)/1000)+' s';
  }
  api?.onCheckProgress?.(s=>{if(timer){stage=s;tick();}});
  root.addEventListener('change',e=>{
    if(e.target.id==='guide-preset')preset=e.target.value;
    if(e.target.id==='guide-check'){choice=e.target.value;shown=session.guidedChecks?.findLast(r=>r.findingId===finding?.id && r.checkId===choice)?.id;display(session,finding);$('guide-check').focus();}
    if(e.target.id==='guide-history'){shown=e.target.value;display(session,finding);$('guide-history').focus();}
    if(e.target.id==='guide-symptom')annotate({type:'check-symptom',checkRunId:e.target.dataset.sampleId,symptom:e.target.value});
  });
  root.addEventListener('click',async e=>{
    if(e.target.id==='guide-stop') {
      try{if((await api.cancel()).accepted){stage='Cancelling';e.target.disabled=true;}}catch(error){toast(error.message);}
    }
  });
  root.addEventListener('submit',async e=>{
    e.preventDefault();
    if(locked() || session.mode!=='live')return;
    const check=checkById(choice);
    try {
      const input=check.activeNetwork?validateNetworkInput(choice,{host:$('guide-host').value.trim(),...($('guide-port')?{port:$('guide-port').valueAsNumber}:{})}):
        choice==='performance.sample'?{preset:$('guide-preset').value}:{};
      const request={version:CHECK_VERSION,sessionId:session.id,checkId:choice,input,...(finding?{findingId:finding.id}:{})};
      stage=check.activeNetwork?'Waiting for approval':'Starting check';tick.started=performance.now();
      timer=setInterval(tick,1000);lock(true);tick();$('guide-progress').hidden=false;
      const {session:updated,result}=await api.runCheck(request);
      if(result) {
        shown=result.id;
        clearInterval(timer);timer=undefined;
        update(updated);
        root.querySelector('.check-result')?.scrollIntoView({block:'nearest'});
        toast('Check recorded · '+status(result)+' · '+duration(result));
      } else toast('Check declined. No network request sent.');
    } catch(error){toast(error.message);}
    finally {
      clearInterval(timer);timer=undefined;
      $('guide-progress').hidden=true;$('guide-stop').disabled=false;lock(false);
    }
  });
  function focus(id) {
    if(timer)return;
    if(id){shown=id;display(session,finding);}
    const target=id?$('guide-history'):$('guide-check');
    target?.focus({preventScroll:true});
    (id?target:root)?.scrollIntoView({block:'start'});
  }
  return {display,focus,sync};
}

export function caseActivity(session) {
  const items=[];
  const previous=new Set((session.runs?.at(-1)?.findings || []).map(f=>f.id));
  for(const f of session.findings)items.push({time:session.collectedAt,label:previous.has(f.id)?'Finding observed again':'Finding recorded',title:f.title,finding:f.id});
  for(const row of session.guidedChecks || []) {
    items.push({time:row.completedAt,label:'Diagnostic check · '+status(row),title:checkById(row.checkId).name+' · '+duration(row),run:row.id});
    for(const entry of row.symptoms || [])items.push({time:entry.at,label:'Sample annotation',title:SYMPTOMS[entry.value],run:row.id});
  }
  for(const note of session.caseNotes || [])items.push({time:note.at,label:note.type==='case-status'?caseStatusName(note.status):'Technician '+note.type,title:note.text || 'Case status recorded'});
  for(const h of session.history || [])if(['step','review'].includes(h.kind))items.push({time:h.time,label:'Checklist',title:h.detail});
  return items;
}
export function activityMarkup(item,clock) {
  const button=item.run || item.finding;
  const attr=item.run?`data-check-run="${esc(item.run)}"`:item.finding?`data-finding="${esc(item.finding)}"`:'';
  const tag=button?'button':'div';
  return `<${tag} class="timeline-row workbench-entry" ${attr}><time class="timeline-time">${esc(clock(item.time))}</time>
    <span class="timeline-dot"></span><span class="timeline-body"><strong>${esc(item.title)}</strong><span>EventTrail · ${esc(item.label)}</span></span></${tag}>`;
}
