<<<<<<< HEAD
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdir, writeFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
export const collectorDirectory=fileURLToPath(new URL('../collector/',import.meta.url));
export async function buildCollector({tests=false}={}) {
  if(process.platform!=='win32') throw new Error('Building the native collector requires Windows and .NET Framework 4.8.');
  const output=path.join(collectorDirectory,'bin',tests?'EventTrail.Collector.Tests.exe':'EventTrail.Collector.exe');
  await mkdir(path.dirname(output),{recursive:true});
  const compiler=path.join(process.env.SystemRoot || 'C:\\Windows','Microsoft.NET','Framework64','v4.0.30319','csc.exe');
  const sources=['Program.cs','PerformanceCollector.cs','NativeFiles.cs','SafeTemp.cs'].map(name=>path.join(collectorDirectory,name));
  const inputs=[...sources,path.join(collectorDirectory,'app.manifest'),fileURLToPath(import.meta.url),...(tests?[path.join(collectorDirectory,'tests','NativeTests.cs')]:[])];
  const outputStat=await stat(output).catch(()=>null),configStat=await stat(`${output}.config`).catch(()=>null);
  if(outputStat && configStat && (await Promise.all(inputs.map(file=>stat(file)))).every(item=>item.mtimeMs<=outputStat.mtimeMs)) return output;
  const args=['/nologo','/optimize+','/platform:x64','/target:exe','/reference:System.Management.dll','/reference:System.Web.Extensions.dll',`/out:${output}`,`/win32manifest:${path.join(collectorDirectory,'app.manifest')}`,...sources];
  if(tests) args.push('/main:EventTrail.Native.NativeTests',path.join(collectorDirectory,'tests','NativeTests.cs'));
  try { await promisify(execFile)(compiler,args,{windowsHide:true,timeout:30000}); }
  catch(error) { throw new Error(`Native collector compilation failed: ${error.stdout || error.message}`); }
  await writeFile(`${output}.config`,'<?xml version="1.0"?><configuration><startup><supportedRuntime version="v4.0" sku=".NETFramework,Version=v4.8"/></startup></configuration>');
  return output;
}
if(process.argv[1] && path.resolve(process.argv[1])===fileURLToPath(import.meta.url)) console.log(await buildCollector());
=======
import { spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
export const collectorOutput = path.join(root, 'artifacts', 'collector', 'win-x64');

export async function buildCollector() {
  const privateSdk = path.join(root, '.tools', 'dotnet', process.platform === 'win32' ? 'dotnet.exe' : 'dotnet');
  const dotnet = process.env.EVENTTRAIL_DOTNET || (existsSync(privateSdk) ? privateSdk : 'dotnet');
  const version = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8')).version;
  const args = ['publish', path.join(root, 'collector', 'EventTrail.Collector.csproj'), '--configuration', 'Release', '--runtime', 'win-x64', '--self-contained', 'true', '--output', collectorOutput, '--nologo', `-p:Version=${version}`];
  await new Promise((resolve, reject) => {
    const child = spawn(dotnet, args, {cwd:root, stdio:'inherit', windowsHide:true, env:{...process.env, DOTNET_CLI_TELEMETRY_OPTOUT:'1', DOTNET_NOLOGO:'1', DOTNET_CLI_HOME:path.join(root,'.tools','dotnet-home')}});
    child.once('error', error => reject(new Error(`The .NET 10 SDK is needed to build the Windows collector. Install the SDK or set EVENTTRAIL_DOTNET to its executable. ${error.message}`)));
    child.once('exit', code => code === 0 ? resolve() : reject(new Error(`Windows collector build failed (exit ${code}). Install a .NET 10 SDK and check the build output.`)));
  });
  if (!existsSync(path.join(collectorOutput, 'EventTrail.Collector.exe'))) throw new Error('The Windows collector build did not produce its executable.');
  return collectorOutput;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  buildCollector().catch(error => { console.error(error.message); process.exitCode = 1; });
}
>>>>>>> daa68f8c5c39f94a6385a364cd8b40dc24841fee
