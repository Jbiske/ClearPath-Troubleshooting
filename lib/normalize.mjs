import { createHash } from 'node:crypto';
export const stableId = value => createHash('sha256').update(JSON.stringify(value)).digest('hex').slice(0,20);
const canonical = value => String(value || '').trim().toLowerCase();
const basename = value => String(value || '').split(/[\\/]/).pop();
function field(data,...names) {
  for (const name of names) { const key=Object.keys(data).find(k=>k.toLowerCase()===name.toLowerCase()); if (key && data[key]!==undefined && String(data[key]).trim()) return String(data[key]); }
  return '';
}
function code(value,hex=false) {
  if (!value) return '';
  const str=String(value).trim().toLowerCase();
  if (/^0x[0-9a-f]+$/.test(str)) return `0x${str.slice(2).padStart(8,'0')}`;
  if (hex && /^[0-9a-f]{8}$/.test(str)) return `0x${str}`;
  if (/^\d+$/.test(str)) return `0x${(Number(str)>>>0).toString(16).padStart(8,'0')}`;
  if (/^[0-9a-f]{8}$/.test(str)) return `0x${str}`;
  return str;
}
export function normalizeEvent(raw,index=0) {
  const event={...raw,id:Number(raw.id),level:Number(raw.level),provider:String(raw.provider || 'Unknown provider'),log:String(raw.log || 'Unknown log'),message:String(raw.message || ''),data:raw.data && typeof raw.data==='object' && !Array.isArray(raw.data) ? raw.data : {},properties:Array.isArray(raw.properties)?raw.properties:[]};
  const d=event.data, p=canonical(event.provider), props=event.properties;
  const structured={appName:field(d,'AppName','ApplicationName','ExeFileName'),faultingModule:field(d,'ModuleName'),exceptionCode:code(field(d,'ExceptionCode'),true),updateGuid:canonical(field(d,'updateGuid')),updateTitle:field(d,'updateTitle'),updateRevision:field(d,'updateRevisionNumber'),productCode:canonical(field(d,'ProductCode','ProductGuid')),productName:field(d,'ProductName'),interfaceGuid:canonical(field(d,'InterfaceGuid','DeviceGuid')),network:field(d,'SSID','ProfileName'),queryName:canonical(field(d,'QueryName')),errorCode:code(field(d,'errorCode','Error','Status')),reasonCode:field(d,'ReasonCode'),serviceName:field(d,'ServiceName')};
  let category=raw.moduleId || (event.log==='Application'?'applications':'system'), failureType='unclassified', outcome=event.level<=3?'unknown':'context', noise=false, recognized=false;
  if (p==='application error' && event.id===1000) {
    category='applications'; failureType='app-crash'; recognized=true; outcome='failure';
    structured.appName ||= String(props[0] || event.message.match(/Faulting application name:\s*([^,\r\n]+)/i)?.[1] || '');
    structured.faultingModule ||= String(props[3] || event.message.match(/Faulting module name:\s*([^,\r\n]+)/i)?.[1] || '');
    structured.exceptionCode ||= code(props[6] || event.message.match(/Exception code:\s*(0x[0-9a-f]+)/i)?.[1],true);
  } else if (p==='application hang' && event.id===1002) {
    category='applications'; failureType='app-hang'; recognized=true; outcome='failure'; structured.appName ||= String(props[0] || '');
  } else if (p==='windows error reporting' && event.id===1001 && /^(APPCRASH|BEX|BEX64)$/i.test(field(d,'EventName'))) {
    category='applications'; failureType='crash-report'; recognized=true; outcome='context'; structured.appName ||= field(d,'P1'); structured.faultingModule ||= field(d,'P4'); structured.exceptionCode ||= code(field(d,'P7'),true);
  } else if (p==='msiinstaller' && [11708,11707,1033].includes(event.id)) {
    category='applications'; failureType='app-installation'; recognized=true;
    structured.productName ||= event.message.match(/Product:\s*(.+?)\s*--/i)?.[1] || (event.id===1033 ? String(props[0]||'') : '');
    const status=field(d,'Status','ErrorCode') || (event.id===1033 ? String(props[3]??'') : '');
    structured.errorCode=code(status);
    const success=['0x00000000','0x00000669','0x00000bc2'].includes(structured.errorCode);
    outcome=event.id===11707 || (event.id===1033 && success)?'success':event.id===11708 || (/^0x[0-9a-f]+$/.test(structured.errorCode) && !success)?'failure':'context';
    if (structured.errorCode==='0x00000669') structured.rebootState='Restart initiated by installer';
    if (structured.errorCode==='0x00000bc2') structured.rebootState='Restart required to complete installation';
  } else if (p==='microsoft-windows-windowsupdateclient') {
    category='windows-update'; failureType=[19,20].includes(event.id)?'update-installation':'update-other'; recognized=[19,20].includes(event.id);
    if (event.id===19 || event.id===20) {
      outcome=event.id===19?'success':'failure';
      structured.updateTitle ||= String(props[event.id===19?0:1] || '');
      structured.updateGuid ||= canonical(props[event.id===19?1:2]);
      structured.updateRevision ||= String(props[event.id===19?2:3] || '');
      if (event.id===20) structured.errorCode ||= code(props[0] || event.message.match(/\b0x[0-9a-f]{8}\b/i)?.[0]);
    }
  } else if (p==='microsoft-windows-wlan-autoconfig' && [8001,8002,8003,11001,11002].includes(event.id)) {
    category='networking'; failureType=event.id===8003?'network-disconnection':[11001,11002].includes(event.id)?'network-association':'network-connection'; recognized=true;
    outcome=[8001,11001].includes(event.id)?'success':[8002,11002].includes(event.id)?'failure':'context';
  } else if (p==='microsoft-windows-dns-client' && event.id===1014) { category='networking'; failureType='dns-timeout'; outcome='failure'; recognized=true; }
  else if ((p==='microsoft-windows-kernel-power' && event.id===41) || (p==='eventlog' && event.id===6008)) { category='system'; failureType='unexpected-shutdown'; outcome='failure'; recognized=true; }
  else if (p==='service control manager' && [7000,7001,7009,7011,7023,7024,7031,7034].includes(event.id)) { category='system'; failureType='service-failure'; outcome='failure'; recognized=true; structured.serviceName ||= field(d,[7009,7011].includes(event.id)?'param2':'param1'); }
  else if (p==='microsoft-windows-distributedcom' && event.id===10016) { category='system'; noise=true; outcome='context'; failureType='permission-warning'; recognized=true; }
  structured.appName=basename(structured.appName);
  structured.faultingModule=basename(structured.faultingModule);
  const component=structured.appName || structured.updateTitle || structured.productName || structured.network || structured.queryName || structured.serviceName || '';
  let componentKey='';
  if (failureType.startsWith('app-') || failureType==='crash-report') componentKey=canonical(structured.appName || structured.productCode || structured.productName);
  else if (failureType.startsWith('update-')) componentKey=structured.updateGuid || canonical(structured.updateTitle);
  else if (failureType.startsWith('network-')) componentKey=structured.interfaceGuid && structured.network ? `${structured.interfaceGuid}/${canonical(structured.network)}` : '';
  else if (failureType==='dns-timeout') componentKey=structured.queryName;
  else if (failureType==='service-failure') componentKey=canonical(structured.serviceName);
  const eventKey=stableId([event.log,event.provider,event.recordId??index,event.time]);
  // A missing app/update identity cannot merge unrelated failures or establish recovery.
  const strictIdentity=['app-crash','app-hang','app-installation','update-installation','network-connection','network-association','crash-report'].includes(failureType);
  const groupKey=[category,failureType,p,strictIdentity ? componentKey || eventKey : componentKey,event.id,structured.updateRevision,structured.faultingModule.toLowerCase(),structured.exceptionCode,structured.errorCode,structured.reasonCode];
  return {...event,eventKey,category,structured,component,componentKey,failureType,outcome,noise,recognized,groupKey:stableId(groupKey),identityIncomplete:strictIdentity&&!componentKey};
}
export function normalizeEvents(events) {
  const map=new Map(); let invalidCount=0;
  for (const [index,event] of events.entries()) {
    if (!event || !Number.isFinite(Date.parse(event.time)) || !Number.isInteger(Number(event.id))) {invalidCount++;continue;}
    const e=normalizeEvent(event,index);
    const source={moduleId:e.moduleId,sourceName:e.sourceName};
    if (!map.has(e.eventKey)) map.set(e.eventKey,{...e,collectionSources:[source]});
    else {const prior=map.get(e.eventKey);if(!prior.collectionSources.some(s=>s.moduleId===source.moduleId && s.sourceName===source.sourceName))prior.collectionSources.push(source);}
  }
  return {events:[...map.values()].sort((a,b)=>Date.parse(a.time)-Date.parse(b.time)),invalidCount,duplicateCount:events.length-map.size-invalidCount};
}
export function sameComponent(a,b) {
  if (!a.componentKey || !b.componentKey) return false;
  if (a.category==='windows-update' && b.category==='windows-update') {
    if (a.structured.updateRevision && b.structured.updateRevision && a.structured.updateRevision!==b.structured.updateRevision) return false;
    if (a.structured.updateGuid && b.structured.updateGuid) return a.structured.updateGuid===b.structured.updateGuid;
    return Boolean(a.structured.updateTitle && b.structured.updateTitle && canonical(a.structured.updateTitle)===canonical(b.structured.updateTitle));
  }
  return a.category===b.category && a.componentKey===b.componentKey;
}
