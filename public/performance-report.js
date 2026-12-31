import { redactShareText } from './report.js';
import { PERFORMANCE_STATUSES, performanceTrends } from '../lib/performance-analysis.mjs';
import { metricNames, metricValue, samplePeriod, trendLabel } from './performance-trends.js';
const rounded=value=>typeof value==='number'?Number(value.toFixed(2)):value ?? 'Unavailable';
const structured=value=>{const text=JSON.stringify(value,null,2);const fence='`'.repeat(Math.max(3,...(text.match(/`+/g) || []).map(run=>run.length+1)));return `${fence}\n${text}\n${fence}`;};
function samplingNotes(data) {
  const trends=performanceTrends(data);
  const table=['| Metric | Latest | Average | Peak | Readings | Assessment |','| --- | --- | --- | --- | --- | --- |'];
  for(const [id,metric] of Object.entries(trends)) {
    const readings=data.requestedSamples?`${metric.count} / ${data.requestedSamples}`:metric.count;
    table.push(`| ${metricNames[id]} | ${metricValue(id,metric.latest)} | ${metricValue(id,metric.average)} | ${metricValue(id,metric.peak)} | ${readings} | ${trendLabel(id,metric)} |`);
  }
  return ['## Resource trends',samplePeriod(data),
    `Reported symptom during the sample — ${data.symptom ?? 'unknown'}`+(data.symptomRecordedAt?' (recorded '+data.symptomRecordedAt+')':''),
    table.join('\n'),'A sustained elevation requires at least 80% of a complete sample above the screening threshold. Averages and peaks use valid readings only. Paging includes ordinary file activity.'];
}
export function buildPerformanceReport(session,options={}) {
  const lines=['# EventTrail - Performance check',`Collected: ${session.collectedAt}`,`Device: ${session.device?.name || 'Unavailable'}`,`OS: ${session.device?.os || 'Windows'} ${session.device?.version || ''}`,`Status: ${session.cancelled?'Cancelled with partial evidence':'Collection completed'}`,session.summary,...samplingNotes(session),'## Diagnostics'];
  for(const item of session.diagnostics) lines.push(`### ${item.name} - ${PERFORMANCE_STATUSES[item.status]}`,item.reading,item.explanation,`Next check: ${item.nextCheck}`);
  lines.push('## Process observations','CPU values use total machine capacity. Working sets can contain shared pages. Changes compare matching process identities at the start and end. Process command lines are never collected.',
    structured({cpu:session.cpu?.topProcesses || [],memory:session.memory?.topProcesses || [],
      workingSetChanges:session.memory?.processChanges || [],skippedReadings:session.cpu?.skippedProcesses,
      matched:session.cpu?.matchedProcesses,capped:session.cpu?.processCapped}),
    '## Startup entries',structured(session.startup || {}),'## Restart and update evidence',structured({restart:session.restart,updates:session.updates}),'## Actions attempted and outcomes',structured(session.actions || []),'## Follow-up measurements');
  if(session.comparison?.available) {
    lines.push(`Compared with ${session.comparison.collectedAt}`,session.comparison.reason,'| Reading | Previous | Current | Unit |','| --- | --- | --- | --- |');
    for(const item of session.comparison.readings) lines.push(`| ${item.name} | ${rounded(item.before)} | ${rounded(item.after)} | ${item.unit} |`);
  } else lines.push(session.comparison?.reason || 'No earlier comparable observation.');
  lines.push('## Retained observations',...(session.runs || []).map(run=>
    `${run.collectedAt} · ${samplePeriod(run)} · Symptom ${run.symptom ?? 'unknown'}\n\n${(run.diagnostics || []).map(d=>`${d.name} — ${d.reading}`).join(' · ')}`),
    '## Collection rules and limits',structured(session.thresholds),...(session.conditions || []),'Temporary-file estimates are bounded. Only a fresh, reviewed, confirmed manifest can be cleaned. Deletion outcomes separate verified file bytes from observed volume space changes.','Measurements can vary with workload and collection overhead. No normal reading proves a repair.');
  if(options.full) lines.push('## Full measurements (unredacted)',structured({cpu:session.cpu,memory:session.memory,storage:session.storage,health:session.health,temp:session.temp,uptime:session.uptime}));
  const text=lines.join('\n\n');
  return options.full?text:redactShareText(text,{...options,session});
}
