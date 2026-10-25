import test from 'node:test';
import assert from 'node:assert/strict';
import { demo } from '../lib/demo.mjs';
import { buildReport, buildShareReport, redactShareText } from '../public/report.js';

const noRedaction={redactUsernames:false,redactPaths:false,redactIPs:false,redactNetworks:false};

function investigation() {
  const session=demo();
  session.mode='live';
  session.device.name='DESKTOP-ALICE';
  session.problemDescription='Outlook fails for Alice on DESKTOP-ALICE near OfficeHub and Private (Home).\nFile: "C:\\Users\\Alice Smith\\Documents\\fault report.txt"\nShare: "\\\\FILESERVER-7\\private share\\report.txt"\nDNS: 192.168.20.5; IPv6: [fe80::2d4a:abcd%12]; backup: 2001:db8:85a3:0:0:8a2e:370:7334.';
  session.events[0].message='RAW-MESSAGE-PRIVATE';
  session.events[0].xml='<RAW-XML-PRIVATE/>';
  session.events[0].data.UserName='Alice';
  session.events[0].data.AccountName='Alice Smith';
  session.events[0].data.HostName='FILESERVER-7';
  session.snapshots=[
    {name:'Current network profiles',details:[{Name:'OfficeHub',InterfaceAlias:'Wi-Fi',NetworkCategory:'Private'}]},
    {name:'Current IP configuration',details:[{IPv4Addresses:['192.168.20.5'],DnsServers:['2001:db8:85a3:0:0:8a2e:370:7334']}]},
    {name:'DO-NOT-SHARE-SNAPSHOT',details:[{private:'SNAPSHOT-PRIVATE'}]}
  ];
  const base=session.findings[0];
  session.findings=[
    {...base,id:'finding-private-1',title:'Wi-Fi connection failure: Private (Home)',category:'networking',failureType:'network-connection',component:'Private (Home)',structured:{network:'Private (Home)'},relevance:{rank:0},steps:['Compare the connection time.','Check the approved driver version.']},
    {...base,id:'finding-private-2',title:'Outlook crashed',relevance:{rank:1},steps:['Match the application and time.']},
    {...base,id:'finding-private-3',title:'Update attempt recorded',relevance:{rank:1},steps:['Check Update history.']},
    {...base,id:'finding-private-4',title:'FOURTH-FINDING-PRIVATE',relevance:{rank:2},steps:[]}
  ];
  session.summary.nextSteps=[{text:'Confirm whether Alice still sees the problem on DESKTOP-ALICE.'},{text:'SECOND-NEXT-CHECK-OMITTED'}];
  session.summary.unknowns=['DESKTOP-ALICE could not reach 192.168.20.5. OfficeHub was unavailable for Alice.','Past failures do not establish current device health.'];
  session.notes={reviewed:['finding-private-1'],tried:{'finding-private-1':[0]}};
  session.history=[{time:session.collectedAt,detail:'HISTORY-PRIVATE'}];
  session.runs=[{detailAvailable:true,status:'completed',timeWindow:session.timeWindow,events:[{message:'PRIOR-MESSAGE-PRIVATE',xml:'<PRIOR-XML-PRIVATE/>'}],findings:[],collectionCoverage:[{name:'PRIOR-COVERAGE-PRIVATE'}]}];
  return session;
}

test('sharing summary redacts known identities, SSIDs, snapshots, paths, and IPs throughout the output',()=>{
  const session=investigation();
  const text=buildShareReport(session);
  for (const value of ['Alice','DESKTOP-ALICE','OfficeHub','Private (Home)','FILESERVER-7','C:\\Users','fault report.txt','private share','192.168.20.5','fe80::2d4a:abcd%12','2001:db8:85a3:0:0:8a2e:370:7334']) assert.ok(!text.includes(value),value);
  for (const label of ['[path]','[IP]','[network]','[user/device]']) assert.ok(text.includes(label),label);
  assert.match(text,/Outlook fails/);
  assert.doesNotMatch(text,/192\.168/);
});

