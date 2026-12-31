// Shared read-only catalogue. Operation IDs are data, never paths or commands.
import {NETWORK_CHECKS} from './network-checks.mjs';
import {PROFILES} from './profiles.mjs';

const all = PROFILES.map(p=>p.id);
const current = 'Current state can differ from conditions at the incident.';
const historical = 'Only retained records in the last 24 hours are considered. The same event can occur in earlier scans.';
const operations = [
  {id:'performance.sample',name:'Sample resource pressure',profiles:all,duration:'5, 30 or 60 s plus collection overhead',
    description:'Compare sustained CPU, memory, commit and disk activity while reproducing the symptom.',
    input:'Sampling preset',sources:['Processor','Memory','Paging','Disk activity','Process samples','Startup entries'],
    limits:'Up to 60 one-second intervals. Top processes only. No command lines.',
    interpretation:'Check repeated readings, simultaneous pressure indicators and whether the symptom occurred.',
    limitations:[current,'Paging includes ordinary activity. Sampling cannot identify a cause by itself.']},
  {id:'network.config',name:'Inspect adapters and routes',profiles:['general','network'],
    description:'Read local link information, IPv4 addresses, default gateways and configured DNS servers. Sends no probes.',
    sources:['Current network adapters','Current IP configuration','Current network profiles'],duration:'Up to 75 s',limits:'Local networking module. Retains 24 rows per snapshot and eight addresses per list.',
    interpretation:'A reported link and default gateway establish local configuration only.',
    limitations:[current,'Virtual or inactive adapters may be present. No route is traced.']},
  {id:'app.reports',name:'Compare crash and hang records',profiles:['general','crashes','slow','services'],
    description:'Match the selected executable name against recent Application Error, Hang and Windows Error Reporting metadata.',
    input:'An application finding with an executable name',sources:['Application warnings and failures','Application crash reporting','Installer outcomes'],
    interpretation:'Look for recurring failures and version differences. Error reports can describe the same incident.',
    limitations:[historical,'A shared module or executable name cannot establish a faulty binary. No dumps or user files are opened.']},
  {id:'app.registration',name:'Check installed application metadata',profiles:['general','crashes','slow','services'],
    description:'Compare the executable name with machine-wide registered display icons and published application versions.',
    input:'An application finding with an executable name',sources:['Windows uninstall registry · 32-bit and 64-bit'],
    limits:'512 registrations per view, up to eight matches. Registered paths are never opened.',duration:'Up to 10 s',
    interpretation:'A published product version can differ from an executable file version.',
    limitations:[current,'A missing match does not establish that the application is absent. User-only installations and other icons may be missed.']},
  {id:'update.history',name:'Check later update attempts',profiles:['general','updates','shutdown','slow'],
    description:'Look for matching Windows Update outcomes since the selected failure. Require a matching identity and revision for recovery.',
    input:'An installation failure with identity and revision for a recovery comparison, otherwise recent update context',sources:['Windows Update system outcomes','Windows Update operational failures','Windows Update operational outcomes'],
    interpretation:'Only a later success for the same update and revision supports a recorded recovery.',
    limitations:[historical,'A successful installation does not establish symptom resolution.']},
  {id:'system.services',name:'Refresh service dependencies',profiles:['services','general','updates','network'],
    description:'Inspect a named service or the profile’s Windows services and their immediate dependencies.',
    input:'Named service finding, profile dependencies or stopped automatic services',sources:['Service status'],interpretation:'A stopped service can be intentional or trigger-started. Compare the failure time and configuration.',
    limits:'Up to 1,024 services and 4,096 associations. Retains at most eight matching services and twelve dependencies each.',
    limitations:[current,'This check cannot start, stop or configure services.']},
  {id:'system.storage',name:'Recheck storage and battery readings',profiles:all,
    description:'Check fixed-volume free space, disk status, wear and available battery readings.',
    sources:['Storage space','Storage health','Battery health'],limits:'Up to 256 rows per provider. Retains at most 24 per source.',
    interpretation:'Distinguish low space from disk condition and incomplete counters. Separate battery presence from capacity.',
    limitations:[current,'Capacity and reliability are different measurements. Firmware can omit counters.']},
  {id:'system.stability',name:'Review recent stability signals',profiles:['general','shutdown','hardware','services','updates'],
    description:'Compare restart, stop, hardware, driver, storage and service records in time order.',
    sources:['System warnings and failures','Setup warnings and failures','Service history','Restart history','Servicing outcomes','Device installation'],
    interpretation:'Separate unexpected shutdown records from hardware or driver evidence. Timing is a lead only.',
    limitations:[historical,'Several events can describe a single restart. No dump is read.']},
  ...NETWORK_CHECKS
];
export const CHECK_VERSION=1;
export const CHECKS=Object.freeze(operations.map(item=>Object.freeze({
  input:'Current case',permissions:'Standard user, subject to provider permissions',duration:'Up to 75 s',
  limits:'24 hours, up to 200 records per selector. Retains at most 24 matched records.',
  ...item, version:CHECK_VERSION,changesSystem:false,activeNetwork:NETWORK_CHECKS.some(n=>n.id===item.id),
  schema:'GuidedCheck/1',profiles:Object.freeze([...item.profiles]),sources:Object.freeze([...item.sources]),limitations:Object.freeze([...item.limitations])
})));
export const checkById=id=>CHECKS.find(c=>c.id===id);
export const STRENGTHS=Object.freeze({
  strong:'Strong supporting evidence',moderate:'Moderate supporting evidence',limited:'Limited supporting evidence',
  contrary:'Contradictory evidence',insufficient:'Insufficient evidence'
});
export const SYMPTOMS={unknown:'Not recorded',yes:'Symptom occurred',no:'Symptom did not occur'};
export function appTarget(finding) {
  return String(finding?.structured?.appName || '').trim().split(/[\\/]/).at(-1);
}
export function relevantChecks(session,finding) {
  const profile=session.profileId || 'general';
  const preferred=({'app-crash':'app.reports','app-hang':'app.reports','crash-report':'app.reports','hang-report':'app.reports',
    'resource-exhaustion':'performance.sample','hardware-warning':'system.stability','device-warning':'system.stability','storage-warning':'system.storage','update-installation':'update.history',
    'service-failure':'system.services','unexpected-shutdown':'system.stability','bug-check':'system.stability'})[finding?.failureType]
    || ({networking:'network.config',applications:'performance.sample','windows-update':'update.history'})[finding?.category]
    || ({updates:'update.history',shutdown:'system.stability',services:'system.services',hardware:'system.storage',network:'network.config'})[profile]
    || 'performance.sample';
  return CHECKS.filter(c=>{
    if(c.id.startsWith('app.') && !/\.exe$/i.test(appTarget(finding)))return false;
    if(c.activeNetwork) return profile==='network' || profile==='general' || finding?.category==='networking';
    return c.profiles.includes(profile) || c.id===preferred || (finding?.category==='applications' && c.id.startsWith('app.'));
  }).sort((a,b)=>Number(b.id===preferred)-Number(a.id===preferred));
}

