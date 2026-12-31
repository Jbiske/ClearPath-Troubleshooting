import { createHash } from 'node:crypto';
export const stableId = value => createHash('sha256').update(JSON.stringify(value)).digest('hex').slice(0,20);
const canonical = value => String(value ?? '').trim().toLowerCase();
const basename = value => String(value ?? '').split(/[\\/]/).pop();
function field(data,...names) {
  for (const name of names) { const key=Object.keys(data).find(k=>k.toLowerCase()===name.toLowerCase()); if (key && ['string','number'].includes(typeof data[key]) && String(data[key]).trim()) return String(data[key]).trim(); }
  return '';
}
function code(value,hex=false) {
  const str=canonical(value);
  if (/^0x[0-9a-f]{1,8}$/.test(str)) return '0x'+str.slice(2).padStart(8,'0');
  if (hex && /^[0-9a-f]{8}$/.test(str)) return '0x'+str;
  // HRESULTs can be emitted as signed decimal. Avoid wrapping an out-of-range
  // value into an unrelated supported code.
  if (/^-?\d+$/.test(str)) {
    const n=Number(str);
    if (n>=-0x80000000 && n<=0xffffffff) return '0x'+(n>>>0).toString(16).padStart(8,'0');
  }
  if (/^[0-9a-f]{8}$/.test(str)) return '0x'+str;
  return str;
}
function identifier(value) {
  const id=canonical(value).replace(/^\{([^{}]+)\}$/,'$1');
  return /^0{8}-0{4}-0{4}-0{4}-0{12}$/.test(id) ? '' : id;
}
const controllers=['storahci','stornvme','storport','microsoft-windows-storport','iastora','iastorac','iastorvd'];
function storageSignal(provider,id) {
  if (controllers.includes(provider) && id===129) return 'controller-reset';
  if (provider==='disk' && id===153) return 'io-retry';
  if (provider==='disk' && id===157) return 'unexpected-removal';
  if (['ntfs','microsoft-windows-ntfs'].includes(provider) && [55,98].includes(id)) return 'filesystem';
}
function hardwareSignal(data,id) {
  // WHEA_ERROR_SEVERITY is distinct from System/Level and from ErrorSource.
  const severity=canonical(field(data,'ErrorSeverity')).replace(/^wheaerrsev/,'');
  const values=['recoverable','fatal','corrected','informational'];
  const explicit=/^[0-3]$/.test(severity) ? values[Number(severity)] : values.find(value=>value===severity);
  // Provider templates, not the Windows warning level, distinguish these cases.
  // Unknown and contradictory formats remain generic observations.
  const documented=[1,16,18,20,22,24,26,29,40,42,44,46,48].includes(id) ? 'fatal'
    : [2,17,19,21,23,25,27,28,41,43,45,47,49].includes(id) ? 'corrected' : undefined;
  if (severity && (!explicit || documented && explicit!==documented)) return;
  return explicit || documented;
}
export function normalizeEvent(raw,index=0) {
  const event={...raw,id:Number(raw.id),level:Number(raw.level),provider:String(raw.provider || 'Unknown provider'),log:String(raw.log || 'Unknown log'),message:String(raw.message || ''),data:raw.data && typeof raw.data==='object' && !Array.isArray(raw.data) ? raw.data : {},properties:Array.isArray(raw.properties)?raw.properties:[]};
  const d=event.data, p=canonical(event.provider), props=event.properties;
  const log=canonical(event.log), system=log==='system', application=log==='application';
  const structured={appName:field(d,'AppName','ApplicationName','ExeFileName'),faultingModule:field(d,'ModuleName'),exceptionCode:code(field(d,'ExceptionCode'),true),updateGuid:canonical(field(d,'updateGuid')),updateTitle:field(d,'updateTitle'),updateRevision:field(d,'updateRevisionNumber'),productCode:canonical(field(d,'ProductCode','ProductGuid')),productName:field(d,'ProductName'),interfaceGuid:canonical(field(d,'InterfaceGuid','DeviceGuid')),network:field(d,'SSID','ProfileName'),queryName:canonical(field(d,'QueryName')),errorCode:code(field(d,'errorCode','Error','Status')),reasonCode:field(d,'ReasonCode'),serviceName:field(d,'ServiceName')};
  let category=raw.moduleId || (application?'applications':'system'), failureType='unclassified', outcome=event.level<=3?'unknown':'context', noise=false, recognized=false;
  if (application && p==='application error' && event.id===1000) {
    category='applications'; failureType='app-crash'; recognized=true; outcome='failure';
    structured.appName ||= field(d,'AppPath') || String(props[0] || event.message.match(/Faulting application name:\s*([^,\r\n]+)/i)?.[1] || '');
    structured.appVersion=field(d,'AppVersion','ApplicationVersion','FileVersion') || String(props[1] || '');
    structured.moduleVersion=field(d,'ModuleVersion') || String(props[4] || '');
    structured.reportId=identifier(field(d,'IntegratorReportId','ReportId'));
    structured.faultingModule ||= field(d,'ModulePath') || String(props[3] || event.message.match(/Faulting module name:\s*([^,\r\n]+)/i)?.[1] || '');
    structured.exceptionCode ||= code(props[6] || event.message.match(/Exception code:\s*(0x[0-9a-f]+)/i)?.[1],true);
  } else if (application && p==='application hang' && event.id===1002) {
    category='applications'; failureType='app-hang'; recognized=true; outcome='failure'; structured.appName ||= String(props[0] || '');
    structured.appVersion=field(d,'AppVersion','ApplicationVersion','FileVersion') || String(props[1] || '');
    structured.hangType=field(d,'HangType');
    structured.reportId=identifier(field(d,'ReportId','IntegratorReportId'));
  } else if (application && p==='windows error reporting' && event.id===1001 &&
      /^(APPCRASH|BEX|BEX64|AppHangB1|AppHangXProcB1)$/i.test(field(d,'EventName'))) {
    const reportType=field(d,'EventName'), hang=/^AppHang/i.test(reportType);
    category='applications'; failureType=hang?'hang-report':'crash-report'; recognized=true; outcome='context';
    structured.reportType=reportType;
    structured.reportId=identifier(field(d,'ReportId'));
    structured.appName ||= field(d,'P1');
    structured.appVersion=field(d,'AppVersion','ApplicationVersion','P2');
    if (!hang) {
      structured.faultingModule ||= field(d,'P4');
      structured.moduleVersion=field(d,'ModuleVersion','P5');
      structured.exceptionCode ||= code(field(d,/^BEX/i.test(reportType)?'P8':'P7'),true);
    }
  } else if (application && p==='msiinstaller' && [11708,11707,1033].includes(event.id)) {
    category='applications'; failureType='app-installation'; recognized=true;
    structured.productName ||= event.message.match(/Product:\s*(.+?)\s*--/i)?.[1] || (event.id===1033 ? String(props[0]||'') : '');
    const status=field(d,'Status','ErrorCode') || (event.id===1033 ? String(props[3]??'') : '');
    structured.errorCode=code(status);
    const success=['0x00000000','0x00000669','0x00000bc2'].includes(structured.errorCode);
    outcome=event.id===11707 || (event.id===1033 && success)?'success':event.id===11708 || (/^0x[0-9a-f]+$/.test(structured.errorCode) && !success)?'failure':'context';
    if (structured.errorCode==='0x00000669') structured.rebootState='Restart initiated by installer';
    if (structured.errorCode==='0x00000bc2') structured.rebootState='Restart required to complete installation';
  } else if ((system || log==='microsoft-windows-windowsupdateclient/operational') && p==='microsoft-windows-windowsupdateclient') {
    category='windows-update'; failureType='update-other';
    structured.updateServiceGuid=identifier(field(d,'serviceGuid'));
    if (event.id===19 || event.id===20) {
      failureType='update-installation'; recognized=true;
      outcome=event.id===19?'success':'failure';
      structured.updateTitle ||= String(props[event.id===19?0:1] || '');
      structured.updateGuid ||= props[event.id===19?1:2];
      structured.updateRevision ||= String(props[event.id===19?2:3] ?? '');
      if (event.id===20) structured.errorCode ||= code(props[0] || event.message.match(/\b0x[0-9a-f]{8}\b/i)?.[0]);
    } else if (system && event.id===21) {
      failureType='update-restart'; recognized=true; outcome='context';
      structured.rebootState='Windows Update requested a restart at the event time';
    } else if (!system && [25,31].includes(event.id)) {
      // Event 31 changed property order between versions. Rely on named fields.
      failureType=event.id===25?'update-scan':'update-download'; recognized=true; outcome='failure';
      if (event.id===25) structured.errorCode ||= code(props[0]);
    }
    structured.updateGuid=identifier(structured.updateGuid);
    structured.updateRevision=structured.updateRevision.trim().replace(/^0+(?=\d+$)/,'');
  } else if (log==='microsoft-windows-wlan-autoconfig/operational' && p==='microsoft-windows-wlan-autoconfig' && [8001,8002,8003,11001,11002].includes(event.id)) {
    category='networking'; failureType=event.id===8003?'network-disconnection':[11001,11002].includes(event.id)?'network-association':'network-connection'; recognized=true;
    outcome=[8001,11001].includes(event.id)?'success':[8002,11002].includes(event.id)?'failure':'context';
  } else if (system && p==='microsoft-windows-dns-client' && event.id===1014) { category='networking'; failureType='dns-timeout'; outcome='failure'; recognized=true; }
  else if (system && ((p==='microsoft-windows-kernel-power' && event.id===41) || (p==='eventlog' && event.id===6008))) {
    category='system'; failureType='unexpected-shutdown'; outcome='failure'; recognized=true;
    if (event.id===41) structured.bugCheckCode=code(field(d,'BugcheckCode'));
  }
  else if (system && ['microsoft-windows-wer-systemerrorreporting','bugcheck'].includes(p) && event.id===1001) {
    category='system'; failureType='bug-check'; outcome='failure'; recognized=true;
    structured.bugCheckCode=code(field(d,'BugcheckCode') || field(d,'param1').match(/^0x[0-9a-f]+/i)?.[0]);
  }
  else if (system && ((p==='user32' && event.id===1074) || (p==='eventlog' && [6005,6006].includes(event.id)) || (p==='microsoft-windows-kernel-general' && [12,13].includes(event.id)))) {
    category='system'; failureType='restart-history'; outcome='context'; recognized=true;
  }
  else if (system && p==='service control manager' && [7000,7001,7009,7011,7022,7023,7024,7031,7032,7034,7036,7040,7045].includes(event.id)) {
    category='system'; recognized=true;
    structured.serviceName ||= field(d,event.id===7032?'param3':[7009,7011].includes(event.id)?'param2':'param1');
    if (event.id===7001) structured.dependency=field(d,'param2');
    if (event.id===7036) {
      const explicit=field(d,'CurrentState','ServiceState','State');
      structured.serviceState=explicit || field(d,'param2');
      // Only named state fields can represent a numeric SERVICE_STATUS code.
      // Localized param2 text stays context unless the whole value is known.
      const running=/^(?:service_)?running$/i.test(structured.serviceState) || (explicit && code(explicit)==='0x00000004');
      failureType='service-failure'; outcome=running?'success':'context';
    } else if ([7040,7045].includes(event.id)) { failureType='service-change'; outcome='context'; }
    else { failureType='service-failure'; outcome='failure'; }
  }
  else if (system && p==='microsoft-windows-resource-exhaustion-detector' && event.id===2004) {
    category='system'; failureType='resource-exhaustion'; outcome='failure'; recognized=true;
  }
  else if (log==='setup' && p==='microsoft-windows-servicing' && [1,2,3,4].includes(event.id)) {
    category='system'; failureType='servicing'; recognized=true; outcome=event.id===3?'failure':'context';
    structured.packageName=field(d,'identifier','PackageIdentifier','PackageName');
    if (event.id===4) structured.rebootState='Servicing requested a restart at the event time';
  }
  else if (p==='microsoft-windows-kernel-pnp' && [400,403,410,411,412,420,430,442].includes(event.id) &&
      log==='microsoft-windows-kernel-pnp/configuration') {
    category='system'; recognized=true;
    structured.deviceName=field(d,'DeviceInstanceId','DeviceId','DeviceName');
    structured.driverName=field(d,'DriverName','DriverPackageId');
    structured.driverVersion=field(d,'DriverVersion');
    structured.driverProvider=field(d,'DriverProvider');
    structured.deviceProblem=field(d,'Problem');
    if ([403,412].includes(event.id)) structured.rebootState='Device setup requested a restart at the event time';
    outcome=event.level>=1 && event.level<=3?'observation':'context';
    failureType=outcome==='observation'?'device-warning':'device-change';
  }
  else if (system && event.level>=1 && event.level<=3) {
    // Recognize a signal only. Even a corrected hardware warning is worth
    // checking against the symptom, without declaring the device faulty.
    if (p==='microsoft-windows-whea-logger') failureType='hardware-warning';
    else if (['disk','ntfs','microsoft-windows-ntfs','volmgr',...controllers].includes(p)) failureType='storage-warning';
    else if (['microsoft-windows-kernel-pnp','microsoft-windows-userpnp','microsoft-windows-devicesetupmanager','microsoft-windows-driverframeworks-usermode'].includes(p)) failureType='device-warning';
    else if (['microsoft-windows-tcpip','microsoft-windows-ndis'].includes(p) || p.startsWith('netwtw')) failureType='network-driver';
    else if (p==='microsoft-windows-distributedcom' && event.id===10016) { category='system'; noise=true; outcome='context'; failureType='permission-warning'; recognized=true; }
    if (['hardware-warning','storage-warning','device-warning','network-driver'].includes(failureType)) {
      category=failureType==='network-driver'?'networking':'system';
      structured.deviceName=field(d,'DeviceName','DeviceInstanceId','DeviceId','Device','DriveName','VolumeName','DiskNumber');
      recognized=true; outcome='observation';
      if (failureType==='storage-warning') structured.storageSignal=storageSignal(p,event.id);
      if (failureType==='hardware-warning') {
        structured.hardwareSignal=hardwareSignal(d,event.id);
        structured.deviceName=field(d,'PrimaryDeviceName','DeviceName','DeviceInstanceId','FRUText') || (field(d,'ApicId') ? 'Processor APIC '+field(d,'ApicId') : '');
        if (structured.hardwareSignal==='informational') outcome='context';
      }
      if (failureType==='device-warning' || failureType==='network-driver') {
        structured.driverName=field(d,'DriverName','DriverPackageId');
        structured.driverVersion=field(d,'DriverVersion');
      }
    }
  }
  structured.appName=basename(structured.appName);
  structured.faultingModule=basename(structured.faultingModule);
  const component=structured.appName || structured.updateTitle || structured.productName || structured.network || structured.queryName || structured.deviceName || structured.serviceName || structured.packageName || '';
  let componentKey='';
  if (failureType.startsWith('app-') || ['crash-report','hang-report'].includes(failureType)) componentKey=canonical(structured.appName || structured.productCode || structured.productName);
  else if (failureType==='update-scan') componentKey=structured.updateServiceGuid;
  else if (failureType.startsWith('update-')) componentKey=structured.updateGuid || canonical(structured.updateTitle);
  else if (failureType.startsWith('network-')) componentKey=structured.interfaceGuid && structured.network ? `${structured.interfaceGuid}/${canonical(structured.network)}` : '';
  else if (failureType==='dns-timeout') componentKey=structured.queryName;
  else if (failureType.startsWith('service-')) componentKey=canonical(structured.serviceName);
  else if (failureType==='servicing') componentKey=canonical(structured.packageName);
  else if (failureType==='bug-check') componentKey=structured.bugCheckCode;
  else if (failureType==='device-change') componentKey=canonical(structured.deviceName);
  if (outcome==='observation') componentKey=canonical(structured.deviceName || structured.interfaceGuid);
  const eventKey=stableId([event.log,event.provider,event.recordId??index,event.time]);
  // A missing app/update identity cannot merge unrelated failures or establish recovery.
  const strictIdentity=['app-crash','app-hang','app-installation','update-installation','update-download','network-connection','network-association','crash-report','hang-report','service-failure','servicing'].includes(failureType);
  const groupKey=[category,failureType,p,strictIdentity ? componentKey || eventKey : componentKey,event.id,structured.updateRevision,structured.faultingModule.toLowerCase(),structured.exceptionCode,structured.errorCode,structured.reasonCode];
  // Preserve stable finding IDs unless added evidence separates distinct signals.
  if (failureType==='unexpected-shutdown' && structured.bugCheckCode && structured.bugCheckCode!=='0x00000000') groupKey.push(structured.bugCheckCode);
  if (failureType.startsWith('update-') && !structured.updateGuid && structured.updateTitle) groupKey.push('title');
  if (structured.hardwareSignal) groupKey.push(structured.hardwareSignal);
  if (structured.hangType) groupKey.push(canonical(structured.hangType));
  if (!recognized) groupKey.push(log);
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
    if (a.structured.updateRevision!==b.structured.updateRevision) return false;
    if (a.structured.updateGuid || b.structured.updateGuid) return a.structured.updateGuid===b.structured.updateGuid;
    return Boolean(a.structured.updateTitle && b.structured.updateTitle && canonical(a.structured.updateTitle)===canonical(b.structured.updateTitle));
  }
  return a.category===b.category && a.componentKey===b.componentKey;
}
