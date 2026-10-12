import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { analyze } from './analyze.mjs';
const run = promisify(execFile);
export function validateHours(hours) {
  if (typeof hours !== 'number' || ![1,24,72,168].includes(hours)) throw new Error('Choose a supported scan time window.');
  return hours;
}
export async function collect(scriptPath, hours, signal) {
  validateHours(hours);
  if (process.platform !== 'win32') throw new Error('Live collection requires Windows. Sample scans are still available.');
  try {
    const { stdout } = await run('powershell.exe', ['-NoProfile','-NonInteractive','-File',scriptPath,'-Hours',String(hours)], { timeout:90000, maxBuffer:24 * 1024 * 1024, windowsHide:true, encoding:'utf8', signal });
    return analyze(JSON.parse(stdout.replace(/^\uFEFF/, '').trim()));
  } catch {
    throw new Error('The Windows log collector could not finish. Check whether your organization allows PowerShell scripts. Some logs may require additional permissions.');
  }
}