export function initialAssessment(f) {
  const lead=f?.possibleCauses?.[0] || 'The reported symptom may involve a condition outside the collected window.';
  const evidence=f?.evidence || [];
  const supporting=evidence.filter(e=>['failure','observation'].includes(e.outcome));
  const later=f?.status==='recovery-observed';
  const strength=!supporting.length?'insufficient':later?'contrary':f.count>=2 && !f.identityIncomplete?'moderate':'limited';
  return {lead,strength,
    supporting:supporting.length?[f.title+' · '+f.count+' recorded. Inspect the linked event times.']:[],
    contrary:later?['A matching later success weighs against a continuing failure.']:[],
    uncertainty:f?.limitations?.[0] || 'Check the reported timing. Event records alone cannot establish causation.',
    verification:f?.verification || 'Repeat the affected task and record the result under comparable conditions.'};
}

export function assessment(lead,strength,supporting,contrary,uncertainty,verification) {
  return {lead,strength,supporting,contrary,uncertainty,verification:verification || 'Repeat the affected task under comparable conditions and record the result.'};
}

// A missing channel is never represented as a negative observation.
export function assessTrends(trends,symptom='unknown') {
  const yes=symptom==='yes', stable=k=>trends[k]?.complete && trends[k]?.sustained;
  const rows=[];
  function assess(lead,keys,corroboration,other,verification) {
    const supporting=[],contrary=[];
    const labels={cpu:'CPU',memory:'Physical memory',commit:'Commit',disk:'Disk activity',queue:'Disk queue',paging:'Paging'};
    for(const key of [...keys,...other]) {
      const t=trends[key];
      if(!t?.complete)continue;
      if(t.sustained) supporting.push(labels[key]+' above the screening threshold in '+t.high+' of '+t.count+' samples.');
      else if(keys.includes(key) && t.high===0) contrary.push(labels[key]+' stayed at or below the pressure threshold in all '+t.count+' samples.');
    }
    const complete=keys.every(k=>trends[k]?.complete);
    const positive=keys.some(stable);
    const strength=positive ? yes && complete && corroboration?'strong':yes || corroboration?'moderate':'limited' :
      complete && yes && contrary.length===keys.length?'contrary':'insufficient';
    if(!positive)supporting.length=0;
    rows.push({...assessment(lead,strength,supporting,contrary,
      (yes?'The symptom coincided with the sample. ':symptom==='no'?'The symptom did not recur. ':'Symptom timing is unknown. ')+
      (!complete?'The required series was incomplete. ':'')+'A short sample cannot establish causation.',verification),metric:keys[0]});
  }
  assess('CPU demand may be delaying the workload.',['cpu'],false,[],'Repeat with the same workload and compare the leading CPU consumers.');
  assess('Memory pressure may be contributing to the slowdown.',['memory','commit'],stable('memory') && stable('commit'),['paging'],
    'Repeat during the symptom. Compare available memory, commit headroom and paging together.');
  assess('Storage contention may be delaying I/O.',['disk'],stable('disk') && stable('queue'),['queue'],
    'Recheck disk activity and queue length during the affected task. Compare workloads on the same device.');
  const rank=['strong','moderate','limited','contrary','insufficient'];
  return rows.sort((a,b)=>rank.indexOf(a.strength)-rank.indexOf(b.strength));
}
