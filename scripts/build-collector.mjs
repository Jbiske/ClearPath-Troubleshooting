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