test('summary contains three findings, a single next check, local dates, checklist status, and explicit omissions',()=>{
  const session=investigation();
  const text=buildShareReport(session);
  for (const value of ['Sharing summary','Window (local):','Collected (local):','Wi-Fi connection failure','Outlook crashed','Update attempt recorded','1 of 4 manual steps marked tried; 1 finding(s) marked reviewed.','Unknowns and limitations','Raw event messages/XML','Redaction is best effort']) assert.ok(text.includes(value),value);
  for (const value of [session.id,...session.events.map(event=>event.eventKey),'RAW-MESSAGE-PRIVATE','RAW-XML-PRIVATE','DO-NOT-SHARE-SNAPSHOT','SNAPSHOT-PRIVATE','HISTORY-PRIVATE','PRIOR-MESSAGE-PRIVATE','PRIOR-XML-PRIVATE','PRIOR-COVERAGE-PRIVATE','FOURTH-FINDING-PRIVATE','SECOND-NEXT-CHECK-OMITTED']) assert.ok(!text.includes(value),value);
  const date=new Date(session.timeWindow.start).toLocaleString(undefined,{dateStyle:'medium',timeStyle:'long'});
  assert.ok(text.includes(date));
});

test('all redaction toggles can be disabled for a reviewable unredacted summary',()=>{
  const session=investigation();
  const text=buildShareReport(session,noRedaction);
  assert.ok(text.includes(session.problemDescription));
  for (const value of ['Alice','DESKTOP-ALICE','OfficeHub','Private (Home)','192.168.20.5','fe80::2d4a:abcd%12','C:\\Users\\Alice Smith']) assert.ok(text.includes(value),value);
  assert.ok(!text.includes('RAW-MESSAGE-PRIVATE'));
});

test('redaction toggles operate independently with known session values',()=>{
  const session=investigation();
  const original='Alice uses Private (Home) from DESKTOP-ALICE at 192.168.20.5.\n"C:\\Temp\\private.txt"';
  const onlyNetworks=redactShareText(original,{...noRedaction,redactNetworks:true,session});
  assert.ok(onlyNetworks.includes('Alice uses [network] from DESKTOP-ALICE at 192.168.20.5.'));
  assert.ok(onlyNetworks.includes('C:\\Temp\\private.txt'));
  const onlyIdentities=redactShareText(original,{...noRedaction,redactUsernames:true,session});
  assert.ok(!onlyIdentities.includes('Alice'));
  assert.ok(!onlyIdentities.includes('DESKTOP-ALICE'));
  assert.ok(onlyIdentities.includes('Private (Home)'));
  assert.ok(onlyIdentities.includes('192.168.20.5'));
});

test('standalone text redaction recognizes Windows and UNC paths, account labels, email, SSID, IPv4 and IPv6',()=>{
  const paths=['C:\\Users\\Jane Doe\\AppData\\Local\\app.exe','D:/Private Folder/report.txt','\\\\SERVER-22\\Private Share\\folder\\log.evtx','\\\\?\\C:\\Users\\Jane\\Desktop\\report.txt','file:///C:/Users/Jane/report.txt','/Users/jane/Documents/report.txt'];
  for (const path of paths) assert.ok(!redactShareText(`Path: "${path}"`).includes(path),path);
  const addresses=['192.0.2.1','10.0.0.5:443','2001:db8::1','fe80::af1%Wi-Fi','fe80::1%Ethernet_2','::1','::','2001:db8::','::ffff:192.0.2.1','0:0:0:0:0:ffff:192.0.2.128','2001:db8:0:0:0:0:0:1'];
  for (const address of addresses) assert.ok(!redactShareText(`Endpoint [${address}].`).includes(address),address);
  const labels='username: Jane\ncomputer name=PC-JANE\nDOMAIN\\Jane\njane@example.test\nSSID: "My Secret Wi-Fi"';
  const text=redactShareText(labels);
  for (const value of ['Jane','PC-JANE','DOMAIN','jane@example.test','My Secret Wi-Fi']) assert.ok(!text.includes(value),value);
  assert.equal(redactShareText('Version 999.999.999.999 at 12:34:56'),'Version 999.999.999.999 at 12:34:56');
  assert.equal(redactShareText('Contact 192.0.2.1.'),'Contact [IP].');
  assert.equal(redactShareText(labels,noRedaction),labels);
});

