import { validateCase } from './investigation.mjs';
import { validateObservation } from './profile-observations.mjs';
export function allowedReference(value) {
  if (typeof value !== 'string') return false;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password && !url.port && ['learn.microsoft.com','support.microsoft.com'].includes(url.hostname);
  } catch { return false; }
}
export function validateSavedScans(scans) {
  if (!Array.isArray(scans) || scans.length > 10) throw new Error('Keep at most 10 saved scans.');
  for (const scan of scans) {
    if (scan?.schemaVersion===2) validateCase(scan);
    if (scan?.schemaVersion===2 && scan.performance!==undefined) validateObservation(scan.performance);
    if (!scan || !['demo','live'].includes(scan.mode) || !Array.isArray(scan.findings) || !(Array.isArray(scan.collectionCoverage) || Array.isArray(scan.sources)) || !scan.device || typeof scan.device.name !== 'string' || !Number.isFinite(Date.parse(scan.collectedAt))) throw new Error('This saved investigation is not valid.');
    if (scan.schemaVersion===2 && (typeof scan.id!=='string' || !/^[a-zA-Z0-9-]{1,80}$/.test(scan.id) || typeof scan.problemDescription!=='string' || scan.problemDescription.length>2000 || !Array.isArray(scan.events) || !Array.isArray(scan.history) || !Array.isArray(scan.diagnosticCategories) || !scan.timeWindow || !Number.isFinite(Date.parse(scan.timeWindow.start)) || !Number.isFinite(Date.parse(scan.timeWindow.end)))) throw new Error('This investigation session is not valid.');
    if (scan.schemaVersion===2 && (!Array.isArray(scan.collectionCoverage) || !Array.isArray(scan.moduleProgress) || !Array.isArray(scan.snapshots) || !Array.isArray(scan.correlations) || !Array.isArray(scan.runs) || !scan.selection || !Array.isArray(scan.selection.reasons) || !scan.summary || ['evidence','explanations','unknowns','nextSteps'].some(key=>!Array.isArray(scan.summary[key])) || !scan.notes || !Array.isArray(scan.notes.reviewed) || !scan.notes.tried || typeof scan.notes.tried!=='object' || scan.findings.some(f=>!f || typeof f.id!=='string' || !Array.isArray(f.evidence) || !Array.isArray(f.steps) || !f.relevance || !f.structured || !Array.isArray(f.successEventKeys)))) throw new Error('This investigation is incomplete or corrupted. Existing data has been preserved.');
  }
  const json = JSON.stringify(scans);
  if (Buffer.byteLength(json,'utf8') > 24 * 1024 * 1024) throw new Error('Saved scans are too large. Export a report instead.');
  return json;
}
export function validateExport(payload) {
  if (!payload || typeof payload.text !== 'string' || Buffer.byteLength(payload.text,'utf8') > 24 * 1024 * 1024 || typeof payload.name !== 'string' || !/^(?:eventtrail|clearpath)-(demo|live|performance)-\d{4}-\d{2}-\d{2}\.md$/.test(payload.name)) throw new Error('This report cannot be exported.');
  return payload;
}
