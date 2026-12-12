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
