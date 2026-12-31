// Deterministic evidence for offline tests. Production scans never call this fixture.
import { PERFORMANCE_PRESETS } from './performance-analysis.mjs';
export function performanceFixture({followUp=false,preset}={}) {
  const at=followUp?'2026-12-12T16:05:00.000Z':'2026-12-12T16:00:00.000Z';
  const fixture={schemaVersion:1,startedAt:at,collectedAt:at,cancelled:false,device:{name:'PERF-SAMPLE',os:'Windows 11 - sample',username:'sample-user',version:'10.0.26100'},conditions:['Illustrative fixture data; no PC data was collected.'],cpu:{available:true,samples:[0,1,2,3].map(i=>({at,percent:followUp?20+i:91+i})),elapsedMs:4000,logicalProcessors:8,skippedProcesses:1,topProcesses:[{name:'example-app',pid:123,percent:45}]},memory:{available:true,totalBytes:16*1073741824,availableBytes:(followUp?8:1)*1073741824,pagesPerSecond:12,topProcesses:[{name:'example-app',pid:123,workingSetBytes:2*1073741824}]},storage:{available:true,drive:'C:',totalBytes:100*1073741824,freeBytes:(followUp?20:8)*1073741824,activitySamples:[0,1,2,3].map(()=>({at,busyPercent:20,queueLength:0.2}))},uptime:{available:true,seconds:30*86400,lastBootTime:'2026-11-12T16:00:00Z'},restart:{available:true,state:'detected',indicators:['Windows Update reports a pending reboot'],errors:[]},startup:{available:true,entries:[{name:'Example app',source:'CurrentUser Run',state:'Enabled',impact:'Not exposed by this source'}],errors:[]},updates:{available:true,events:[{eventId:20,at,title:'Example update',errorCode:'0x80240001'},{eventId:19,at,title:'A different update'}]},health:{available:true,disks:[{FriendlyName:'Sample SSD',HealthStatus:0,OperationalStatus:[2]}]},temp:{root:'C:\\Users\\sample-user\\AppData\\Local\\Temp',eligibleBytes:10485760,candidateCount:1,inspected:3,skipped:{recent:1,excluded:1,locked:0,inaccessible:0,reparse:0},minimumAgeDays:7,capped:false,error:null}};
  // Retain the previous fixture for migration tests of saved four-reading cases.
  if (preset===undefined) return fixture;
  if (!Object.hasOwn(PERFORMANCE_PRESETS,preset)) throw new Error('Unknown test preset.');
  const count=PERFORMANCE_PRESETS[preset], gib=1073741824;
  const times=Array.from({length:count},(_,i)=>new Date(Date.parse(at)-(count-1-i)*1000).toISOString());
  Object.assign(fixture,{preset,requestedSamples:count,sampleIntervalMs:1000,sampledMs:count*1000,
    startedAt:new Date(Date.parse(at)-count*1000).toISOString()});
  Object.assign(fixture.cpu,{elapsedMs:fixture.sampledMs,matchedProcesses:4,
    samples:times.map((at,i)=>({at,percent:(followUp?19:89)+i%8})),
    topProcesses:[{name:'example-app',pid:123,percent:followUp?9:56}]});
  const samples=times.map((at,i)=>({at,totalBytes:16*gib,availableBytes:(followUp?8:1)*gib+i%5*16777216,
    committedBytes:(followUp?10:19)*gib+i%4*16777216,commitLimitBytes:20*gib,pagesPerSecond:followUp?0:10+i%5}));
  const last=samples.at(-1);
  Object.assign(fixture.memory,{samples,availableBytes:last.availableBytes,committedBytes:last.committedBytes,
    commitLimitBytes:last.commitLimitBytes,pagingSampleCount:count,pagesPerSecond:followUp?0:12,
    processChanges:[{...fixture.cpu.topProcesses[0],beforeBytes:gib,afterBytes:2*gib,deltaBytes:gib}]});
  fixture.storage.activitySamples=times.map((at,i)=>({at,busyPercent:18+i%5,queueLength:(i%3+1)/10}));
  return fixture;
}
