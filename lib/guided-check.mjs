import {randomUUID} from 'node:crypto';
import {runHealth,runCollector,runStatus,collectionError} from './collector-runner.mjs';
import {runNative} from './native-runner.mjs';
import {runNetwork} from './network-runner.mjs';
import {runRegistration} from './registration-runner.mjs';
import {validateAppName} from './network-checks.mjs';
import {CHECK_VERSION,relevantChecks,appTarget,assessment} from './guidance.mjs';
import {appendCheck,checkInput,historyLimit} from './check-history.mjs';
import {snapshotEvidence,eventEvidence,performanceEvidence} from './guided-evidence.mjs';
import {moduleById} from './modules.mjs';

const invalid=message=>Object.assign(new Error(message),{code:'INVALID_INPUT'});
const supportedErrors=new Set(['collector-missing','collector-blocked','collector-access-denied','runtime-unavailable',
  'module-timeout','protocol-mismatch','output-limit','invalid-output','rate-limited','different-device']);
const eventModule={'network.config':'networking','app.reports':'applications','update.history':'windows-update','system.stability':'system'};
function authorize(session,request) {
  if(!session || session.mode!=='live' || session.id!==request?.sessionId || !session.collectedAt ||
    !session.device?.name || ['Unknown','This device'].includes(session.device.name))
    throw invalid('Open a live investigation with a known device before collecting more evidence.');
  if((session.guidedChecks?.length || 0)>=historyLimit)throw invalid('This case contains 40 checks. Export it and start a new case to continue.');
  if(request.version!==CHECK_VERSION || Object.keys(request).some(k=>!['version','sessionId','checkId','findingId','input'].includes(k)))
    throw invalid('Unsupported check request or version.');
  const finding=session.findings.find(f=>f.id===request.findingId);
  if(request.findingId!==undefined && !finding)throw invalid('Choose a finding in the current investigation.');
  const check=relevantChecks(session,finding).find(c=>c.id===request.checkId);
  if(!check)throw invalid('Choose a supported check for this case.');
  try {
    const input=checkInput(check,request.input);
    const target=check.id==='app.registration'?validateAppName(appTarget(finding)):null;
    return {finding,check,input,target};
  } catch(e){throw invalid(e.message);}
}
function isolatedResult(check,result) {
  const {outcome,stage}=result.evidence;
  const network=check.activeNetwork;
  const negative=['tcp-refused','tcp-failed','dns-failed','no-address','no-echo'].includes(outcome);
  const success=['resolved','tcp-connected','echo-reply'].includes(outcome);
  const lead=!network?'A machine registration may identify the installed product version.':
    stage==='dns'?'IPv4 name resolution may prevent access.':stage==='tcp'?'A connection to the selected service may be failing.':
    'The configured gateway may be unreachable over ICMP.';
  const strength=network?(success?'contrary':negative?outcome==='no-echo'?'limited':'moderate':'insufficient'):
    outcome==='matched'?'limited':'insufficient';
  const count=network?(result.status==='unavailable'?0:1):result.evidence.entries?.length || 0;
  return {...result,coverage:[{name:check.name,status:result.status,count,capped:result.capped,error:result.error}],
    assessments:[assessment(lead,strength,negative || outcome==='matched'?result.facts:[],success?result.facts:[],
      result.interpretation,network?'Verify the affected application separately under the same network conditions.':
      'Compare the published product version with the faulting application and its update history.')]};
}
function summary(s,check) {
  const error=s.error && {code:String(s.error.code || 'unknown').slice(0,80),message:String(s.error.message || 'Source unavailable.').slice(0,400)};
  return {moduleId:check.id,name:s.name,status:s.status,count:s.count || 0,capped:!!s.capped,...(error?{error}:{})};
}
function noResult(check,cancelled,error) {
  const status=cancelled?'cancelled':'error';
  const message=cancelled?'Stopped by the technician. No completed result was returned.':error.message;
  return {status,facts:[],interpretation:message,evidence:{},coverage:check.sources.map(name=>({name,status,error})),
    assessments:[assessment(check.name,'insufficient',[],[],message,'Review collection coverage before retrying this check.')]};
}

export async function runGuidedCheck(session,request,{
  collectors,signal,operationId=randomUUID(),version,onLog,onProgress=()=>{},confirm=async()=>false,
  status=runStatus,health=runHealth,events=runCollector,native=runNative,network=runNetwork,registration=runRegistration,
  now=()=>new Date().toISOString()
}={}) {
  const {finding,check,input,target}=authorize(session,request);
  const directory=collectors.directory;
  if(check.activeNetwork && !await confirm(check,input))return {session,result:null};
  const startedAt=now(),started=performance.now();
  let result;
  try {
    signal?.throwIfAborted();
    onProgress('Checking the collector and case device');
    const device=await status(directory,signal,{onLog});
    if(version && device.version!==version)throw Object.assign(new Error('Restore the matching EventTrail collector before running this check.'),{code:'protocol-mismatch'});
    if(device.deviceName!==session.device.name)throw Object.assign(new Error('The computer name differs from the case. Start a new investigation on this device.'),{code:'different-device'});
    signal?.throwIfAborted();
    onProgress(check.name);
    if(check.activeNetwork)result=isolatedResult(check,await network(directory,check.id,input,signal,{onLog}));
    else if(check.id==='app.registration')result=isolatedResult(check,await registration(directory,target,signal,{onLog}));
    else if(check.id==='performance.sample') {
      const raw=await native(collectors.performance,{operation:'performance.collect',preset:input.preset},{signal,onProgress,onLog});
      result=performanceEvidence(raw,session.device);
    } else if(['system.storage','system.services'].includes(check.id)) {
      result=snapshotEvidence(check,await health(directory,signal,{onLog}),session,finding);
    } else {
      const end=now(),bounds={start:new Date(Date.parse(end)-86400000).toISOString(),end,hours:24};
      const raw=await events(directory,moduleById(eventModule[check.id]),bounds,signal,{onLog});
      result=check.id==='network.config'?snapshotEvidence(check,raw,session,finding):eventEvidence(check,raw,finding);
      result.evidence.window=bounds;
    }
  } catch(e) {
    const cancelled=signal?.aborted || e.name==='AbortError';
    const issue=supportedErrors.has(e.code)?e:collectionError(e);
    result=noResult(check,cancelled,cancelled?undefined:{code:issue.code,message:issue.message});
  }
  const {facts,evidence,coverage,interpretation,assessments,capped=false}=result;
  const limitations=[...new Set([...check.limitations,...(result.limitations || [])])];
  if(capped || coverage.some(s=>s.capped))limitations.push('A record limit or invalid row restricted the evidence. Review source counts.');
  const row={operationId,checkId:check.id,startedAt,completedAt:now(),durationMs:Math.round(performance.now()-started),
    ...(finding?{findingId:finding.id,findingTitle:finding.title.slice(0,200)}:{}),
    eventKeys:finding?.evidence.slice(-24).map(e=>e.eventKey).filter(Boolean) || [],
    status:result.status,input,facts:facts.map(v=>v.slice(0,2048)),evidence,coverage:coverage.map(s=>summary(s,check)),interpretation,assessments,limitations,capped};
  if(Buffer.byteLength(JSON.stringify(row))>60000) {
    row.evidence={omitted:true};
    row.capped=true;
    if(row.status==='read')row.status='partial';
    limitations.push('Detailed rows exceeded the case size limit. Only the bounded summary was retained.');
  }
  return appendCheck(session,row);
}
