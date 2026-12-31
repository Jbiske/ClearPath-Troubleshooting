import {checkById,STRENGTHS,SYMPTOMS} from '../lib/guidance.mjs';
import { caseStatusName, profileById } from '../lib/profiles.mjs';

const fence=value=>{
  const text=String(value??'');
  let size=3;
  for (const run of text.matchAll(/`+/g)) size=Math.max(size,run[0].length+1);
  const delimiter='`'.repeat(size);
  return `${delimiter}\n${text}\n${delimiter}`;
};
// Event text and technician input are untrusted Markdown. Keep original values
// in fenced evidence and avoid embedding links, images or HTML in prose.
const plain=value=>String(value??'').replace(/[\r\n]+/g,' ').replace(/</g,'&lt;').replace(/\[/g,'&#91;');
const profileName=session=>profileById(session.profileId)?.name;
const symptom=session=>session.problemDescription || profileName(session) || 'General device health scan';
const entryLabel=entry=>entry.type==='case-status' ? caseStatusName(entry.status) : ({verification:'Verification',note:'Note',action:'Action',outcome:'Outcome'})[entry.type];
function caseDetails(session,concise=false) {
  const lines=['## Technician notes, actions and verification',caseStatusName(session.caseStatus) || 'Case status not recorded.'];
  const notes=session.caseNotes || [];
  if (!notes.length) lines.push('No case entries recorded.');
  const selected=concise ? notes.slice(-5) : notes;
  if (selected.length<notes.length) lines.push('Latest five entries shown. Earlier entries remain in the full report.');
  for (const entry of selected) {
    lines.push((concise?localTime(entry.at):entry.at)+' · '+entryLabel(entry));
    if (entry.text) lines.push(fence(entry.text));
  }
  return lines;
}

export function buildReport(s) {
  const collection=collectionResult(s);
  const lines=['# EventTrail investigation',s.mode==='demo'?'SAMPLE DATA — illustrative, not collected from this device.':'Local read-only collection.',
    'Full evidence contains unredacted device data and technician entries. Review before sharing.',
    'Problem',fence(symptom(s)),`Session: ${s.id}`,`Status: ${s.status}`,`Device: ${plain(s.device.name)} — ${plain(s.device.os)}`,
    `Window: ${s.timeWindow.start} to ${s.timeWindow.end} (${windowDetails(s)})`,`Collected: ${s.collectedAt}`,
    `Categories: ${s.diagnosticCategories.join(', ')}`,`Selection: ${profileName(s) || s.selection.method}`,fence(JSON.stringify(s.selection.reasons,null,2))];
  if (collection.label) lines.push(`## Collection result`,collection.label);
  for(const [key,title] of [['evidence','Relevant evidence'],['explanations','Plausible explanations'],['unknowns','Unknowns and limitations'],['nextSteps','Targeted manual next steps']]) {
    const entries=key==='nextSteps' && collection.needsCollectionFirst ? [collectionNextCheck] : s.summary[key];
    lines.push(`## ${title}`,...entries.map(item=>`- ${plain(textOf(item))}`));
  }
  lines.push('## Collection coverage',fence(JSON.stringify(s.collectionCoverage,null,2)),'## Module progress',fence(JSON.stringify(s.moduleProgress,null,2)),'## Current configuration snapshots (not historical)',fence(JSON.stringify(s.snapshots,null,2)));
  lines.push('## Hardware and configuration changes',fence(JSON.stringify(s.comparison?.deviceChanges || {available:false},null,2)));
  lines.push(...caseDetails(s),'## Comparison with the previous collection');
  if (s.comparison?.available) {
    const {deviceChanges,...comparison}=s.comparison;
    lines.push(fence(JSON.stringify(comparison,null,2)));
  } else lines.push(...(s.comparison?.limitations || ['No prior comparison available.']));
  if (s.guidedChecks?.length) {
    lines.push('## Guided diagnostic evidence','These records include the selected destinations and unredacted observations.');
    for(const row of s.guidedChecks) {
      lines.push('### '+checkById(row.checkId).name+' · '+row.completedAt,
        'Recorded result · '+row.status+' · '+row.durationMs+' ms',fence(JSON.stringify(row,null,2)));
    }
  }
  if (s.performance) lines.push('## Current performance observations','These readings describe collection time only.',fence(JSON.stringify(s.performance,null,2)));
  lines.push('## Findings');
  for (const f of s.findings) {
    lines.push(`### ${plain(f.title)}`,`${f.category} · ${f.priority || f.severity} · ${f.certainty} · ${f.status} · ${f.count} record(s)`,
      plain(f.summary),plain(f.meaning),`Relevance: ${f.relevance.label}. ${f.relevance.reason}`,`First: ${f.firstSeen}; latest: ${f.lastSeen}`,
      'Structured fields',fence(JSON.stringify(f.structured,null,2)),`Evidence keys: ${f.evidence.map(e=>e.eventKey).join(', ')}`,
      `Success evidence keys: ${f.successEventKeys.join(', ')}`);
    if (f.relatedEventKeys?.length) lines.push('Related event keys · '+f.relatedEventKeys.join(', '));
    for (const [label,items] of [['Possible explanations',f.possibleCauses],['Supporting context',f.context],['Limitations',f.limitations]]) {
      if (items?.length) lines.push(label,...items.map(item=>'- '+plain(item)));
    }
    lines.push('Manual steps',...f.steps.map((step,i)=>`- [${s.notes.tried[f.id]?.includes(i)?'x':' '}] ${plain(step)}`),`Reviewed: ${s.notes.reviewed.includes(f.id)?'yes':'no'}`);
    if (f.verification) lines.push('Suggested verification · '+plain(f.verification));
    if (f.link) lines.push('Reference · '+plain(f.link));
  }
  lines.push('## Correlations (causation is not established)',fence(JSON.stringify(s.correlations,null,2)),'## Investigation activity',fence(JSON.stringify(s.history,null,2)),'## Prior runs (retained detailed evidence when available)','Older saved investigations may contain counts only. Retained run snapshots include their original events, findings, coverage, configuration snapshots, and notes.',fence(JSON.stringify(s.runs,null,2)),'## All original events and normalized fields',`Unique events: ${s.events.length}. Duplicate query results removed: ${s.duplicateEventCount || 0}. Invalid events excluded: ${s.invalidEventCount || 0}.`);
  for(const e of s.events) lines.push(`### ${plain(e.provider)} / ${e.id} / ${e.time}`,fence(JSON.stringify(e,null,2)));
  return lines.join('\n\n');
}

const textOf = value => typeof value === 'string' ? value : String(value?.text ?? '');
const unique = values => [...new Set(values.filter(Boolean))];
const escapePattern = value => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const privacyDefaults = {redactUsernames:true,redactPaths:true,redactIPs:true,redactNetworks:true};
const collectionNextCheck='Review the reported collection errors in Collection details, address the collection problem, then run the check again. No diagnostic evidence was collected.';
const collectionErrorDescriptions={
  'windows-required':'Live collection requires Windows.',
  'collector-missing':'The diagnostic helper could not be found.',
  'collector-blocked':'Windows security or application control policy blocked the diagnostic helper.',
  'collector-access-denied':'Windows denied access required by the diagnostic helper.',
  'module-timeout':'The collector exceeded its collection time limit.',
  'output-limit':'Collector output exceeded its size limit.',
  'invalid-output':'The collector did not return valid diagnostic data.',
  'protocol-mismatch':'The collector and application protocol versions differ.',
  'runtime-unavailable':'The required runtime did not start.',
  'collector-failed':'The collector could not complete; its cause was not established.',
  'permission-denied':'Permission denied while reading this source.',
  'source-unavailable':'The diagnostic source was unavailable or could not be read.',
  'source-timeout':'The source exceeded its collection time budget; event coverage is incomplete.',
  'source-partial':'Some source evidence could not be read; retained events remain available.',
  'snapshot-unavailable':'The configuration snapshot could not be read.',
  'snapshot-timeout':'The configuration query exceeded its time limit; only completed records were retained.',
  'snapshot-incomplete':'Some configuration fields were unavailable or incomplete; retained values remain available.',
  'powershell-missing':'Windows PowerShell could not be found.'
};

// Derive this from retained data as well as status so older saved reports remain usable.
// A failed source does not erase events or configuration returned by other sources.
function collectionResult(session) {
  const sources=session.collectionCoverage || session.sources || session.collectionState?.failedSources || [];
  const failedSources=sources.filter(source=>source.status && source.status!=='read');
  const hasEvidence=Boolean(session.events?.length || session.snapshots?.some(snapshot=>usableSnapshot(snapshot,sources)) || session.findings?.some(finding=>finding.evidence?.length || finding.count>0) || session.performance?.diagnostics?.some(item=>item.status!=='unavailable'));
  const noDiagnosticEvidence=!hasEvidence;
  const incomplete=session.status==='partial' || failedSources.length>0;
  const needsCollectionFirst=noDiagnosticEvidence && session.status!=='cancelled' && (session.status==='failed' || incomplete);
  const prefix=session.status==='failed' ? 'Collection failed' : session.status==='cancelled' ? 'Collection cancelled' : incomplete ? 'Collection incomplete' : '';
  const label=prefix ? `${prefix} / ${noDiagnosticEvidence ? 'no diagnostic evidence' : 'diagnostic evidence retained'}.` : '';
  const errorUnknowns=new Map();
  const errors=failedSources.filter(source=>source.error || ['error','failed','unavailable'].includes(source.status)).map(source=>{
    const recordedCode=source.error?.code;
    const code=typeof recordedCode==='string' && /^[a-z0-9_-]{1,64}$/i.test(recordedCode) ? recordedCode : 'not-recorded';
    // Messages/detail/stderr can contain personal paths or untrusted exception text.
    // Include only a source label, the recorded code and a controlled description here.
    const safe=`${source.name || source.moduleId || 'Diagnostic source'} [${code}]: ${collectionErrorDescriptions[code] || 'The source could not be collected; no specific cause is established.'}`;
    if (source.error?.message) errorUnknowns.set(`${source.name}: ${source.error.message}.`,safe);
    return safe;
  });
  return {noDiagnosticEvidence,needsCollectionFirst,label,errors:unique(errors),errorUnknowns};
}

function usableSnapshot(snapshot,coverage) {
  if (!snapshot || typeof snapshot!=='object') return false;
  const source=coverage.find(item=>item.name===snapshot?.name && (!item.moduleId || !snapshot.moduleId || item.moduleId===snapshot.moduleId));
  if (source && ['unavailable','error','failed','cancelled','skipped'].includes(source.status)) return false;
  const hasValue=value=>{
    if (Array.isArray(value)) return value.some(hasValue);
    if (value && typeof value==='object') return Object.entries(value).some(([key,item])=>!/^(source|limitations|readerrors|errors|error|reason|collectedat|historical)$/i.test(key) && hasValue(item));
    return typeof value==='string' ? Boolean(value.trim()) : typeof value==='number' ? Number.isFinite(value) : typeof value==='boolean';
  };
  return hasValue(snapshot?.details);
}

// Gather known values without putting any source snapshots or raw events in the summary.
// Options.session is also accepted by redactShareText for standalone preview use.
function sensitiveValues(session) {
  const values={identities:new Set(),networks:new Set(),paths:new Set()};
  const add=(group,value)=>{
    if (Array.isArray(value)) return value.forEach(item=>add(group,item));
    if (typeof value==='string' && value.trim()) values[group].add(value.trim());
  };
  add('identities',session?.device?.name);
  const visited=new WeakSet();
  function walk(value,networkProfile=false) {
    if (!value || typeof value!=='object' || visited.has(value)) return;
    visited.add(value);
    if (Array.isArray(value)) return value.forEach(item=>walk(item,networkProfile));
    const profile=networkProfile || /(?:network|connection) profiles/i.test(String(value.name || ''));
    for (const [key,item] of Object.entries(value)) {
      if (/^(?:(?:target|subject)?user(?:name)?|account(?:name)?|computer(?:name)?|hostname|host|machinename|logonuser|registereduser|owner)$/i.test(key)) add('identities',item);
      if (/^(?:ssid|network|networkname|profilename|wirelessnetworkname)$/i.test(key) || (profile && /^name$/i.test(key))) add('networks',item);
      if (/^(?:path|filepath|userprofile|profilepath|homedirectory|homepath|executablepath)$/i.test(key)) add('paths',item);
      // DNS query names can identify private computers as well as public sites.
      if (/^queryname$/i.test(key)) add('identities',item);
      if (typeof item==='string') {
        for (const match of item.matchAll(/\b[a-z]:[\\/](?:Users|Documents and Settings)[\\/]([^\\/\r\n"<>|]+)/gi)) add('identities',match[1]);
        for (const match of item.matchAll(/\\\\([^\\\s]+)\\/g)) add('identities',match[1]);
      } else walk(item,profile && !/^name$/i.test(key));
    }
    if (value.category==='networking' && /^network-/.test(value.failureType || '')) add('networks',value.component);
  }
  walk(session);
  return values;
}

function replaceKnown(text,values,label) {
  for (const value of [...values].sort((a,b)=>b.length-a.length)) {
    text=text.replace(new RegExp(`(?<![\\p{L}\\p{N}_])${escapePattern(value)}(?![\\p{L}\\p{N}_])`,'giu'),label);
  }
  return text;
}

function ipv4(value) {
  const pieces=value.split('.');
  return pieces.length===4 && pieces.every(piece=>/^\d{1,3}$/.test(piece) && Number(piece)<=255);
}

function ipv6(value) {
  const address=value.split('%')[0];
  if (!address.includes(':') || (address.match(/::/g) || []).length>1) return false;
  const groups=address.split(':').filter(Boolean);
  let count=groups.length;
  if (groups.at(-1)?.includes('.')) {
    if (!ipv4(groups.pop())) return false;
    count++;
  }
  if (!groups.every(group=>/^[\da-f]{1,4}$/i.test(group))) return false;
  return address.includes('::') ? count<8 : count===8;
}

/** Best-effort redaction; a person should review the resulting sharing preview. */
export function redactShareText(text,options={}) {
  const settings={...privacyDefaults,...options};
  const known=sensitiveValues(settings.session);
  let result=String(text ?? '');
  if (settings.redactPaths) {
    result=replaceKnown(result,known.paths,'[path]');
    // Quoted paths retain surrounding quotes. Unquoted Windows paths may contain spaces.
    result=result.replace(/(?:\\\\[^\\\s"<>|]+\\|\b[a-z]:[\\/])[^\r\n"<>|?*]*/gi,'[path]');
    result=result.replace(/\bfile:\/\/[^\s<>"']+/gi,'[path]');
    result=result.replace(/(?:\/Users\/|\/home\/)[^\s<>"']+/g,'[path]');
  }
  if (settings.redactIPs) {
    result=result.replace(/(?<![\w:])(?:[a-f\d]{0,4}:){2,}[a-f\d:.]*(?:%[a-z\d_.-]+)?(?![\w:])/gi,match=>{
      const address=match.replace(/[.,;]+$/,'');
      return ipv6(address) ? `[IP]${match.slice(address.length)}` : match;
    });
    result=result.replace(/(?<![\w.])(?:\d{1,3}\.){3}\d{1,3}(?!\w|\.\d)/g,match=>ipv4(match)?'[IP]':match);
  }
  if (settings.redactNetworks) {
    result=replaceKnown(result,known.networks,'[network]');
    result=result.replace(/\b(SSID|network name|Wi-Fi name|profile name)\s*[:=]\s*(?:"[^"\r\n]*"|'[^'\r\n]*'|[^\r\n,;]+)/gi,'$1: [network]');
  }
  if (settings.redactUsernames) {
    result=replaceKnown(result,known.identities,'[user/device]');
    result=result.replace(/\b[A-Z\d][A-Z\d_.-]*\\[A-Z\d][A-Z\d_.-]*\b/gi,'[user/device]');
    result=result.replace(/\b[A-Z\d.!#$%&'*+/=?^_`{|}~-]+@[A-Z\d](?:[A-Z\d.-]*[A-Z\d])?\.[A-Z]{2,}\b/gi,'[user/device]');
    result=result.replace(/\b(username|user name|user|account name|computer name|computer|hostname|host|device name)\s*[:=]\s*(?:"[^"\r\n]*"|'[^'\r\n]*'|[^\s,;()[\]<>]+)/gi,'$1: [user/device]');
  }
  // A technician may have pasted a command or diagnostic text into the case.
  // Strip common secret assignments even if identity and path filters are off.
  result=result.replace(/\b(password|passwd|api[ _-]?key|access[ _-]?token|refresh[ _-]?token|client[ _-]?secret|authorization)\s*["']?\s*[:=]\s*[^\r\n]*/gi,'$1 [redacted]');
  result=result.replace(/\bBearer\s+[A-Za-z0-9._~+/=-]+/gi,'Bearer [redacted]');
  return result;
}

function localTime(value) {
  const date=new Date(value);
  return Number.isFinite(date.getTime()) ? date.toLocaleString(undefined,{dateStyle:'medium',timeStyle:'long'}) : 'Not recorded';
}

function windowDetails(session,local=false) {
  const window=session.timeWindow || {};
  const duration=Date.parse(window.end)-Date.parse(window.start);
  const minutes=duration/60000;
  const hours=minutes/60;
  const label=Number.isFinite(duration) && duration>=0 ? Number.isInteger(hours) ? `${hours} ${hours===1?'hour':'hours'}` : `${Number(minutes.toFixed(2))} ${minutes===1?'minute':'minutes'}` : 'Duration unavailable';
  const parts=[label];
  if (window.mode==='incident' || session.incidentTime) {
    if (Number.isFinite(window.incidentWindowMinutes)) parts.push(`incident ±${window.incidentWindowMinutes} minutes`);
    if (session.incidentTime) parts.push(`problem at ${local ? localTime(session.incidentTime) : session.incidentTime}`);
  } else if (window.mode==='lookback' && Number.isFinite(window.hours)) parts.push(`selected lookback: ${window.hours} ${window.hours===1?'hour':'hours'}`);
  return parts.join('; ');
}

/** Concise, reviewable sharing summary; buildReport remains the full evidence export. */
export function buildShareReport(session,options={}) {
  const collection=collectionResult(session);
  const focus=(session.findings || []).filter(finding=>finding.relevance?.rank<=1 && !finding.noise && !['context','unknown'].includes(finding.status));
  const active=focus.find(finding=>finding.status!=='recovery-observed');
  const findings=focus.slice().sort((a,b)=>Number(a.status==='recovery-observed')-Number(b.status==='recovery-observed') || (a.relevance?.rank ?? 3)-(b.relevance?.rank ?? 3)).slice(0,3);
  const summary=session.summary || {};
  const unknowns=unique((summary.unknowns || []).map(textOf).map(text=>collection.errorUnknowns.get(text) || text));
  const steps=(session.findings || []).flatMap(finding=>(finding.steps || []).map((step,index)=>({tried:session.notes?.tried?.[finding.id]?.includes(index)})));
  const nextCheck=collection.needsCollectionFirst ? collectionNextCheck : active?.steps?.[0] || textOf(summary.nextSteps?.[0]) || 'Confirm the time and affected app or feature, then collect a closer investigation window.';
  const lines=[
    '# EventTrail — Sharing summary',
    session.mode==='demo' ? 'SAMPLE DATA — illustrative, not collected from this device.' : 'Local read-only investigation.',
    'Problem',fence(symptom(session)),
    `Device: ${session.device?.name || 'Not recorded'} · ${session.device?.os || 'Windows'}`,
    `Window (local): ${localTime(session.timeWindow?.start)} to ${localTime(session.timeWindow?.end)} (${windowDetails(session,true)})`,
    `Collected (local): ${localTime(session.collectedAt)}. Status: ${session.status || 'Not recorded'}.`
  ];
  const coverage=session.collectionCoverage || session.sources || [];
  if (profileName(session)) lines.push('Diagnostic profile · '+profileName(session));
  if (coverage.length) lines.push(`Coverage · ${coverage.filter(source=>source.status==='read' && !source.capped).length} of ${coverage.length} sources read without recorded limits. Categories · ${(session.diagnosticCategories || []).join(', ')}.`);
  if (session.comparison?.available) {
    const prior=session.comparison;
    lines.push(`Compared with ${localTime(prior.baselineCollectedAt)} · ${prior.new.length} new, ${prior.recurring.length} recurring and ${prior.notObserved.length} previously recorded findings absent. Absence does not establish resolution.`);
    if (!prior.comparability?.coverage || !prior.comparability?.window) lines.push('Coverage or collection windows differ. Counts may not be comparable.');
    if (prior.performance?.available) {
      const pairs=prior.performance.readings.filter(row=>Number.isFinite(row.before) && Number.isFinite(row.after));
      if (pairs.length) lines.push('## Earlier and current measurements',...pairs.map(row=>`- ${row.id} · ${row.before.toFixed(1)} to ${row.after.toFixed(1)} ${row.unit}`),prior.performance.reason);
    }
  }
  if (collection.label) lines.push(`Collection result: ${collection.label}`);
  if (collection.errors.length) {
    lines.push('## Collection errors',...collection.errors.slice(0,12).map(error=>`- ${error}`));
    if (collection.errors.length>12) lines.push(`- ${collection.errors.length-12} additional source error(s) are available in the full evidence report.`);
  }
  lines.push('## Top findings');
  const statuses={'recovery-observed':'A matching later success was collected.','failure-after-success':'A failure followed a matching success.','no-recovery-observed':'No matching later success was collected.',observation:'Check the device identity and impact.',context:'Context only.',unknown:'Outcome unknown.'};
  if (!findings.length) lines.push(collection.needsCollectionFirst ? 'The collection returned no diagnostic evidence, so it could not assess this device or identify the cause of the reported symptom.' : 'No matching relevant failures were identified. Other evidence may remain available in the full report; this does not establish that the device is healthy.');
  for (const finding of findings) {
    lines.push(`- ${finding.title || 'Recorded finding'} — ${finding.count ?? 0} event(s); latest ${localTime(finding.lastSeen)}. ${statuses[finding.status] || 'Compare this record with the reported problem.'} ${finding.summary || ''}`);
    const event=finding.evidence?.[0];
    if (event) lines.push(`  Evidence · ${event.provider} / ${event.id} · first ${localTime(finding.firstSeen)}`);
  }
  const readings=(session.performance?.diagnostics || []).filter(item=>['investigate','attention'].includes(item.status));
  if (readings.length) lines.push('## Current observations',...readings.slice(0,3).map(item=>'- '+item.name+' · '+item.reading),'Short samples cannot establish persistent load or past conditions.');
  if (session.guidedChecks?.length) {
    lines.push('## Guided diagnostic checks','Check destinations, individual measurements and technical records are omitted.');
    for(const row of session.guidedChecks) {
      const annotation=row.symptoms?.at(-1);
      const checks=annotation?.assessments || row.assessments;
      const def=checkById(row.checkId);
      const strengths=checks.map(a=>(['cpu','memory','disk'].includes(a.metric)?
        ({cpu:'CPU',memory:'Memory',disk:'Storage'})[a.metric]+' · ':'')+STRENGTHS[a.strength]);
      lines.push('- '+localTime(row.completedAt)+' · '+def.name+' · '+row.status+' · '+strengths.join(' / ')+
        (annotation?' · '+SYMPTOMS[annotation.value]:''));
    }
    if(session.caseStatus!=='resolved')lines.push('Open question · Does the symptom recur when the original task is repeated under comparable conditions? Check the verification entries.');
  }
  lines.push('## Recommended next check',nextCheck);
  if (active?.verification) lines.push('Suggested verification · '+active.verification);
  lines.push('## Manual checklist status',`${steps.filter(step=>step.tried).length} of ${steps.length} manual steps marked tried; ${session.notes?.reviewed?.length || 0} finding(s) marked reviewed.`);
  if (options.includeCaseNotes!==false) lines.push(...caseDetails(session,true));
  else lines.push('Case entries omitted by request.');
  lines.push('## Unknowns and limitations');
  lines.push(...(unknowns.length ? unknowns.slice(0,5).map(item=>`- ${item}`) : ['No additional limitations were recorded. Logs describe past activity and do not establish the cause or current device health.']));
  if (unknowns.length>5) lines.push(`- ${unknowns.length-5} additional limitation(s) are available in the full evidence report.`);
  lines.push('## About this summary','Raw event messages/XML, configuration snapshots, activity history, prior-run evidence, session IDs, and unique event keys are omitted. Redaction is best effort; review this preview before sharing.');
  return redactShareText(lines.join('\n\n'),{...options,session})
    .replace(/</g,'&lt;').replace(/!\[/g,'!&#91;');
}
