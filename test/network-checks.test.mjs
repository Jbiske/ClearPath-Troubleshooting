import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import {NETWORK_CHECKS,validateAppName,validateNetworkInput} from '../lib/network-checks.mjs';
import {parseNetworkResult,runNetwork} from '../lib/network-runner.mjs';
import {runRegistration} from '../lib/registration-runner.mjs';
import {COLLECTOR_FILENAME} from '../lib/collector-contract.mjs';

const directory=path.resolve('fixture');
const dns={host:'fixture.example'}, tcp={...dns,port:443}, gateway={host:'192.0.2.1'};
const header={protocolVersion:1,elapsedMs:34};
const answer={...header,...dns,checkId:'network.dns',stage:'dns',outcome:'resolved',capped:false,addresses:['192.0.2.3']};
const connected={...answer,...tcp,checkId:'network.tcp',stage:'tcp',outcome:'tcp-connected',address:answer.addresses[0]};
const echo={...header,...gateway,checkId:'network.ping',stage:'icmp',outcome:'echo-reply',capped:false,
  address:gateway.host,addresses:[],roundTripMs:0};
const invalid={code:'invalid-output'};

test('catalogue has no implicit destination or wildcard command',()=>{
  assert.deepEqual(NETWORK_CHECKS.map(item=>item.id),['network.dns','network.tcp','network.ping']);
  for (const item of NETWORK_CHECKS) {
    assert.equal(item.host,undefined);
    assert.equal(item.port,undefined);
    for (const field of ['limits','permissions','duration','description','sources','limitations']) assert.ok(item[field].length);
    for (const input of [undefined,null,[],{}, {host:''}]) assert.throws(()=>validateNetworkInput(item.id,input));
  }
  assert.throws(()=>validateNetworkInput('network.http',dns));
  assert.deepEqual(validateNetworkInput('network.dns',{host:'FIxTURE.Example'}),dns);
  assert.deepEqual(validateNetworkInput('network.ping',gateway),gateway);
  for (const port of [1,65535]) assert.deepEqual(validateNetworkInput('network.tcp',{...dns,port}),{...dns,port});
});

test('hosts, ports, filenames and exact request shapes reject ambiguous or additional targets',()=>{
  for (const host of ['https://test.example','a.example/path','a.example:80','a.example.','a.example\n','a.example x.example',
    'me@a.example','b.example,c.example','*.example','a..example','localhost','a.local','a.localhost','é.example',
    'a'.repeat(64)+'.example','a.b-','-a.b','.a.b','a_b.example','-option','127.1','127.0.0.01','0x7f000001',
    '0.0.0.0','255.255.255.255','10.0.0.255','224.0.0.1','::1','[::1]','10.0.0.1/24','10.0.0.0-10.0.1.1',
    '999.0.0.1',null,[],42]) assert.throws(()=>validateNetworkInput('network.tcp',{host,port:80}));
  for (const port of [0,-1,65536,1.1,NaN,Infinity,undefined,'443','1-10',[1,2],true])
    assert.throws(()=>validateNetworkInput('network.tcp',{...dns,port}));
  assert.throws(()=>validateNetworkInput('network.dns',gateway));
  assert.throws(()=>validateNetworkInput('network.ping',dns));
  assert.throws(()=>validateNetworkInput('network.tcp',{...tcp,url:'fixture.example'}));
  assert.throws(()=>validateNetworkInput('network.dns',tcp));
  assert.throws(()=>validateNetworkInput('network.tcp',Object.create(tcp)));
  assert.equal(validateAppName('Sample App (x64).EXE'),'Sample App (x64).EXE');
  for (const name of ['fixture.exe /run','fixture.exe\n','C:\\fixture.exe','../fixture.exe','a..exe',
    'fixture.dll','.exe','file:payload.exe','f'.repeat(117)+'.exe',undefined]) assert.throws(()=>validateAppName(name));
});

