import {isIPv4} from 'node:net';
import {NETWORK_CHECKS,eligibleIPv4,validateNetworkInput} from './network-checks.mjs';
import {invalidCheck,runCheckProcess} from './check-transport.mjs';

const observations={
  resolved:['dns','The Windows resolver returned IPv4 addresses.','Confirm the returned addresses are expected. The service was not contacted.'],
  'no-address':['dns','No eligible IPv4 destination was returned.','Check the name and expected record type. The service was not contacted.'],
  'dns-failed':['dns','Windows could not resolve this name.','Check spelling, DNS configuration and any required VPN. This result alone cannot identify the failing resolver.'],
  'tcp-connected':['tcp','The TCP connection opened and was closed.','The endpoint accepted a connection at this time. The application protocol was not tested.'],
  'tcp-refused':['tcp','Windows reported that the TCP connection was refused.','Verify the selected port, listener and policy. A refusal can come from an intermediary.'],
  'tcp-failed':['tcp','Windows reported a connectivity failure.','Check the adapter, route and destination. A reset or unreachable route does not establish a service outage.'],
  'echo-reply':['icmp','The configured gateway returned an echo reply.','The gateway answered this echo. Forwarding and internet connectivity were not tested.'],
  'no-echo':['icmp','No matching echo reply was received.','ICMP filtering and a connectivity problem can look alike. Confirm the adapter and route.']
};
const failures={
  'timed-out':['source-timeout','The check did not finish within its time limit.'],
  'not-gateway':['provider-unavailable','The selected address was not a current gateway on an active adapter. No echo was sent.'],
  'access-denied':['permission-denied','Windows denied this check under the current permissions or network policy.'],
  unsupported:['provider-unsupported','Windows does not support this check on this system.'],
  'provider-unavailable':['provider-unavailable','Windows could not supply the required network information.'],
  failed:['source-failed','The network check failed without a confirmed cause.']
};
const stages={dns:'Name resolution',tcp:'TCP connection',gateway:'Gateway selection',icmp:'Gateway echo'};
const keys=['protocolVersion','checkId','elapsedMs','host','port','stage','addresses','capped','outcome','address','nativeCode','roundTripMs'];

export function parseNetworkResult(result,input) {
  const {checkId,elapsedMs,host,port,stage,addresses,capped,outcome,address,nativeCode,roundTripMs}=result;
  const definition=NETWORK_CHECKS.find(item=>item.id===checkId);
  if (!definition || Object.keys(result).some(key=>!keys.includes(key)) || host!==input.host || port!==input.port ||
      !Array.isArray(addresses) || addresses.length>8 || new Set(addresses).size!==addresses.length ||
      !addresses.every(item=>typeof item==='string' && isIPv4(item)) || typeof capped!=='boolean' ||
      (capped && addresses.length!==8) || (nativeCode!==undefined && (!Number.isInteger(nativeCode) ||
        nativeCode< -2147483648 || nativeCode>4294967295)) ||
      typeof outcome!=='string' || typeof stage!=='string' ||
      (outcome==='echo-reply' ? !Number.isInteger(roundTripMs) || roundTripMs<0 || roundTripMs>10000 : roundTripMs!==undefined))
    throw invalidCheck();

  const literal=eligibleIPv4(host), selected=literal?host:addresses.find(eligibleIPv4);
  // Reconcile the stage with the requested target before accepting any facts.
  if ((literal && addresses.length) ||
      (checkId==='network.ping' && (!['gateway','icmp'].includes(stage) || address!==host)) ||
      (checkId==='network.dns' && stage!=='dns') ||
      (checkId==='network.tcp' && (selected ? stage!=='tcp' || address!==selected : stage!=='dns')) ||
      (stage==='dns' && (address!==undefined || (outcome==='resolved')!==(checkId==='network.dns' && addresses.length>0))) ||
      (outcome==='not-gateway' && stage!=='gateway') ||
      (Object.hasOwn(observations,outcome) ? observations[outcome][0]!==stage : !Object.hasOwn(failures,outcome)))
    throw invalidCheck();

  const observation=Object.hasOwn(observations,outcome)?observations[outcome]:null;
  const error=observation?null:{code:failures[outcome][0],message:failures[outcome][1]};
  const facts=[stages[stage]+' for '+host+(port?':'+port:'')+' after '+elapsedMs+' ms.'];
  if (addresses.length) facts.push('Resolver answers'+(capped?' (first eight)':'')+' · '+addresses.join(', '));
  if (address && !literal) facts.push('Selected IPv4 address · '+address);
  facts.push(observation?observation[1]:error.message);
  if (nativeCode!==undefined) facts.push('Windows status code · '+nativeCode);
  if (roundTripMs!==undefined) facts.push('Echo round trip · '+roundTripMs+' ms');
  const evidence={outcome,stage,elapsedMs,host,addresses};
  for (const key of ['port','address','nativeCode','roundTripMs']) if (result[key]!==undefined) evidence[key]=result[key];
  return {status:error?(addresses.length?'partial':'unavailable'):capped?'partial':'read',facts,
    interpretation:observation?observation[2]:'This check is inconclusive. Review the reported stage and source availability.',
    limitations:[...definition.limitations],evidence,capped,...(error?{error}:{})};
}

// One per desktop process across all renderers and operation types.
// A new process cannot implicitly enqueue an earlier operator's target.
let active=false, nextStart=0;
export async function runNetwork(directory,checkId,input,signal,options) {
  const destination=validateNetworkInput(checkId,input);
  signal?.throwIfAborted();
  if (active || performance.now()<nextStart)
    throw Object.assign(new Error('Wait for the active network check to finish and allow three seconds between starts.'),{code:'rate-limited'});
  active=true;
  nextStart=performance.now()+3000;
  try { return await runCheckProcess(directory,checkId,destination,signal,parseNetworkResult,options); }
  finally { active=false; }
}
