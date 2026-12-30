import {esc, names, coverage, date} from './workbench.js';

const $ = id=>document.getElementById(id);
const levels = ['Log always','Critical','Error','Warning','Information','Verbose'];
export const level=e=>levels[e.level] || 'Unknown';
const options=(values,label)=>`<option value="">All ${label}</option>`+values.map(([value,name])=>`<option value="${esc(value)}">${esc(name)}</option>`).join('');
const distinct=values=>[...new Set(values)].sort().map(v=>[v,v]);
const day=value=>{
  const d=new Date(value);
  return isNaN(d)?'':new Date(d.getTime()-d.getTimezoneOffset()*60000).toISOString().slice(0,10);
};
export function initEventLog(getReport) {
  let limit=60, index=new Map();
  const value=key=>$('event-'+key).value;
  function reset() {
    const report=getReport(), events=report?.events || [], findings=report?.findings || [];
    index=new Map();
    for (const f of findings) {
      for (const key of new Set([...f.evidence.map(e=>e.eventKey),...(f.relatedEventKeys || []),...(f.successEventKeys || [])])) {
        if (!index.has(key)) index.set(key,[]);
        index.get(key).push(f);
      }
    }
    // Show the finding whose evidence contains this event before nearby context.
    for (const [key,related] of index) {
      const direct=f=>f.evidence.some(e=>e.eventKey===key) || f.successEventKeys?.includes(key);
      related.sort((a,b)=>Number(!!direct(b))-Number(!!direct(a)));
    }
    $('event-level').innerHTML=options(distinct(events.map(level)),'levels');
    $('event-category').innerHTML=options(Object.entries(names),'categories');
    $('event-provider').innerHTML=options(distinct(events.map(e=>e.provider)),'providers');
    $('event-finding').innerHTML=options(findings.map(f=>[f.id,f.title]),'findings');
    $('event-filters').querySelectorAll('input').forEach(el=>el.value='');
    $('event-sort').value='new';
    limit=60;
    render();
  }
  function render() {
    const report=getReport(), q=$('evidence-search').value.trim().toLowerCase();
    const [from,to,filter,provider,id,category,finding,sort]=['from','to','level','provider','id','category','finding','sort'].map(value);
    const events=(report?.events || []).filter(e=>
      (!filter || filter===level(e)) && (!provider || provider===e.provider) && (!id || String(e.id)===id.trim()) &&
      (!category || category===e.category) && (!finding || index.get(e.eventKey)?.some(f=>f.id===finding)) &&
      (!from || day(e.time)>=from) && (!to || day(e.time)<=to) &&
      (!q || [e.id,e.provider,e.log,e.component,e.message].join(' ').toLowerCase().includes(q)));
    events.sort((a,b)=>sort==='provider'?a.provider.localeCompare(b.provider):sort==='level'||sort==='id'?a[sort]-b[sort]:
      (sort==='new'?-1:1)*(Date.parse(a.time)-Date.parse(b.time)));
    const {total,limited}=coverage(report);
    $('event-scope').textContent=report?`${events.length} of ${report.events.length} events · Bounded case evidence · ${limited} of ${total} sources limited or unavailable`:'Open an investigation to review its Windows events.';
    $('evidence-list').innerHTML=!events.length ? `<p class="empty-state">${!report?'Start an investigation or open a saved case.':from && to && from>to?'Choose an end date on or after the start date.':'No matching events. Review collection coverage before ruling out a cause.'}</p>` :
      `<div class="panel event-table"><div class="event-head"><span>Timestamp</span><span>Level</span><span>ID</span><span>Provider</span><span>Category</span><span>Description</span><span>Related finding</span></div>
      ${events.slice(0,limit).map(e=>`<button class="evidence-row" data-event="${esc(e.eventKey)}">
      <span>${esc(date(e.time))}</span><span class="${[1,2].includes(e.level)?'error':e.level===3?'warning':'info'}">${level(e)}</span>
      <code>${esc(e.id)}</code><span>${esc(e.provider)}</span><span>${esc(names[e.category] || e.category)}</span><span>${esc(e.message || e.component || 'Message unavailable')}${e.truncatedFields?.length?' (truncated)':''}</span><span>${esc(index.get(e.eventKey)?.[0]?.title || '—')}</span></button>`).join('')}</div>`;
    $('more-evidence').hidden=events.length<=limit;
  }
  $('event-filters').addEventListener('input',()=>{limit=60; render();});
  $('reset-events').onclick=reset;
  $('more-evidence').onclick=()=>{limit+=60;render();};
  return {render,reset,related:key=>index.get(key) || []};
}
