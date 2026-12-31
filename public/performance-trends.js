import { performanceSeries, performanceTrends } from '../lib/performance-analysis.mjs';

export const metricNames={
  cpu:'CPU utilization',memory:'Physical memory in use',commit:'System commit',
  paging:'Pages per second',disk:'Disk busy time',queue:'Average disk queue'
};
const seconds=value=>Number.isFinite(value)?(value/1000).toFixed(1)+' s':'Duration unavailable';
const clock=at=>Number.isFinite(Date.parse(at))?new Date(at).toLocaleTimeString():'Time unavailable';
const gib=value=>Number.isFinite(value)?(value/1073741824).toFixed(2)+' GiB':'Unavailable';
const percentMetric=id=>!['paging','queue'].includes(id);
export function samplePeriod(data) {
  const label={quick:'Quick',standard:'Standard',extended:'Extended'}[data.preset] || 'Legacy observation';
  return label+' · '+seconds(data.sampledMs ?? data.cpu?.elapsedMs);
}
export function metricValue(id,value) {
  if(!Number.isFinite(value)) return 'Unavailable';
  if(id==='queue') return value.toFixed(2)+' queued';
  return value.toFixed(1)+(id==='paging'?' pages/s':'%');
}
export function trendLabel(id,trend) {
  if (!trend.count) return 'No supported readings';
  if (!trend.complete) return 'Incomplete sample';
  if (id==='paging') return trend.sustained?'Recurring activity':'No recurring activity';
  if (trend.sustained) return 'Sustained elevation';
  return trend.high===1?'Brief elevation':trend.high?'Intermittent elevation':'Below sustained threshold';
}

export const trendPanel=`<section class="trend-panel" aria-label="Resource trends">
  <div class="trend-toolbar">
    <label>Trend<select id="trend-metric">${Object.entries(metricNames).map(([id,name])=>`<option value="${id}">${name}</option>`).join('')}</select></label>
    <label>Did the symptom occur during this sample?<select id="performance-symptom">
      <option value="unknown">Unknown</option><option value="yes">Yes</option><option value="no">No</option>
    </select></label>
  </div>
  <div class="trend-content">
    <div class="trend-plot">
      <div id="trend-graph"></div>
      <input id="trend-position" aria-label="Inspect a sample" type="range" min="0" step="1" max="0" value="0">
      <div class="trend-axis"><span id="trend-start"></span><output for="trend-position" id="trend-reading"></output><span id="trend-end"></span></div>
    </div>
    <div class="trend-stats">
      <strong id="trend-status"></strong>
      <dl><div><dt>Latest</dt><dd id="trend-latest"></dd></div><div><dt>Average</dt><dd id="trend-average"></dd></div>
        <div><dt>Peak</dt><dd id="trend-peak"></dd></div></dl>
      <p class="muted" id="trend-coverage"></p>
    </div>
  </div>
</section>`;

export function mountTrends(data,onSymptom) {
  const $=id=>document.getElementById(id);
  const metrics=performanceTrends(data), series=performanceSeries(data);
  const select=$('trend-metric'), slider=$('trend-position');
  const symptom=$('performance-symptom');
  symptom.value=data.symptom ?? 'unknown';
  symptom.onchange=()=>onSymptom(symptom.value);
  function draw() {
    const id=select.value, metric=metrics[id], points=series[id];
    const top=percentMetric(id)?100:Math.max(1,metric.peak || 0);
    const x=i=>points.length===1?300:Math.round(600*i/(points.length-1));
    const y=value=>96-92*value/top;
    const expected=data.requestedSamples ?? points.length;
    $('trend-status').textContent=trendLabel(id,metric);
    for(const key of ['latest','average','peak']) $('trend-'+key).textContent=metricValue(id,metric[key]);
    $('trend-coverage').textContent=expected?`${metric.count} of ${expected} readings · ${metric.high} above ${metricValue(id,metric.threshold)}.`+
      (id==='paging'?' Paging can include ordinary file activity.':' Sustained means at least 80% of a complete sample.'):'Not sampled.';
    $('trend-start').textContent=points.length?clock(points[0].at):'';
    $('trend-end').textContent=points.length>1?clock(points.at(-1).at):'';
    slider.max=String(Math.max(0,points.length-1));
    slider.value=slider.max;
    slider.disabled=!metric.count || points.length<2;
    slider.hidden=!metric.count;
    if(!metric.count) {
      $('trend-graph').textContent='This counter was unavailable or was not sampled.';
      $('trend-reading').textContent='';
      return;
    }
    // Plot one position per interval, including gaps. Never join separated points.
    let path='', dots='';
    for(const [i,point] of points.entries()) {
      if(point.value===null) continue;
      const px=x(i), py=y(point.value);
      path+=(points[i-1]?.value!=null?'L':'M')+px+','+py;
      dots+=`<circle cx="${px}" cy="${py}" r="1.7"/>`;
    }
    const threshold=id==='paging'?'':`<path class="trend-limit" d="M0,${y(metric.threshold)}H600"/>`;
    $('trend-graph').innerHTML=`<svg viewBox="0 0 600 100" preserveAspectRatio="none" role="img" aria-label="${metricNames[id]} from zero to ${metricValue(id,top)}, ${metric.count} readings">
      <path class="trend-grid" d="M0,4H600M0,50H600M0,96H600"/>${threshold}
      <path class="trend-line" d="${path}"/>${dots}<path id="trend-cursor"/></svg>`;
    function inspect() {
      const index=Number(slider.value), point=points[index], memory=data.memory?.samples?.[index];
      const extra=!memory || point.value===null?'':id==='memory'?` · ${gib(memory.availableBytes)} free`:
        id==='commit'?` · ${gib(memory.committedBytes)} of ${gib(memory.commitLimitBytes)}`:'';
      const value=`${clock(point.at)} · ${metricValue(id,point.value)}${extra}`;
      $('trend-reading').textContent=value;
      $('trend-cursor').setAttribute('d',`M${x(index)},0V100`);
      slider.setAttribute('aria-valuetext',`Sample ${index+1} of ${points.length}. ${value}`);
    }
    slider.oninput=inspect;
    inspect();
  }
  select.onchange=draw;
  draw();
}
