import { analyzePerformance, performanceTrends, PERFORMANCE_PRESETS } from './performance-analysis.mjs';
import { profileById } from './profiles.mjs';

// Read-only observation belongs to the System selection and never modifies performance
// history or authorizes cleanup. Retain only the fields used by the selected profile.
export function selectedReadings(session) {
  return session.diagnosticCategories.includes('system') ? profileById(session.profileId)?.readings || [] : [];
}

const sourceOf=id=>['activity','capacity'].includes(id) ? 'storage' : id;
function validSampleList(value,limit=Infinity) {
  return Array.isArray(value) && value.length<=limit && value.every(item=>item && typeof item==='object' && !Array.isArray(item));
}
const validSeries=value=>validSampleList(value,PERFORMANCE_PRESETS.extended);
export function validateObservation(data) {
  if (data?.schemaVersion!==1 || !Number.isFinite(Date.parse(data.collectedAt)) ||
      !Array.isArray(data.diagnostics) || data.diagnostics.some(item=>!item || !['unavailable','healthy','attention','investigate'].includes(item.status)) ||
      (data.cpu?.available || data.cpu?.samples!==undefined) && !validSeries(data.cpu.samples) ||
      data.memory?.samples!==undefined && !validSeries(data.memory.samples) ||
      data.memory?.processChanges!==undefined && !validSampleList(data.memory.processChanges,5) ||
      data.storage?.activitySamples!==undefined && !validSeries(data.storage.activitySamples)) {
    throw new SyntaxError('Invalid performance observation.');
  }
}
function readingCoverage(item,data,trends) {
  const source=data[sourceOf(item.id)] || {};
  const errors=item.id==='activity' ? source.activityErrors || [] :
    [source.error,...(source.errors || []),...(source.pagingErrors || []),...(source.processErrors || [])].filter(Boolean);
  const denied=errors.some(error=>/Windows denied access|Permission denied/i.test(error));
  const series=data.preset && ({cpu:['cpu'],memory:['memory','commit','paging'],activity:['disk','queue']})[item.id];
  const count=series ? Math.max(...series.map(id=>trends[id].count)) : item.status!=='unavailable' ? 1 : 0;
  const available=count>0;
  const incomplete=series && series.some(id=>!trends[id].complete);
  const invalid=item.id==='activity' ? source.invalidActivity : source.invalid;
  const capped=Boolean(source.capped || source.processCapped);
  const status=!available ? 'unavailable' : errors.length || capped || incomplete ? 'partial' : 'read';
  const error=denied ? {code:'permission-denied',message:'Windows denied access to part or all of this source.'} :
    available ? {code:'snapshot-incomplete',message:'Some fields were unavailable or the record limit was reached.'} :
    {code:'snapshot-unavailable',message:'A supported reading could not be established.'};
  return {name:'Current '+item.name.toLowerCase(),moduleId:'performance',kind:'snapshot',
    count,status,capped,...(status==='read' ? {} : {error:invalid ? {code:'invalid-output',message:'The helper returned invalid data for this reading.'} : error})};
}

export function attachObservation(session,raw,readings=selectedReadings(session)) {
  if (raw?.schemaVersion!==1 || !Number.isFinite(Date.parse(raw.collectedAt))) throw new SyntaxError('Invalid performance observation.');
  const data={schemaVersion:1,mode:session.mode,device:{name:session.device.name},startedAt:raw.startedAt,
    collectedAt:raw.collectedAt,conditions:raw.conditions,requestedSamples:raw.requestedSamples,sampleIntervalMs:raw.sampleIntervalMs,
    preset:raw.preset,sampledMs:raw.sampledMs,cancelled:raw.cancelled};
  for (const id of readings) {
    const key=sourceOf(id);
    const source=raw[key];
    const malformed=source && (typeof source!=='object' || Array.isArray(source) ||
      ['errors','pagingErrors','processErrors'].some(field=>source[field]!==undefined && !Array.isArray(source[field])) ||
      ['topProcesses','entries','events','disks'].some(field=>source[field]!==undefined && !validSampleList(source[field])) ||
      source.processChanges!==undefined && !validSampleList(source.processChanges,5) ||
      (key==='cpu' && source.available || source.samples!==undefined) && !validSeries(source.samples));
    data[key]=malformed ? {available:false,invalid:true} : source;
  }
  if (data.storage && (data.storage.activitySamples!==undefined && !validSeries(data.storage.activitySamples) ||
      data.storage.activityErrors!==undefined && !Array.isArray(data.storage.activityErrors))) {
    data.storage={...data.storage,activitySamples:[],activityErrors:[],invalidActivity:true};
  }
  if (!readings.includes('activity') && data.storage) {
    const {activitySamples,activityErrors,...capacity}=data.storage;
    data.storage=capacity;
  }
  const {diagnostics,thresholds}=analyzePerformance(data);
  const selected=diagnostics.filter(item=>readings.includes(item.id)).map(item=>({...item,action:null}));
  const trends=performanceTrends(data);
  const coverage=selected.map(item=>readingCoverage(item,data,trends));
  const observation={...data,diagnostics:selected,thresholds};
  validateObservation(observation);
  session.performance=observation;
  session.collectionCoverage.push(...coverage);
  return coverage;
}

export const hasReadings=session=>session.performance?.diagnostics?.some(item=>item.status!=='unavailable');
