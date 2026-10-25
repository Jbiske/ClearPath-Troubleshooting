import { createInvestigation } from './investigation.mjs';
import { analyzeInvestigation } from './analysis.mjs';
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
    {...make(10016,'Microsoft-Windows-DistributedCOM','system',40,{},'Sample common DCOM warning.',3),log:'System'}
  ].filter(e=>session.diagnosticCategories.includes(e.moduleId) && Date.parse(e.time)>=Date.parse(session.timeWindow.start) && Date.parse(e.time)<=Date.parse(session.timeWindow.end));
  Object.assign(session,{mode:'demo',status:'completed',device:{name:'SAMPLE-DEVICE',os:'Windows 11 · sample device'},collectedAt:end,events,collectionCoverage:session.diagnosticCategories.map(moduleId=>({moduleId,name:`Sample ${moduleId} events`,status:'read',count:events.filter(e=>e.moduleId===moduleId).length,limit:200,capped:false})),moduleProgress:session.moduleProgress.map(m=>({...m,status:'completed'}))});
  session.history.push({time:end,kind:'finished',detail:'Illustrative sample investigation loaded; no device data was read.'});
  return analyzeInvestigation(session);
}
