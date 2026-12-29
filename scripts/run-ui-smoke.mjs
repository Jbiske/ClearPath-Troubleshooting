import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Optional: a regular node --test run does not launch Electron or require a desktop.
if (process.platform === 'linux' && !process.env.DISPLAY && !process.env.WAYLAND_DISPLAY) {
  console.log('UI smoke checks skipped: an interactive desktop or virtual display is required.');
} else {
  const require = createRequire(import.meta.url);
  const root = fileURLToPath(new URL('../', import.meta.url));
  const temporary = await mkdtemp(path.join(tmpdir(), 'eventtrail-ui-'));
  const environment = {...process.env};
  delete environment.ELECTRON_RUN_AS_NODE;
  let exitCode = 1;
  try {
    exitCode = await new Promise((resolve, reject) => {
      const child = spawn(require('electron'), [path.join(root, 'scripts', 'ui-smoke.cjs'), temporary], {
        cwd:root, env:environment, stdio:'inherit', windowsHide:true,
      });
      // The combined investigation, health and performance suites capture multiple window sizes.
      const timeout = setTimeout(() => { child.kill(); reject(new Error('UI smoke checks timed out after 120 seconds.')); }, 120_000);
      child.once('error', error => { clearTimeout(timeout); reject(error); });
      child.once('exit', code => { clearTimeout(timeout); resolve(code ?? 1); });
    });
  } finally {
    // Remove only the fresh directory created by this process, never the user's app data.
    const resolved = path.resolve(temporary);
    if (path.dirname(resolved) === path.resolve(tmpdir()) && path.basename(resolved).startsWith('eventtrail-ui-')) {
      await rm(resolved, {recursive:true, force:true, maxRetries:3, retryDelay:100});
    }
  }
  process.exitCode = exitCode;
}
