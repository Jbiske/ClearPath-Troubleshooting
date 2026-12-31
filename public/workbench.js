import {icon} from './icons.js';
import {deviceHealth} from '../lib/health.mjs';

export const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export const date = value => value ? new Date(value).toLocaleString(undefined, {dateStyle:'medium', timeStyle:'short'}) : 'Not available';
export const names = {applications:'Applications', 'windows-update':'Windows Update', networking:'Networking', system:'System'};
export const priority = f => ['error','warning','info'].includes(f.priority) ? f.priority : f.severity === 'attention' ? 'warning' : 'info';
export const signal = kind => `<span class="signal ${kind}">${icon(kind==='warning'?'alert':kind)}</span>`;
const heading = (symbol,label,action='') => `<div class="panel-heading">${icon(symbol)}<h2>${label}</h2>${action}</div>`;
const link = (view,label) => `<button class="text-button" data-view="${view}">${label} ${icon('chevron')}</button>`;
const empty = body => `<div class="empty-state">${body}</div>`;
export function coverage(report) {
  const sources = report?.collectionCoverage || [];
  const complete = sources.filter(row=>row.status==='read' && !row.capped).length;
  return {complete,total:sources.length,limited:sources.length-complete};
}
export function duration(report) {
  if (!report || report.mode==='demo') return '';
  const start = report.history?.findLast(item=>item.kind==='started')?.time;
  const seconds = (Date.parse(report.collectedAt) - Date.parse(start))/1000;
  return seconds>0 ? seconds.toFixed(1)+' s' : '';
}
function meter(value) {
  return Number.isFinite(value) ? `<progress max="100" value="${value}" aria-label="${value}% used"></progress>` : '';
}
function usage(total,free) {
  return Number.isFinite(total) && total>0 && Number.isFinite(free) && free>=0 && free<=total ? Math.round(100*(1-free/total)) : null;
}
function spark(samples,label) {
  const values=(samples || []).filter(Number.isFinite);
  if(values.length<2 || values.length!==samples.length) return '';
  const points=values.map((n,i)=>`${(i*120/(values.length-1)).toFixed(2)},${(32-0.3*Math.min(100,Math.max(n,0))).toFixed(2)}`).join(' ');
  return `<svg role="img" aria-label="${esc(label)} (0–100%): ${esc(values.map(x=>Math.round(x)).join(', '))}" viewBox="0 0 120 34" preserveAspectRatio="none" class="spark"><polyline points="${points}" stroke="currentColor" fill="none" stroke-width="2" vector-effect="non-scaling-stroke"/></svg>`;
}
const gb = n => (n/1073741824).toFixed(1)+' GiB';
export function resources(sample,report) {
  const health=report && deviceHealth(report);
  const disk=health?.volumes.items.find(v=>v.freePercent!==null);
  const boot=health?.inventory.items[0]?.LastBootTime;
  const cpu=sample?.cpu, memory=sample?.memory, storage=sample?.storage;
  const readings=(cpu?.samples || []).map(item=>item.percent);
  const cpuUse=Number.isFinite(readings.at(-1)) ? Math.round(readings.at(-1)) : null;
  const ram=memory?.available ? usage(memory.totalBytes,memory.availableBytes) : null;
  const used=storage?.available ? usage(storage.totalBytes,storage.freeBytes) : usage(disk?.SizeBytes,disk?.FreeBytes);
  const seconds=sample?.uptime?.available ? sample.uptime.seconds : (Date.parse(health?.inventory.collectedAt)-Date.parse(boot))/1000;
  const row=(symbol,title,value,detail,chart='')=>`<div class="reading">${icon(symbol)}<span>${title}</span><strong>${esc(typeof value==='number'?value+'%':value ?? '—')}</strong><small>${esc(detail)}</small>${chart || meter(value)}</div>`;
  const busy=(storage?.activitySamples || []).map(s=>s.busyPercent);
  const sampleCount=values=>{
    const count=values.filter(Number.isFinite).length;
    if(!values.length) return 'Not sampled';
    const expected=sample.requestedSamples ?? values.length;
    return count===expected?count+' samples':count+' / '+expected+' samples';
  };
  const duration=sample?.sampledMs ?? cpu?.elapsedMs;
  return `<div class="resource-strip">
    ${row('cpu','CPU',cpuUse,sampleCount(readings)+(Number.isFinite(duration)?' · '+(duration/1000).toFixed(1)+' s':''),spark(readings,'CPU'))}
    ${row('memory','Memory',ram,ram===null?'Not sampled':gb(memory.availableBytes)+' free')}
    ${row('drive','Storage',used,used===null?'Not sampled':`${storage?.drive || disk?.Drive || ''} ${gb(storage?.available ? storage.freeBytes : disk.FreeBytes)} free`)}
    ${!report ? row('pulse','Disk activity',Number.isFinite(busy.at(-1))?Math.round(busy.at(-1)):null,sampleCount(busy),spark(busy,'Disk activity')):''}
    ${row('clock','Uptime',Number.isFinite(seconds) && seconds>=0?seconds<86400?`${Math.floor(seconds/3600)}h ${Math.floor(seconds%3600/60)}m`:`${Math.floor(seconds/86400)}d ${Math.floor(seconds%86400/3600)}h`:null,'Since last boot')}
  </div>`;
}
function collectorStatus(status,report) {
  const providers=report?.collectionCoverage || [];
  const {complete,total}=coverage(report);
  const row=(name,value,ok,detail)=>`<div class="service-row" title="${esc(detail)}"><span>${esc(name)}</span><span class="${ok?'success':''}"><i></i>${esc(value)}</span></div>`;
  const helpers=status?.collectors?.length?status.collectors:[{name:'Investigation'},{name:'Performance'}];
  return helpers.map(c=>row(c.name,c.status || 'Not checked',c.status==='Ready',c.detail)).join('')+
    row(report?.mode==='demo'?'Sample sources':'Case sources',total?`${complete} / ${providers.length} complete`:'Not collected',total && complete===total,'Excludes capped and partial sources');
}
function timeline(findings,report) {
  const keys=new Set(findings.flatMap(f=>[...f.evidence.map(e=>e.eventKey),...(f.successEventKeys || [])]));
  const events=(report?.events || []).filter(e=>keys.has(e.eventKey))
    .sort((a,b)=>Date.parse(a.time)-Date.parse(b.time)).slice(-6);
  if(!events.length) return empty('No significant events to plot in this collection.');
  return `<div class="event-track">${events.map(e=>{
    const f=findings.find(f=>f.evidence.some(item=>item.eventKey===e.eventKey));
    const label=e.outcome==='success'?(e.component || e.provider)+' · success':f?.title || e.provider;
    const time=new Date(e.time).toLocaleString(undefined,{month:'short',day:'numeric',hour:'numeric',minute:'2-digit'});
    return `<button data-event="${esc(e.eventKey)}" title="${esc(label)}" class="${e.outcome==='success'?'success':f?priority(f):'info'}"><time>${esc(time)}</time><i></i><strong>${esc(label)}</strong><small>Event ${esc(e.id)}</small></button>`;
  }).join('')}</div>`;
}
export function overview(report,status,standalone) {
  const {complete,total}=coverage(report);
  const snapshot=report?.performance || (!report ? standalone : undefined);
  const findings=(report?.findings || []).filter(f=>!f.noise && f.severity!=='background' && !['context','unknown'].includes(f.status));
  const ranked=findings.filter(f=>f.status!=='recovery-observed').sort((a,b)=>a.relevance.rank-b.relevance.rank ||
    ['error','warning','info'].indexOf(priority(a))-['error','warning','info'].indexOf(priority(b)));
  const counter=(symbol,label,value,kind='')=>`<div class="counter ${value==='—' || value===0?'neutral':kind}">${icon(symbol)}<strong>${esc(value)}</strong><span>${label}</span></div>`;
  const count=kind=>report?findings.filter(f=>priority(f)===kind).length:'—';
  const list=ranked.slice(0,4).map(f=>`<button class="finding-row" title="${esc(f.meaning)}" data-inspect="${esc(f.id)}">
    ${signal(priority(f))}<span><strong>${esc(f.title)}</strong><small>${esc(f.meaning)}</small></span>
    <span class="occurrence">${esc(names[f.category] || f.category)}<small>${esc(f.count)} occurrence${f.count===1?'':'s'}</small></span>${icon('chevron')}</button>`).join('');
  const next=ranked.filter(f=>f.steps?.length).slice(0,3).map((f,i)=>`<button class="recommendation" title="${esc(f.steps[0])}" data-inspect="${esc(f.id)}">
    <b>${i+1}</b><span><strong>${esc(f.steps[0])}</strong><small>${esc(f.title)} · ${esc(f.count)} recorded</small></span>${icon('chevron')}</button>`).join('');
  return `<div class="counters panel" aria-label="Interpreted findings, completed sources and case status" title="Counts include non-background findings, including recovery observations. Each source must be fully read to count.">
    ${counter('error','Errors',count('error'),'error')}${counter('alert','Warnings',count('warning'),'warning')}${counter('info','Informational',count('info'),'info')}
    ${counter('layers','Sources collected',total?`${complete}/${total}`:'—',total && total===complete?'success':'')}
    ${counter('clock',duration(report)?'Scan duration':'Collection',duration(report) || (report?.mode==='demo'?'Sample':report?.status || 'No scan'))}
  </div>
  <div class="overview-grid">
    <div class="panel">${heading('list','Active Findings',link('investigation','View all'))}
      ${list || empty(report?'No active findings in the available evidence. Review coverage before ruling out a problem.':'<strong>No investigation open</strong><p>Run a Quick Scan or choose a symptom to investigate.</p><button class="text-button" data-sample>Explore a sample investigation →</button>')}</div>
    <div class="panel">${heading('arrow','Recommended Next Steps')}
      ${next || empty(report?'Check the source coverage and verify the reported symptom.':'Select a profile in Investigate to focus collection on a reported symptom.')}</div>
    <div class="panel">${heading('pulse','System Resources',link('performance','Performance'))}
      <div class="resource-strip-wrap">${resources(snapshot,report || {})}</div>
      <p class="resource-note">${(report || snapshot)?`${report?'Case snapshot':'Performance check'} · ${esc(date(snapshot?.collectedAt || report?.collectedAt))} · ${esc(report?.device?.name || snapshot?.device?.name)}`:'Run a performance check or a Slow computer investigation for readings.'}</p></div>
    <div class="panel">${heading('service','Collector Status',link('diagnostics','Diagnostics'))}${collectorStatus(status,report)}</div>
    <div class="panel wide">${heading('history','Event Timeline',report?'<button class="text-button" data-timeline>Full timeline '+icon('chevron')+'</button>':'')}${timeline(findings,report)}</div>
  </div>`;
}
