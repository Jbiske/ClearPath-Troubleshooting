import { spawn } from 'node:child_process';
import path from 'node:path';
import { PROTOCOL_VERSION } from './collector-contract.mjs';
import { collectionError } from './collector-runner.mjs';
import { validPerformanceSample } from './performance-analysis.mjs';

function nativeDeadline(request) {
  if (request.operation!=='performance.collect') return 60000;
  return request.preset==='extended' ? 110000 : request.preset==='standard' ? 80000 : 60000;
}
export function runNative(executable, request, {signal, onProgress = () => {}, onLog, timeout = nativeDeadline(request)} = {}) {
  if (process.platform !== 'win32') return Promise.reject(new Error('Native performance collection requires Windows.'));
  if (!path.isAbsolute(executable)) return Promise.reject(new Error('The performance helper requires an absolute application path.'));
  if (signal?.aborted) return Promise.reject(new DOMException('Collection cancelled.', 'AbortError'));
  return new Promise((resolve, reject) => {
    const started = Date.now();
    let stderr = '';
    function log(error,exitCode,cancelled = false) {
      try {
        const logging = onLog?.({component:'performance',module:request.operation,level:cancelled?'info':error?'error':stderr?'warn':'info',
          durationMs:Date.now()-started,errorCode:cancelled?undefined:error?.code,nativeCode:error?.nativeCode,
          exitCode,stderr,outcome:cancelled?'cancelled':error?'failed':'completed'});
        logging?.catch?.(()=>{});
      } catch {} // An unavailable log must not change the collection result.
    }
    function launchFailure(error) {
      const info = collectionError(error);
      const detail = info.code === 'collector-failed' ? 'Windows did not report a specific cause.' : info.message;
      return Object.assign(new Error('Performance helper could not start. ' + detail + ' (' + error.code + ')'), {code:info.code,nativeCode:error.win32Code ?? error.code});
    }
    let child;
    try { child = spawn(executable, [], {windowsHide:true, stdio:['pipe','pipe','pipe'], shell:false}); }
    catch (error) { const failure=launchFailure(error); log(failure); reject(failure); return; }
    let buffer = '', size = 0, result, problem, finished = false, killTimer;
    const abort = () => {
      if (child.stdin.writable) child.stdin.write('cancel\n');
      killTimer ??= setTimeout(() => child.kill(), 2500);
    };
    const timer = setTimeout(() => {
      problem = new Error(request.operation === 'temp.clean'
        ? 'Cleanup timed out. Some deletions may have completed. Review the outcome before retrying.'
        : 'The performance helper timed out.');
      problem.code = 'module-timeout';
      abort();
    }, timeout);
    signal?.addEventListener('abort', abort, {once:true});
    function finish(error,exitCode) {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      clearTimeout(killTimer);
      signal?.removeEventListener('abort', abort);
      child.stdin.end();
      log(error,exitCode,signal?.aborted || result?.cancelled);
      if (error) reject(error);
      else resolve(result);
    }
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stderr.on('data', chunk => { if (stderr.length < 4096) stderr += chunk.slice(0,4096-stderr.length); });
    child.stdin.on('error', () => {});
    child.once('spawn', () => child.stdin.write(JSON.stringify({...request, protocolVersion:PROTOCOL_VERSION}) + '\n'));
    child.stdout.on('data', chunk => {
      if (problem) return;
      size += Buffer.byteLength(chunk);
      if (size > 8 * 1024 * 1024) {
        problem = new Error('Performance output exceeded its 8 MB limit.');
        problem.code = 'output-limit';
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
          if (message?.protocolVersion !== PROTOCOL_VERSION) throw Object.assign(new Error('Unsupported performance protocol version.'),{code:'protocol-mismatch'});
          if (result !== undefined) throw new Error('Unexpected additional performance output.');
          if (message.type === 'progress' && typeof message.stage === 'string') onProgress(message.stage.slice(0, 300));
          else if (message.type === 'result' && message.data && typeof message.data === 'object' && !Array.isArray(message.data)) {
            if (request.operation === 'performance.collect' && (message.data.schemaVersion !== 1 ||
                !validPerformanceSample(message.data,request.preset ?? 'quick') ||
                !Number.isFinite(Date.parse(message.data.collectedAt)))) throw new Error('Invalid performance evidence.');
            result = message.data;
          }
          else if (message.type === 'error') throw Object.assign(new Error(String(message.message).slice(0, 500)),{code:'collector-failed'});
          else throw new Error('Invalid performance message.');
        } catch (error) {
          problem = error instanceof SyntaxError ? new Error('Invalid performance JSON.') : error;
          problem.code ??= 'invalid-output';
          abort();
          return;
        }
      }
    });
    child.once('error', error => finish(launchFailure(error)));
    child.once('close', code => {
      if (!problem && (code !== 0 || buffer.trim() || result === undefined)) {
        const failure = collectionError({code,stderr});
        problem = new Error(signal?.aborted ? 'Operation interrupted. Any completed action cannot be undone.'
          : failure.code === 'collector-failed' ? 'Performance helper exited without a valid result (exit ' + code + ').' : failure.message);
        problem.code = code === 0 ? 'invalid-output' : failure.code;
      }
      finish(problem,code);
    });
  });
}
