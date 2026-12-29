import { spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { access, copyFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { collectorPaths, COLLECTOR_FILES, HEALTH_FILENAME } from '../lib/collector-contract.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const version = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8')).version;
const paths = collectorPaths(root);
export const collectorOutput = paths.directory;

async function compile(command, project, output, extra = []) {
  if (process.platform !== 'win32') throw new Error('Build the collectors on Windows x64 with the SDK pinned in global.json.');
  const local = path.join(root, '.tools', 'dotnet', 'dotnet.exe');
  const dotnet = process.env.EVENTTRAIL_DOTNET || (existsSync(local) ? local : 'dotnet');
  const args = [command, path.join(root, 'collector', project), '--configuration', 'Release',
    '--output', output, '--nologo', '-p:Version=' + version, '-p:RestoreLockedMode=true',
    // Source archives and checkouts should embed the same product version.
    '-p:IncludeSourceRevisionInInformationalVersion=false', ...extra];
  await new Promise((resolve, reject) => {
    const child = spawn(dotnet, args, {
      cwd: root, stdio: 'inherit', windowsHide: true, shell: false,
      env: {...process.env, DOTNET_CLI_TELEMETRY_OPTOUT:'1', DOTNET_NOLOGO:'1'}
    });
    child.once('error', error => reject(new Error('Install the SDK pinned in global.json or set EVENTTRAIL_DOTNET. ' + error.message)));
    child.once('close', code => code === 0 ? resolve() : reject(new Error(project + ' failed (exit ' + code + '). See build output above.')));
  });
}

export async function buildPerformance({tests = false} = {}) {
  const destination = tests ? path.join(root, 'artifacts', 'collector', 'tests') : collectorOutput;
  const output = tests ? path.join(destination, 'EventTrail.Performance.Tests.exe') : paths.performance;
  await compile('build', 'performance/EventTrail.Performance.csproj', destination, tests ? ['-p:NativeTests=true'] : []);
  await access(output);
  await access(output + '.config');
  return output;
}

export async function buildCollector() {
  await mkdir(collectorOutput, {recursive:true});
  await compile('publish', 'EventTrail.Collector.csproj', collectorOutput, ['--runtime', 'win-x64', '--self-contained', 'true']);
  await buildPerformance();
  await copyFile(path.join(root, 'scripts', 'collectors', HEALTH_FILENAME), paths.health);
  for (const file of COLLECTOR_FILES) await access(path.join(collectorOutput, file));
  return collectorOutput;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  buildCollector().catch(error => { console.error(error.message); process.exitCode = 1; });
}
