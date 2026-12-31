import {icon} from './icons.js';
import {date,esc} from './workbench.js';

const heading = (symbol,title) => `<div class="panel-heading">${icon(symbol)}<h2>${title}</h2></div>`;
const field = (title,name,type='text',placeholder='') => `<label>${title}<input type="${type}" id="diagnostics-${name}" name="${name}" maxlength="120" placeholder="${placeholder}"></label>`;
const markup = `
  <div class="page-title">
    <div class="page-heading"><h1>Diagnostics</h1><p>EventTrail application status, collector access and local logs.</p></div>
    <div class="diag-actions">
      <button id="diagnostics-summary" class="button secondary" disabled>Copy summary</button>
      <button id="diagnostics-preflight" class="button primary">${icon('scan')} Run preflight</button>
      <button id="diagnostics-cancel" class="button secondary" hidden>Cancel preflight</button>
    </div>
  </div>
  <div id="diagnostics-status" role="status">Checking application status…</div>
  <div id="diagnostics-cards" class="diag-overview"></div>
  <section class="panel" id="diagnostics-logs">
    <div class="diag-tools">
      ${heading('list','Operational logs')}
      <div class="diag-actions">
        <button id="diagnostics-refresh" class="text-button">${icon('repeat')} Refresh logs</button>
        <button id="diagnostics-directory" class="button secondary">${icon('folder')} Open log directory</button>
        <button id="diagnostics-support" class="button secondary" disabled>${icon('download')} Preview support bundle</button>
      </div>
    </div>
    <form id="diagnostics-filters">
      ${field('Search logs','search','search','Message or detail')}
      <label>Severity<select name="level" id="diagnostics-level"><option value="">All levels</option><option value="error">Error</option><option value="warn">Warning</option><option value="info">Information</option></select></label>
      <label>Component<select name="component" id="diagnostics-component"><option value="">All components</option></select></label>
      ${field('Error identifier','code','text','ET-…')}
      ${field('From (UTC)','from','date')}${field('Through (UTC)','to','date')}
      ${field('Investigation ID','investigationId')}${field('Operation ID','operationId')}
      <div class="diag-actions"><button class="button secondary" id="diagnostics-apply" type="submit">Apply filters</button>
      <button class="text-button" id="diagnostics-reset" type="reset">Reset</button></div>
    </form>
    <div class="diag-tools">
      <span id="diagnostics-count" role="status"></span>
      <div class="diag-actions"><button class="text-button" id="diagnostics-prev" hidden>Previous</button><button class="text-button" id="diagnostics-next" hidden>Next</button></div>
    </div>
    <div class="diag-viewer">
      <div id="diagnostics-list" aria-label="Log entries"></div>
      <div id="diagnostics-selected" hidden>
        <div class="diag-tools"><h3>Technical details</h3><button id="diagnostics-correlate" class="text-button">Show same operation</button><button id="diagnostics-copy" class="text-button">Copy details</button></div>
        <pre id="diagnostics-details" tabindex="0"></pre>
      </div>
    </div>
  </section>
  <dialog id="diagnostics-preview" aria-labelledby="diagnostics-preview-title">
    <h2 id="diagnostics-preview-title">Review support bundle</h2>
    <p>Up to 100 recent log entries and application checks, limited to 256 KiB. Device names, case IDs, operation IDs and Windows evidence are excluded. Review the exact JSON before saving locally.</p>
    <pre id="diagnostics-json" tabindex="0"></pre>
    <div class="diag-actions"><button class="button secondary" id="diagnostics-close" autofocus>Cancel</button>
      <button class="button primary" id="diagnostics-export">Export support bundle</button></div>
  </dialog>`;

