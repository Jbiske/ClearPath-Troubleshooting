import { createInvestigation } from './investigation.mjs';
import { analyzeInvestigation } from './analysis.mjs';
import { attachObservation, selectedReadings } from './profile-observations.mjs';
import { performanceFixture } from './performance-fixture.mjs';
import { profileById } from './profiles.mjs';
export function demo(input={mode:'targeted',problemDescription:'Outlook crashes when Wi-Fi disconnects; Windows updates also fail.',hours:24},previous) {
  if (typeof input==='number') input={mode:'general',problemDescription:'',hours:input};
  const now=Date.now(); const end=new Date(now).toISOString();
  const session=createInvestigation(input,previous,end);
  const make=(id,provider,moduleId,minutes,data,message,level=2)=>({id,provider,moduleId,log:moduleId==='applications'?'Application':moduleId==='networking'?'Microsoft-Windows-WLAN-AutoConfig/Operational':'System',level,recordId:100000+id+minutes,time:new Date(now-minutes*60000).toISOString(),data,message,properties:[],xml:`<Event><System><Provider Name="${provider}"/><EventID>${id}</EventID></System><EventData>Sample XML for demonstration only</EventData></Event>`,truncatedFields:[]});
  const events=[
    ...[43,28,12].map(minutes=>make(1000,'Application Error','applications',minutes,{AppName:'Outlook.exe',ModuleName:'sample-addin.dll',ExceptionCode:'c0000005',ProcessId:String(minutes*100)},`Sample crash at process ${minutes*100}; faulting application Outlook.exe. Evidence is illustrative.`)),
    make(1001,'Windows Error Reporting','applications',11,{EventName:'APPCRASH',P1:'Outlook.exe',P4:'sample-addin.dll',P7:'c0000005'},'Sample Windows Error Reporting signature.',4),
    make(20,'Microsoft-Windows-WindowsUpdateClient','windows-update',32,{updateGuid:'sample-update-guid',updateTitle:'Example cumulative update',updateRevisionNumber:'1',errorCode:'0x80072ee7'},'Sample update installation failure; not from this PC.'),
    make(19,'Microsoft-Windows-WindowsUpdateClient','windows-update',8,{updateGuid:'sample-update-guid',updateTitle:'Example cumulative update',updateRevisionNumber:'1'},'Sample successful later update installation.',4),
    make(8002,'Microsoft-Windows-WLAN-AutoConfig','networking',34,{InterfaceGuid:'sample-adapter',SSID:'Sample office network',ReasonCode:'1'},'Sample Wi-Fi connection failure.'),
    make(8001,'Microsoft-Windows-WLAN-AutoConfig','networking',30,{InterfaceGuid:'sample-adapter',SSID:'Sample office network'},'Sample Wi-Fi connected successfully.',4),
    {...make(1014,'Microsoft-Windows-DNS-Client','networking',33,{QueryName:'sample.example'},'Sample DNS timeout.'),log:'System'},
    ...[44,13].map(minutes=>make(7031,'Service Control Manager','system',minutes,{param1:'Example Sync Service'},'Sample sync service terminated unexpectedly.')),
    make(7036,'Service Control Manager','system',9,{param1:'Example Sync Service',param2:'running'},'Sample service entered the running state.',4),
    make(129,'stornvme','system',52,{DeviceName:'Sample NVMe controller'},'Sample storage controller warning.',3),
    make(41,'Microsoft-Windows-Kernel-Power','system',49,{BugcheckCode:'0'},'Sample incomplete shutdown record.',1),
    make(12,'Microsoft-Windows-Kernel-General','system',48,{},'Sample operating system start.',4),
    make(2004,'Microsoft-Windows-Resource-Exhaustion-Detector','system',14,{},'Sample low virtual memory event.',3),
    {...make(10016,'Microsoft-Windows-DistributedCOM','system',40,{},'Sample common DCOM warning.',3),log:'System'}
  ].filter(e=>session.diagnosticCategories.includes(e.moduleId) && Date.parse(e.time)>=Date.parse(session.timeWindow.start) && Date.parse(e.time)<=Date.parse(session.timeWindow.end));
  const snapshots=[];
  const snapshot=(name,details,moduleId='system')=>snapshots.push({name,moduleId,details,collectedAt:end,historical:false});
  if (session.diagnosticCategories.includes('system')) {
    snapshot('Service status',[{Name:'ExampleSync',DisplayName:'Example Sync Service',State:'Running',StartMode:'Auto',Dependencies:['ExampleTransport']},{Name:'ExampleTransport',DisplayName:'Example Transport',State:'Running',StartMode:'Auto',Dependencies:[]}]);
    snapshot('Device inventory',[{Manufacturer:'Example',Model:'Workbook 14',Processor:['Example 8-core processor'],MemoryBytes:16*1073741824,OSVersion:'10.0.26100',OSBuild:previous?'26100.2152':'26100.2033',BiosVersion:previous?'1.12.0':'1.11.0',VideoControllers:['Example integrated graphics'],LastBootTime:new Date(now-48*60000).toISOString()}]);
    snapshot('Battery health',[{Id:'sample-battery',Name:'Battery 1',State:'present',DesignedCapacity:60000,FullChargedCapacity:39000,CycleCount:468,CapacityUnit:'mWh',Errors:[]}]);
    snapshot('Storage health',[{Id:'sample-drive',Name:'Example NVMe SSD',MediaType:'SSD',BusType:'NVMe',SizeBytes:512*1073741824,HealthStatus:'Healthy',Wear:18,Temperature:38,PowerOnHours:2850,ReadErrorsUncorrected:0,WriteErrorsUncorrected:0}]);
    snapshot('Storage space',[{Drive:'C:',FileSystem:'NTFS',SizeBytes:512*1073741824,FreeBytes:(previous?38:22)*1073741824}]);
  }
  if (session.diagnosticCategories.includes('networking')) {
    snapshot('Current network adapters',[{Name:'Wi-Fi',InterfaceGuid:'sample-adapter',InterfaceDescription:'Example wireless adapter',DriverVersion:previous?'23.90.1':'23.80.0',Status:'Up'}],'networking');
    snapshot('Current IP configuration',[{InterfaceAlias:'Wi-Fi',InterfaceGuid:'sample-adapter',IPv4Addresses:['192.0.2.10'],IPv4Gateway:['192.0.2.1'],DnsServers:previous?['192.0.2.53']:['192.0.2.1']}],'networking');
    snapshot('Current network profiles',[{Name:'Sample office network',InterfaceAlias:'Wi-Fi',NetworkCategory:'Private'}],'networking');
  }
  Object.assign(session,{mode:'demo',status:'completed',device:{name:'SAMPLE-DEVICE',os:'Windows 11 · sample device'},collectedAt:end,events,snapshots,collectionCoverage:[...session.diagnosticCategories.map(moduleId=>({moduleId,name:`Sample ${moduleId} events`,status:'read',count:events.filter(e=>e.moduleId===moduleId).length,limit:200,capped:false})),...snapshots.map(s=>({moduleId:s.moduleId,name:s.name,kind:'snapshot',status:'read',count:s.details.length,capped:false}))],moduleProgress:session.moduleProgress.map(m=>({...m,status:'completed'}))});
  const readings=session.profileId==='general' && session.diagnosticCategories.includes('system') ? profileById('slow').readings : selectedReadings(session);
  if (readings.length) {
    const raw=performanceFixture({followUp:Boolean(previous)});
    const time=seconds=>new Date(now-seconds*1000).toISOString();
    raw.startedAt=time(4);
    raw.collectedAt=end;
    raw.uptime={available:true,seconds:48*60,lastBootTime:time(48*60)};
    raw.storage.totalBytes=512*1073741824;
    raw.storage.freeBytes=(previous?38:22)*1073741824;
    raw.cpu.samples.forEach((sample,index)=>{sample.at=time(3-index);});
    raw.storage.activitySamples.forEach((sample,index)=>{sample.at=time(3-index);});
    const coverage=attachObservation(session,raw,readings);
    session.moduleProgress.push({moduleId:'performance',status:'completed',sourceCount:coverage.length});
  }
  session.history.push({time:end,kind:'finished',detail:'Illustrative sample investigation loaded; no device data was read.'});
  return analyzeInvestigation(session);
}
