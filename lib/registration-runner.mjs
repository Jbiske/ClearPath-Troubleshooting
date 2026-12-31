import {invalidCheck,runCheckProcess} from './check-transport.mjs';
import {validateAppName} from './network-checks.mjs';

const issues={
  'access-denied':['permission-denied','Windows denied access to registration data.'],
  'provider-unavailable':['provider-unavailable','Registration data could not be read consistently.'],
  'timed-out':['source-timeout','The registry time limit was reached.'],
  'value-withheld':['source-incomplete','Potentially sensitive registration text was withheld.'],
  failed:['source-failed','The registry check could not finish.']
};
const only=(obj,keys)=>obj && typeof obj==='object' && !Array.isArray(obj) && Object.keys(obj).every(key=>keys.includes(key));
const bounded=(n,max)=>Number.isInteger(n) && n>=0 && n<=max;
const fields=['displayName','displayVersion','publisher'];
function validEntry(entry) {
  return only(entry,fields) && fields.every(key=>typeof entry[key]==='string' && entry[key].length<=160 &&
    !/[\p{Cc}\\]|:\//u.test(entry[key]));
}
function validView(source,index) {
  if (!only(source,['view','scanned','count','capped','status','issue','nativeCode']) ||
      source.view!==['Registry64','Registry32'][index] || !bounded(source.scanned,512) ||
      !bounded(source.count,Math.min(source.scanned,8)) || typeof source.capped!=='boolean' ||
      (source.issue!==undefined && (typeof source.issue!=='string' || !Object.hasOwn(issues,source.issue))) ||
      (source.nativeCode!==undefined && (!Number.isInteger(source.nativeCode) ||
        source.nativeCode< -2147483648 || source.nativeCode>4294967295))) return false;
  return source.status===(!source.issue && !source.capped?'read':source.scanned?'partial':'unavailable');
}

function interpret(result,{appName}) {
  const {elapsedMs,entries,views}=result;
  if (!only(result,['protocolVersion','checkId','appName','elapsedMs','entries','views']) || result.appName!==appName ||
      !Array.isArray(entries) || entries.length>8 || !entries.every(validEntry) ||
      !Array.isArray(views) || views.length!==2 || !views.every(validView) ||
      entries.length!==views[0].count+views[1].count) throw invalidCheck();
  const status=views.every(v=>v.status==='read')?'read':views.every(v=>v.status==='unavailable')?'unavailable':'partial';
  const capped=views.some(v=>v.capped);
  const issue=Object.keys(issues).find(code=>views.some(v=>v.issue===code));
  const outcome=entries.length?'matched':status==='read'?'no-match':issue || 'incomplete';
  const facts=['Machine-wide registrations with the icon filename '+appName+' · '+entries.length+' in '+elapsedMs+' ms.'];
  for (const view of views) {
    facts.push(view.view+' · '+view.status+', '+view.scanned+' examined, '+view.count+' matches.'+
      (view.capped?' Limit reached.':'')+(view.issue?' '+issues[view.issue][1]:'')+
      (view.nativeCode!==undefined?' Windows status code '+view.nativeCode+'.':''));
  }
  // Keep display summaries short. The structured evidence retains the bounded fields.
  for (const entry of entries) {
    const summary=Array.from([entry.displayName,entry.displayVersion,entry.publisher].filter(Boolean).join(' · '));
    facts.push(summary.slice(0,68).join('')+(summary.length>68?'…':'') || 'No published details available.');
  }
  const error=issue?{code:issues[issue][0],message:issues[issue][1]}:null;
  return {status,facts,capped,interpretation:entries.length?'Compare the published version with the event. A shared icon filename is a lead only.':
    status==='read'?'No exact icon filename matched in the machine-wide registrations.':'Incomplete registration coverage prevents a reliable comparison.',
    limitations:['Per-user installations and products with a different or missing icon can be absent here.',
      'Registration data can be stale. A product version can differ from the file version. No file was opened or verified.'],
    evidence:{outcome,appName,elapsedMs,entries,views},...(error?{error}:{})};
}

export async function runRegistration(directory,appName,signal,options) {
  return runCheckProcess(directory,'app.registration',{appName:validateAppName(appName)},signal,interpret,options);
}
