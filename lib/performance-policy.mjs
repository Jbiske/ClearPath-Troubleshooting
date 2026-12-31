import path from 'node:path';
import { PERFORMANCE_PRESETS } from './performance-analysis.mjs';
export const PERFORMANCE_ACTIONS=Object.freeze(['temp.preview','temp.clean','startup.open','updates.open','task-manager.open','restart.guide']);
export function validatePerformanceAction(request) {
  if(!request || typeof request!=='object' || Array.isArray(request) || !PERFORMANCE_ACTIONS.includes(request.operation)) throw new Error('Choose an approved performance action.');
  const keys=request.operation==='temp.clean'?['operation','sessionId','previewId']:['operation','sessionId'];
  if(Object.keys(request).some(key=>!keys.includes(key)) || typeof request.sessionId!=='string' || !/^[a-zA-Z0-9-]{1,80}$/.test(request.sessionId)) throw new Error('Invalid performance action arguments.');
  if(request.operation==='temp.clean' && (typeof request.previewId!=='string' || !/^[a-f0-9-]{36}$/.test(request.previewId))) throw new Error('Open a fresh cleanup preview.');
  return request;
}
export function validatePerformanceScan(request) {
  if(!request || typeof request!=='object' || Array.isArray(request) ||
      Object.keys(request).some(key=>!['sessionId','preset'].includes(key)) ||
      ('preset' in request && (typeof request.preset!=='string' || !Object.hasOwn(PERFORMANCE_PRESETS,request.preset))) ||
      request.sessionId!==undefined && (typeof request.sessionId!=='string' || !/^[a-zA-Z0-9-]{1,80}$/.test(request.sessionId))) throw new Error('Invalid performance check arguments.');
  return request;
}
export function validatePerformanceSymptom(request) {
  if (!request || typeof request!=='object' || Array.isArray(request) || Object.keys(request).length!==2 ||
      !Object.hasOwn(request,'sessionId') || !Object.hasOwn(request,'symptom') ||
      typeof request.sessionId!=='string' || !/^[a-zA-Z0-9-]{1,80}$/.test(request.sessionId) ||
      !['yes','no','unknown'].includes(request.symptom)) throw new Error('Invalid symptom response.');
}
export function cleanupPathAllowed(root,value) {
  if(typeof root!=='string' || typeof value!=='string' || !/^[a-z]:\\/i.test(root) || !/^[a-z]:\\/i.test(value) || value.length>240 || /[:]/.test(value.slice(2)) || value.includes('/') || value.split('\\').some(part=>part==='.' || part==='..' || /[ .]$/.test(part))) return false;
  const full=path.win32.normalize(value),prefix=path.win32.resolve(root).replace(/\\$/,'')+'\\';
  return full===value && full.toLowerCase().startsWith(prefix.toLowerCase()) && ['.tmp','.temp','.log'].includes(path.win32.extname(full).toLowerCase());
}
export function validateCleanupManifest(preview,root) {
  if(!preview || typeof preview.root!=='string' || path.win32.resolve(preview.root).toLowerCase()!==path.win32.resolve(root).toLowerCase() || !Array.isArray(preview.files) || preview.files.length>1000) throw new Error('The cleanup preview did not match the approved user Temp directory.');
  const seen=new Set();
  let totalBytes=0;
  for(const file of preview.files) {
    if(!file || !cleanupPathAllowed(root,file.path) || !/^[a-f0-9]{24}$/i.test(file.identity) || !Number.isSafeInteger(file.size) || file.size<0 || ![file.modifiedTicks,file.createdTicks].every(value=>typeof value==='string' && /^[0-9]{1,18}$/.test(value) && BigInt(value)>0n && BigInt(value)<=3155378975999999999n) || seen.has(file.path.toLowerCase())) throw new Error('The collector returned an invalid cleanup candidate.');
    seen.add(file.path.toLowerCase());
    totalBytes+=file.size;
  }
  // Confirmation must describe precisely the files the helper will revalidate.
  if(!Number.isSafeInteger(totalBytes) || preview.eligibleBytes!==totalBytes || preview.minimumAgeDays!==7)
    throw new Error('The cleanup preview total or minimum age does not match the approved policy.');
  return preview;
}
