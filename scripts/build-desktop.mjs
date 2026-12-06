import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { buildCollector } from './build-collector.mjs';
const root = fileURLToPath(new URL('../',import.meta.url));
try { await buildCollector(); }
catch (error) { console.error(error.message); process.exit(1); }
// Fast compression keeps a prototype build practical; callers may override it.
const child = spawn(process.execPath,[fileURLToPath(new URL('../node_modules/electron-builder/cli.js',import.meta.url)),'--win','portable','nsis','--x64','--publish','never'],{
  cwd:root,stdio:'inherit',windowsHide:true,
  env:{...process.env,ELECTRON_BUILDER_COMPRESSION_LEVEL:process.env.ELECTRON_BUILDER_COMPRESSION_LEVEL || '1'}
});
child.on('error',error => { console.error(error.message); process.exitCode=1; });
child.on('exit',code => { process.exitCode=code ?? 1; });
