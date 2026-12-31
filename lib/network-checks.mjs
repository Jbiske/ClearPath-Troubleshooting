// Imported by both the sandboxed renderer and the trusted IPC boundary.
// These checks have no default destination and never run during preflight.
const shared = {
  profiles:Object.freeze(['network','general']),
  permissions:'Standard account. The current Windows network policy still applies.',
  limits:'One user-selected IPv4 destination per run. At most one active test and one start per three seconds.',
  duration:'Up to 10 seconds including helper startup.'
};
export const NETWORK_CHECKS = Object.freeze([
  {
    id:'network.dns',name:'Resolve a hostname',
    description:'Ask the Windows resolver for IPv4 addresses for one exact hostname.',
    input:'One fully qualified ASCII hostname, without a trailing dot.',
    sources:['Windows name resolver'],
    limits:shared.limits+' Up to eight distinct IPv4 answers retained. No connection to the resolved service.',
    interpretation:'An answer supports name resolution only. Check the expected address and test the service separately.',
    limitations:['Windows can use cached answers, the hosts file or configured resolvers. A result does not identify which server answered.',
      'No IPv6 query. A missing IPv4 record alone cannot establish a DNS outage.']
  },
  {
    id:'network.tcp',name:'Check one TCP connection',
    description:'Open and immediately close a TCP connection to one selected port. No application data is sent.',
    input:'One IPv4 address or fully qualified ASCII hostname and one integer port from 1 to 65535.',
    sources:['Windows TCP stack','Windows name resolver for hostnames'],
    limits:shared.limits+' A hostname uses the first eligible IPv4 answer only. No retries, redirects or credentials.',
    interpretation:'Distinguish a name lookup failure from a rejected connection or a connection that did not finish.',
    limitations:['An accepted connection does not establish application health, authentication or TLS compatibility.',
      'Firewall rules, routing and an unavailable service can all affect the result. Other endpoint addresses are untested.']
  },
  {
    id:'network.ping',name:'Check a configured gateway',
    description:'Send one ICMP echo to the selected IPv4 gateway after confirming Windows lists it on an active adapter.',
    input:'One IPv4 address from the current gateway list.',
    sources:['Windows adapter gateway configuration','ICMP echo'],
    limits:shared.limits+' One echo request with an empty payload and a two-second reply window.',
    interpretation:'A reply demonstrates an ICMP path to this gateway during the test. A missing reply remains inconclusive.',
    limitations:['A gateway can ignore or filter ICMP while forwarding traffic. Gateway configuration alone cannot identify the route a particular app uses.']
  }
].map(item=>Object.freeze({...shared,...item,sources:Object.freeze(item.sources),limitations:Object.freeze(item.limitations)})));

export const isNetworkCheck = id => NETWORK_CHECKS.some(item=>item.id===id);

export function eligibleIPv4(value) {
  if (typeof value!=='string' || value.length>15 || /[^\d.]/.test(value)) return false;
  const parts=value.split('.');
  return parts.length===4 && parts.every(p=>/^(0|[1-9]\d{0,2})$/.test(p) && Number(p)<256)
    && Number(parts[0])>0 && Number(parts[0])<224 && parts[3]!=='255';
}

function fullName(value) {
  if (typeof value!=='string' || value.length>253 || /[^a-z0-9.-]/i.test(value)) return false;
  const labels=value.split('.');
  // No numeric TLD, legacy numeric host forms or local multicast names.
  return labels.length>1 && /^[a-z]/i.test(labels.at(-1)) && !/^(local|localhost)$/i.test(labels.at(-1))
    && labels.every(label=>label.length>=1 && label.length<=63 && !label.startsWith('-') && !label.endsWith('-'));
}

export function validateNetworkInput(checkId,input) {
  const tcp=checkId==='network.tcp';
  if (!isNetworkCheck(checkId) || !input || typeof input!=='object' || Array.isArray(input)
      || !Object.hasOwn(input,'host') || (tcp && !Object.hasOwn(input,'port'))
      || Object.keys(input).length!==(tcp?2:1))
    throw new Error('Specify exactly one network destination and only the requested fields.');
  const {host,port}=input;
  if (!(checkId!=='network.dns' && eligibleIPv4(host)) && !(checkId!=='network.ping' && fullName(host)))
    throw new Error(checkId==='network.ping'?'Choose a configured gateway IPv4 address.':
      'Enter one fully qualified ASCII hostname'+(tcp?' or IPv4 address':'')+' without a URL, suffix dot, path or credentials.');
  if (tcp && (!Number.isInteger(port) || port<1 || port>65535)) throw new Error('Choose a single TCP port from 1 to 65535.');
  return {host:host.toLowerCase(),...(tcp?{port}:{})};
}

export function validateAppName(appName) {
  if (typeof appName!=='string' || appName.length>120 || /[^a-z0-9 _().-]/i.test(appName)
      || !/^[a-z0-9_][a-z0-9 _().-]*\.exe$/i.test(appName) || appName.includes('..'))
    throw new Error('Select a finding with a plain executable filename ending in .exe.');
  return appName;
}