test('DNS and TCP observations distinguish resolver, connection, refusal and incomplete coverage',()=>{
  assert.equal(parseNetworkResult(answer,dns).status,'read');
  const addresses=Array.from({length:8},(_,i)=>'192.0.2.'+(i+1));
  assert.equal(parseNetworkResult({...answer,addresses,capped:true},dns).status,'partial');
  for (const outcome of ['no-address','dns-failed']) {
    const result=parseNetworkResult({...answer,...tcp,checkId:connected.checkId,addresses:[],outcome},tcp);
    assert.equal(result.evidence.stage,'dns');
    assert.equal(result.evidence.address,undefined);
    assert.equal(result.status,'read');
  }
  for (const outcome of ['tcp-connected','tcp-refused','tcp-failed'])
    assert.equal(parseNetworkResult({...connected,outcome},tcp).evidence.outcome,outcome);
  const partial=parseNetworkResult({...connected,outcome:'timed-out'},tcp);
  assert.equal(partial.status,'partial');
  assert.deepEqual(partial.evidence.addresses,answer.addresses);
  assert.equal(partial.error.code,'source-timeout');
  const denied=parseNetworkResult({...answer,addresses:[],outcome:'access-denied',nativeCode:10013},dns);
  assert.equal(denied.status,'unavailable');
  assert.equal(denied.error.code,'permission-denied');
  assert.equal(denied.evidence.nativeCode,10013);
});

test('ICMP replies are tied to the selected gateway. Missing reply or stale configuration is inconclusive',()=>{
  assert.equal(parseNetworkResult(echo,gateway).evidence.roundTripMs,0);
  const absent={...echo,roundTripMs:undefined,outcome:'no-echo'};
  assert.match(parseNetworkResult(absent,gateway).interpretation,/filtering/);
  const stale=parseNetworkResult({...absent,stage:'gateway',outcome:'not-gateway'},gateway);
  assert.equal(stale.status,'unavailable');
  assert.match(stale.error.message,/No echo was sent/);
  assert.equal(parseNetworkResult({...absent,outcome:'timed-out'},gateway).status,'unavailable');
});

test('collector cannot change endpoints, swap protocol stages or return arbitrary text',()=>{
  for (const change of [{host:'other.example'},{port:444},{address:'192.0.2.2'},{addresses:['::1']},
    {addresses:['192.0.2.1',...answer.addresses]},{stage:'icmp'},{outcome:'echo-reply'},{outcome:'toString'},
    {outcome:'__proto__'},{extra:'unsafe'},{roundTripMs:1},{capped:true},{nativeCode:'123'},{addresses:null},
    {addresses:Array.from({length:9},(_,i)=>'192.0.2.'+(i+1))}])
    assert.throws(()=>parseNetworkResult({...connected,...change},tcp),invalid);
  assert.throws(()=>parseNetworkResult({...echo,address:'192.0.2.2'},gateway),invalid);
  assert.throws(()=>parseNetworkResult({...answer,addresses:[]},dns),invalid);
});

test('network runner enforces cancellation and a shared start limit, keeping destinations out of arguments',async()=>{
  let started=0;
  const logs=[];
  const options={platform:'win32',onLog:entry=>logs.push(entry),exec:async(file,args,opts,request)=>{
    started++;
    assert.equal(file,path.join(directory,COLLECTOR_FILENAME));
    assert.deepEqual(args,['--network-check']);
    assert.equal(opts.shell,false);
    assert.equal(opts.windowsHide,true);
    assert.equal(opts.timeout,10000);
    assert.equal(opts.maxBuffer,32768);
    assert.deepEqual(JSON.parse(request),{checkId:'network.dns',protocolVersion:1,...dns});
    return {stdout:JSON.stringify(answer)};
  }};
  await assert.rejects(runNetwork(directory,'network.dns',dns,AbortSignal.abort(),options),{name:'AbortError'});
  await assert.rejects(runNetwork(directory,'network.dns',{},undefined,options));
  assert.equal(started,0);
  const active=runNetwork(directory,'network.dns',dns,undefined,options);
  await assert.rejects(runNetwork(directory,'network.tcp',tcp,undefined,options),{code:'rate-limited'});
  assert.equal((await active).evidence.outcome,'resolved');
  await assert.rejects(runNetwork(directory,'network.ping',gateway,undefined,options),{code:'rate-limited'});
  assert.equal(started,1);
  assert.equal(logs[0].outcome,'completed');
  assert.doesNotMatch(JSON.stringify(logs),/fixture|192\.0\.2/);
});