test('full export preserves raw evidence, prior-run details, identities, and manual checklists',()=>{
  const session=investigation();
  const text=buildReport(session);
  for (const value of ['# EventTrail investigation',session.id,'Alice','DESKTOP-ALICE','OfficeHub','RAW-MESSAGE-PRIVATE','RAW-XML-PRIVATE','SNAPSHOT-PRIVATE','HISTORY-PRIVATE','PRIOR-MESSAGE-PRIVATE','PRIOR-XML-PRIVATE','PRIOR-COVERAGE-PRIVATE','[x] Compare the connection time.']) assert.ok(text.includes(value),value);
});

test('sample summaries are explicitly labeled and missing evidence gets a useful next check',()=>{
  const session=demo();
  session.findings=[];
  session.summary={};
  session.notes={reviewed:[],tried:{}};
  const text=buildShareReport(session);
  assert.ok(text.includes('SAMPLE DATA'));
  assert.ok(text.includes('not collected from this device'));
  assert.ok(text.includes('No matching relevant failures were identified'));
  assert.ok(text.includes('Confirm the time and affected app or feature'));
});

test('incident reports show the actual collection duration and radius without the stale lookback preset',()=>{
  const session=investigation();
  session.incidentTime='2026-10-20T21:30:00.000Z';
  session.timeWindow={start:'2026-10-20T21:00:00.000Z',end:'2026-10-20T22:00:00.000Z',hours:24,mode:'incident',incidentWindowMinutes:30};
  const fullWindow=buildReport(session).split('\n').find(line=>line.startsWith('Window:'));
  assert.ok(fullWindow.includes('1 hour; incident ±30 minutes'));
  assert.ok(fullWindow.includes(session.incidentTime));
  assert.ok(!fullWindow.includes('24 hours'));
  assert.ok(!fullWindow.includes('selected lookback'));
  const shareWindow=buildShareReport(session).split('\n').find(line=>line.startsWith('Window (local):'));
  assert.ok(shareWindow.includes('1 hour; incident ±30 minutes'));
  session.timeWindow.end=session.incidentTime;
  assert.ok(buildReport(session).includes('(30 minutes; incident ±30 minutes'));
  delete session.incidentTime;
  session.timeWindow={start:'2026-10-20T21:00:00.000Z',end:'2026-10-20T22:00:00.000Z',hours:1,mode:'lookback'};
  assert.ok(buildReport(session).includes('(1 hour; selected lookback: 1 hour)'));
});

test('sharing prioritizes unresolved relevant failures and uses the same active finding for the next check',()=>{
  const session=investigation();
  const base=session.findings[0];
  session.findings=[
    {...base,title:'RECOVERED-FINDING',status:'recovery-observed',relevance:{rank:0},steps:['RECOVERED-STEP-OMITTED']},
    {...base,title:'CONTEXT-ONLY-FINDING',status:'context',relevance:{rank:0},steps:['CONTEXT-STEP-OMITTED']},
    {...base,title:'UNKNOWN-FINDING',status:'unknown',relevance:{rank:0}},
    {...base,title:'NOISY-FINDING',noise:true,status:'no-recovery-observed',relevance:{rank:0}},
    {...base,title:'ACTIVE-FINDING',status:'no-recovery-observed',relevance:{rank:1},steps:['Confirm the current symptom against the active finding.']}
  ];
  session.summary.nextSteps=[{text:'STALE-SUMMARY-STEP-OMITTED'}];
  const text=buildShareReport(session);
  assert.ok(text.indexOf('ACTIVE-FINDING')<text.indexOf('RECOVERED-FINDING'));
  assert.ok(text.includes('## Recommended next check\n\nConfirm the current symptom against the active finding.'));
  for (const value of ['CONTEXT-ONLY-FINDING','UNKNOWN-FINDING','NOISY-FINDING','RECOVERED-STEP-OMITTED','CONTEXT-STEP-OMITTED','STALE-SUMMARY-STEP-OMITTED']) assert.ok(!text.includes(value),value);
  session.findings=session.findings.filter(finding=>['context','unknown'].includes(finding.status));
  session.summary.nextSteps=[];
  const noFocus=buildShareReport(session);
  assert.ok(noFocus.includes('No matching relevant failures were identified'));
  assert.ok(noFocus.includes('Other evidence may remain available'));
  assert.ok(noFocus.includes('Confirm the time and affected app or feature'));
  assert.ok(!noFocus.includes('CONTEXT-ONLY-FINDING'));
});