function summaryFields(status) {
  const {version,installation,platform,privilege,logging,storage,lastSuccess} = status;
  return [
    ['EventTrail',`v${version} · ${installation}`],['Operating system',platform],['Privilege',privilege],
    ['Storage',storage],['Logging',(logging.writable?'Writing locally':'Write failed') +
      (logging.dropped ? ` · ${logging.dropped} dropped` : '') + (status.logReady === false ? ' · Create check failed' : '')],
    ['Last success',lastSuccess ? `${lastSuccess.operation} · ${date(lastSuccess.timestamp)}` : 'None recorded']
  ];
}
function statusSummary(status) {
  return [
    ...summaryFields(status).map(pair=>pair.join(' — ')),
    ...status.collectors.map(item=>`${item.name} · ${item.status} · ${item.detail}`),
    status.checkedAt ? 'Preflight · '+status.checkedAt : 'Preflight pending',
    ...status.providers.map(item=>`${item.name} · ${item.status} · ${item.detail}`),
    ...status.recentFailures.map(item=>`${item.timestamp} · ${item.code} · ${item.message}`)
  ].join('\n');
}
function badge(status) {
  const tone = ['Read','Ready'].includes(status)?'good':['Partial','Unavailable','Skipped'].includes(status)?'warning':'bad';
  return `<span class="diag-badge ${tone}">${esc(status)}</span>`;
}
function cards(status) {
  const incomplete = status.providers.filter(item=>item.status !== 'Read');
  const sources = [...incomplete,...status.providers.filter(item=>item.status === 'Read')];
  return `
    <section class="panel">${heading('app','Application status')}
      <dl class="diag-fields">${summaryFields(status).map(([name,value])=>`<dt>${esc(name)}</dt><dd>${esc(value)}</dd>`).join('')}</dl>
    </section>
    <section class="panel">${heading('service','Collectors')}
      ${status.collectors.map(item=>`<div class="diag-row">
        <strong>${esc(item.name)}</strong>${badge(item.status)}
        <small>${item.version ? `v${esc(item.version)} · Protocol ${esc(item.protocolVersion)} · ` : esc(item.runtime)+' · '}${esc(item.detail)}</small>
      </div>`).join('')}
    </section>
    <section class="panel">${heading('alert','Recent failures')}
      ${status.recentFailures.length ? status.recentFailures.map(item=>`<div class="diag-failure">
        <strong>${esc(item.code)}</strong><small>${esc(item.message)} · ${esc(date(item.timestamp))}</small>
      </div>`).join('') : '<p class="diag-none">No failures recorded.</p>'}
    </section>
    ${sources.length ? `<details class="panel diag-sources" ${incomplete.length?'open':''}><summary>Source access · ${sources.length-incomplete.length} of ${sources.length} fully read · ${esc(date(status.checkedAt))}</summary>
      <div>${sources.map(item=>`<div class="diag-row"><strong>${esc(item.name)}</strong>${badge(item.status)}<small>${esc(item.detail)}</small></div>`).join('')}</div>
    </details>` : ''}`;
}
function logRows(entries) {
  return entries.map((item,index)=>`<button class="diag-entry" data-entry="${index}" aria-pressed="false">
    <span class="diag-level ${item.level === 'error'?'bad':item.level === 'warn'?'warning':''}">${esc(item.level)}</span>
    <span><strong>${esc(item.code)}</strong> · ${esc(item.component)}<small>${esc(item.message)}</small></span>
    <time>${esc(date(item.timestamp))}</time>
  </button>`).join('');
}

