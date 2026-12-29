import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));

export function validateJson(text) {
  // JSON.parse accepts repeated object members and silently discards earlier scripts.
  JSON.parse(text);
  const objects = [];
  const tokens = text.match(/"(?:[^"\\]|\\.)*"|[{}:]/g) ?? [];
  for (const [i, token] of tokens.entries()) {
    if (token === '{') objects.push(new Set());
    else if (token === '}') objects.pop();
    else if (tokens[i + 1] === ':') {
      const key = JSON.parse(token);
      if (objects.at(-1).has(key)) throw new Error('Duplicate JSON key ' + token);
      objects.at(-1).add(key);
    }
  }
}

export function markerLine(text) {
  return text.split(/\r?\n/).findIndex(line => /^\s*(?:<{7,}|={7,}|>{7,}|\|{7,})/.test(line)) + 1;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const files = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', '-z'],
    {cwd:root, encoding:'utf8'}).split('\0').filter(Boolean);
  let checked = 0, js = 0, json = 0;
  for (const file of files) {
    const full = path.join(root, file);
    if (!existsSync(full)) continue; // locally deleted, still in the index
    const data = readFileSync(full);
    const javascript = /\.(?:[cm]?js)$/i.test(file);
    const isJson = /\.json$/i.test(file);
    if (data.includes(0) && !javascript && !isJson) continue;
    checked++;
    try {
      const text = data.toString('utf8');
      const line = markerLine(text);
      if (line) throw new Error('Conflict marker on line ' + line);
      if (isJson) {
        validateJson(text);
        json++;
      }
      if (javascript) {
        const result = spawnSync(process.execPath, ['--check', full], {encoding:'utf8', windowsHide:true});
        if (result.status !== 0) throw result.error || new Error(result.stderr);
        js++;
      }
    } catch (error) {
      console.error(file + ' — ' + error.message);
      process.exitCode = 1;
    }
  }
  console.log('Checked %d text files including %d JavaScript and %d JSON files.', checked, js, json);
}