const registration={...header,checkId:'app.registration',appName:'fixture.exe',entries:[],
  views:['Registry64','Registry32'].map(view=>({view,scanned:15,count:0,status:'read',capped:false}))};
const request=(result,options={})=>runRegistration(directory,registration.appName,undefined,{
  platform:'win32',exec:async()=>({stdout:JSON.stringify(result)}),...options});
const product={displayName:'Fixture',publisher:'Example',displayVersion:'1.0'};

test('registration is local and distinguishes no match, denied reads, caps and successful comparisons',async()=>{
  assert.equal((await request(registration)).evidence.outcome,'no-match');
  const [first,second]=registration.views;
  const found=await request({...registration,entries:[product],views:[{...first,count:1},second]});
  assert.equal(found.evidence.outcome,'matched');
  assert.deepEqual(found.evidence.entries[0],product);
  assert.equal(found.status,'read');
  const logs=[];
  const views=registration.views.map(v=>({...v,status:'unavailable',scanned:0,issue:'access-denied',nativeCode:5}));
  const denied=await request({...registration,views},{onLog:entry=>logs.push(entry)});
  assert.equal(denied.status,'unavailable');
  assert.equal(denied.error.code,'permission-denied');
  assert.equal(logs[0].nativeCode,5);
  assert.equal(logs[0].errorCode,'permission-denied');
  assert.doesNotMatch(JSON.stringify(logs),/fixture|Registry|publisher/);
  assert.equal((await request({...registration,views:[first,views[1]]})).status,'partial');
  const cap=await request({...registration,views:[{...first,capped:true,scanned:512,status:'partial'},second]});
  assert.equal(cap.evidence.outcome,'incomplete');
  assert.equal(cap.capped,true);
  const long='漢'.repeat(160);
  const large=await request({...registration,entries:Array(8).fill({displayName:long,publisher:long,displayVersion:long}),
    views:[{...first,count:8},second]});
  assert.ok(Buffer.byteLength(JSON.stringify(large))<16384);
});

test('registry results reject unexpected values, exposed paths, impossible counts and stale protocol',async()=>{
  const [first,second]=registration.views;
  for (const change of [{views:[]},{views:[first,first]},{views:[{...first,count:1},second]},
    {views:[{...first,scanned:513},second]},{entries:[product]},{entries:[{...product,publisher:'C:\\Fixture'}],views:[{...first,count:1},second]},
    {appName:'other.exe'},{checkId:'network.tcp'},{elapsedMs:10001},{path:'C:\\Fixture'}])
    await assert.rejects(request({...registration,...change}),invalid);
  await assert.rejects(request({...registration,protocolVersion:2}),{code:'protocol-mismatch'});
  await assert.rejects(request(null),invalid);
  await assert.rejects(request(registration,{platform:'linux'}),{code:'windows-required'});
});

test('transport classifies launch failures and cancellation without retaining raw diagnostics',async()=>{
  const logs=[];
  for (const [native,code] of [['ENOENT','collector-missing'],['EACCES','collector-access-denied'],
    ['ETIMEDOUT','module-timeout'],['ERR_CHILD_PROCESS_STDIO_MAXBUFFER','output-limit'],['UNKNOWN','collector-failed']]) {
    await assert.rejects(request(null,{onLog:entry=>logs.push(entry),exec:async()=>{
      throw Object.assign(new Error('secret'),{code:native,stderr:'secret'});
    }}),err=>err.code===code && !err.message.includes('secret'));
  }
  const controller=new AbortController();
  await assert.rejects(runRegistration(directory,registration.appName,controller.signal,{platform:'win32',
    onLog:entry=>logs.push(entry),exec:async(file,args,options,input)=>{
      assert.deepEqual(args,['--app-registration']);
      assert.equal(JSON.parse(input).appName,registration.appName);
      assert.equal(options.signal,controller.signal);
      controller.abort();
      return {stdout:JSON.stringify(registration)};
    }}),{name:'AbortError'});
  assert.equal(logs.at(-1).outcome,'cancelled');
  assert.doesNotMatch(JSON.stringify(logs),/secret|fixture/);
});