export function initDiagnostics({api,toast,onStatus}) {
  // The isolated preload world cannot observe exceptions in the page world.
  // Send only the event type. Messages and rejection values may contain evidence.
  for (const kind of ['error','unhandledrejection']) {
    window.addEventListener(kind,()=>{ api?.reportRendererError?.(kind).catch(()=>{}); });
  }
  const root = document.getElementById('diagnostics-view');
  root.innerHTML = markup;
  const el = name => root.querySelector('#diagnostics-'+name);
  let snapshot,entries = [],offset = 0,busy = false,reading = false,previewId;
  const notify = error => toast(error.message || 'The operation could not finish.');
  const copy = async text => {
    try { await api.copyText(text); toast('Copied to the clipboard.'); }
    catch (error) { notify(error); }
  };
  function select(index) {
    if (!entries[index]) return;
    for (const item of el('list').children) item.setAttribute('aria-pressed',String(Number(item.dataset.entry)===index));
    el('correlate').disabled=!entries[index].operationId;
    el('correlate').dataset.operation=entries[index].operationId || '';
    el('details').textContent = JSON.stringify(entries[index],null,2);
    el('selected').hidden = false;
  }
  async function readLogs(nextOffset=0) {
    if (reading) return;
    reading = true;
    el('count').textContent = 'Reading operational logs…';
    el('support').disabled = el('apply').disabled = el('refresh').disabled = true;
    el('next').hidden = el('prev').hidden = el('selected').hidden = true;
    el('list').replaceChildren();
    try {
      const filters = Object.fromEntries(new FormData(el('filters')));
      const result = await api.getLogs({...filters,offset:nextOffset});
      const component = el('component');
      if (component.options.length === 1) {
        const components = result.components ?? [...new Set(result.entries.map(item=>item.component))];
        for (const name of components) component.add(new Option(name,name));
      }
      entries = result.entries;
      offset = nextOffset;
      el('count').textContent = entries.length ? `${offset+1}–${offset+entries.length} of ${result.total} entries · Newest first` : 'No log entries match these filters.';
      el('list').innerHTML = logRows(entries);
      if (entries.length) select(0);
      el('next').hidden = offset+entries.length >= result.total;
      el('prev').hidden = offset === 0;
    } catch (error) { el('count').textContent = error.message; }
    finally { reading = false; el('support').disabled = busy || !snapshot; el('apply').disabled = el('refresh').disabled = false; }
  }
  async function refresh(preflight=false) {
    if (busy) return;
    busy = true;
    el('preflight').disabled = el('summary').disabled = el('support').disabled = true;
    el('cancel').hidden = !preflight;
    el('cancel').disabled = false;
    el('status').textContent = preflight?'Checking storage, collectors and Windows providers… No case will be saved.':'Checking application status…';
    try {
      snapshot = preflight ? await api.runPreflight() : await api.getDiagnostics();
      el('cards').innerHTML = cards(snapshot);
      el('status').textContent = preflight ? 'Preflight complete. Review any limited sources below.' :
        'Preflight tests local writes and reads Windows sources with current permissions. No settings change.';
      onStatus?.(snapshot);
    } catch (error) { el('status').textContent = error.message; }
    finally {
      busy = false;
      el('preflight').disabled = false;
      el('cancel').hidden = true;
      el('summary').disabled = el('support').disabled = !snapshot;
    }
    await readLogs();
  }
  el('preflight').onclick = ()=>refresh(true);
  el('cancel').onclick = async()=>{
    el('cancel').disabled = true;
    try { await api.cancelPreflight(); }
    catch (error) { notify(error); el('cancel').disabled = false; }
  };
  el('summary').onclick = ()=>copy(statusSummary(snapshot));
  el('correlate').onclick = ()=>{
    const filters=el('filters');
    for(const item of filters.elements)if(item.name)item.value=item.name==='operationId'?el('correlate').dataset.operation:'';
    readLogs();
  };
  el('copy').onclick = ()=>copy(el('details').textContent);
  el('list').onclick = event=>{
    const button = event.target.closest('[data-entry]');
    if (button) select(Number(button.dataset.entry));
  };
  el('refresh').onclick = ()=>readLogs();
  el('prev').onclick = ()=>readLogs(Math.max(0,offset-100));
  el('next').onclick = ()=>readLogs(offset+100);
  el('filters').onsubmit = event=>{ event.preventDefault(); readLogs(); };
  el('filters').onreset = ()=>requestAnimationFrame(()=>readLogs());
  el('directory').onclick = async()=>{ try { await api.openLogDirectory(); } catch (error) { notify(error); } };
  el('support').onclick = async()=>{
    el('support').disabled = true;
    try {
      const preview = await api.previewSupport();
      previewId = preview.id;
      el('json').textContent = preview.text;
      el('preview').showModal();
    } catch (error) { notify(error); }
    finally { el('support').disabled = false; }
  };
  el('close').onclick = ()=>el('preview').close();
  el('preview').onclose = ()=>{ if(el('preview').open)return; previewId = undefined; el('json').textContent = ''; };
  el('export').onclick = async()=>{
    const id = previewId;
    el('preview').close();
    try { const result = await api.exportSupport(id); if (result.saved) toast('Support bundle saved.'); }
    catch (error) { notify(error); }
  };
  return {refresh:()=>refresh()};
}
