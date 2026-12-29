import { spawn } from 'node:child_process';
import path from 'node:path';
import { PROTOCOL_VERSION } from './collector-contract.mjs';
import { collectionError } from './collector-runner.mjs';

export function runNative(executable, request, {signal, onProgress = () => {}, timeout = 60000} = {}) {
  if (process.platform !== 'win32') return Promise.reject(new Error('Native performance collection requires Windows.'));
  if (!path.isAbsolute(executable)) return Promise.reject(new Error('The performance helper requires an absolute application path.'));
  if (signal?.aborted) return Promise.reject(new DOMException('Collection cancelled.', 'AbortError'));
  return new Promise((resolve, reject) => {
    function launchFailure(error) {
      const info = collectionError(error);
      const detail = info.code === 'collector-failed' ? 'Windows did not report a specific cause.' : info.message;
      return Object.assign(new Error('Performance helper could not start. ' + detail + ' (' + error.code + ')'), {code:info.code});
    }
    let child;
    try { child = spawn(executable, [], {windowsHide:true, stdio:['pipe','pipe','pipe'], shell:false}); }
    catch (error) { reject(launchFailure(error)); return; }
    let buffer = '', size = 0, result, problem, finished = false, killTimer;
    const abort = () => {
      if (child.stdin.writable) child.stdin.write('cancel\n');
      killTimer ??= setTimeout(() => child.kill(), 2500);
    };
    const timer = setTimeout(() => {
      problem = new Error(request.operation === 'temp.clean'
        ? 'Cleanup timed out. Some deletions may have completed. Review the outcome before retrying.'
        : 'The performance helper timed out.');
      abort();
    }, timeout);
    signal?.addEventListener('abort', abort, {once:true});
    function finish(error) {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      clearTimeout(killTimer);
      signal?.removeEventListener('abort', abort);
      child.stdin.end();
      if (error) reject(error);
      else resolve(result);
    }
    child.stdout.setEncoding('utf8');
    child.stderr.resume();
    child.stdin.on('error', () => {});
    child.once('spawn', () => child.stdin.write(JSON.stringify({...request, protocolVersion:PROTOCOL_VERSION}) + '\n'));
    child.stdout.on('data', chunk => {
      if (problem) return;
      size += Buffer.byteLength(chunk);
      if (size > 8 * 1024 * 1024) {
        problem = new Error('Performance output exceeded its 8 MB limit.');
        abort();
        return;
      }
      buffer += chunk;
      let end;
      while ((end = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, end).replace(/^\uFEFF/, '').trim();
        buffer = buffer.slice(end + 1);
        if (!line) continue;
        try {
          const message = JSON.parse(line);
          if (message?.protocolVersion !== PROTOCOL_VERSION) throw new Error('Unsupported performance protocol version.');
          if (result !== undefined) throw new Error('Unexpected additional performance output.');
          if (message.type === 'progress' && typeof message.stage === 'string') onProgress(message.stage.slice(0, 300));
          else if (message.type === 'result' && message.data && typeof message.data === 'object' && !Array.isArray(message.data)) result = message.data;
          else if (message.type === 'error') throw new Error(String(message.message).slice(0, 500));
          else throw new Error('Invalid performance message.');
        } catch (error) {
          problem = error instanceof SyntaxError ? new Error('Invalid performance JSON.') : error;
          abort();
          return;
        }
      }
    });
    child.once('error', error => finish(launchFailure(error)));
    child.once('close', code => {
      if (!problem && (code !== 0 || buffer.trim() || result === undefined)) {
        problem = new Error(signal?.aborted ? 'Operation interrupted. Any completed action cannot be undone.'
          : 'Performance helper exited without a valid result (exit ' + code + ').');
      }
      finish(problem);
    });
  });
}
