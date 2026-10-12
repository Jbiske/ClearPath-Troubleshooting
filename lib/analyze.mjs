// Compatibility entry point for importing reports from the dashboard prototype.
import { createInvestigation } from './investigation.mjs';
import { analyzeInvestigation } from './analysis.mjs';
import { stableId } from './normalize.mjs';
export function analyze(raw,mode='live') {
  const collectedAt=raw.collectedAt || new Date().toISOString();
  const session=createInvestigation({mode:'general',problemDescription:'',hours:raw.hours || 24},undefined,collectedAt);
  Object.assign(session,{mode,device:raw.device || session.device,collectedAt,updatedAt:collectedAt,events:raw.events || [],collectionCoverage:raw.sources || [],status:'completed'});
  return analyzeInvestigation(session);
}
export function migrateLegacyReport(report) {
  if (report.schemaVersion===2) return report;
  const result=analyze({...report,events:report.findings.flatMap(f=>f.evidence || [])},report.mode);
  result.id=`legacy-${stableId([report.device.name,report.collectedAt])}`;
  result.legacy=true;result.status='partial';
  result.history.push({time:result.collectedAt,kind:'imported',detail:'Imported a saved dashboard scan. Original saved-scans.json was left unchanged.'});
  result.summary.unknowns.push('Legacy scan: original collector excluded success events and named XML fields. Recovery and detailed correlation are limited; run a new investigation.');
  return result;
}
