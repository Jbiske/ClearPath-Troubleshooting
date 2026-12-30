import {spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import electron from 'electron';

// Editor terminals can set this for their own Node helpers. Launch the desktop
// with a per-child environment, leaving the user's shell and policy untouched.
const env = {...process.env};
delete env.ELECTRON_RUN_AS_NODE;
const root = fileURLToPath(new URL('../', import.meta.url));
const child = spawn(electron, [root], {cwd:root, env, shell:false, stdio:'inherit'});
child.once('error',error=>{ console.error('EventTrail could not start.',error.message); process.exitCode=1; });
child.once('exit',code=>{ process.exitCode=code ?? 1; });
