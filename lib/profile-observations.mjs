import { analyzePerformance } from './performance-analysis.mjs';
import { profileById } from './profiles.mjs';

// Read-only observation belongs to the System selection and never modifies performance
// history or authorizes cleanup. Retain only the fields used by the selected profile.
export function selectedReadings(session) {
  return session.diagnosticCategories.includes('system') ? profileById(session.profileId)?.readings || [] : [];
}

const sourceOf=id=>['activity','capacity'].includes(id) ? 'storage' : id;
function validSampleList(value) {
  return Array.isArray(value) && value.every(item=>item && typeof item==='object' && !Array.isArray(item));
}
export function validateObservation(data) {
  if (data?.schemaVersion!==1 || !Number.isFinite(Date.parse(data.collectedAt)) ||
      !Array.isArray(data.diagnostics) || data.diagnostics.some(item=>!item || !['unavailable','healthy','attention','investigate'].includes(item.status)) ||
      data.cpu?.available && !validSampleList(data.cpu.samples) ||
      data.storage?.activitySamples!==undefined && !validSampleList(data.storage.activitySamples)) {
    throw new SyntaxError('Invalid performance observation.');
  }
}
function readingCoverage(item,data) {
  const source=data[sourceOf(item.id)] || {};
  const errors=item.id==='activity' ? source.activityErrors || [] :
    [source.error,...(source.errors || []),...(source.pagingErrors || [])].filter(Boolean);
  const denied=errors.some(error=>/Windows denied access|Permission denied/i.test(error));
  const available=item.status!=='unavailable';
  const invalid=item.id==='activity' ? source.invalidActivity : source.invalid;
  const status=!available ? 'unavailable' : errors.length || source.capped ? 'partial' : 'read';
  const error=denied ? {code:'permission-denied',message:'Windows denied access to part or all of this source.'} :
    available ? {code:'snapshot-incomplete',message:'Some fields were unavailable or the record limit was reached.'} :
    {code:'snapshot-unavailable',message:'A supported reading could not be established.'};
  return {name:'Current '+item.name.toLowerCase(),moduleId:'performance',kind:'snapshot',
    count:available ? 1 : 0,status,capped:Boolean(source.capped),...(status==='read' ? {} : {error:invalid ? {code:'invalid-output',message:'The helper returned invalid data for this reading.'} : error})};
}

export function attachObservation(session,raw,readings=selectedReadings(session)) {
  if (raw?.schemaVersion!==1 || !Number.isFinite(Date.parse(raw.collectedAt))) throw new SyntaxError('Invalid performance observation.');
  const data={schemaVersion:1,mode:session.mode,device:{name:session.device.name},startedAt:raw.startedAt,
    collectedAt:raw.collectedAt,conditions:raw.conditions,requestedSamples:raw.requestedSamples,sampleIntervalMs:raw.sampleIntervalMs};
  for (const id of readings) {
    const key=sourceOf(id);
    const source=raw[key];
    const malformed=source && (typeof source!=='object' || Array.isArray(source) ||
      ['errors','pagingErrors'].some(field=>source[field]!==undefined && !Array.isArray(source[field])) ||
      ['topProcesses','entries','events','disks'].some(field=>source[field]!==undefined && !validSampleList(source[field])) ||
      key==='cpu' && (source.available || source.samples!==undefined) && !validSampleList(source.samples));
    data[key]=malformed ? {available:false,invalid:true} : source;
  }
  if (data.storage && (data.storage.activitySamples!==undefined && !validSampleList(data.storage.activitySamples) ||
      data.storage.activityErrors!==undefined && !Array.isArray(data.storage.activityErrors))) {
    data.storage={...data.storage,activitySamples:[],activityErrors:[],invalidActivity:true};
  }
  if (!readings.includes('activity') && data.storage) {
    const {activitySamples,activityErrors,...capacity}=data.storage;
    data.storage=capacity;
  }
  const {diagnostics,thresholds}=analyzePerformance(data);
  const selected=diagnostics.filter(item=>readings.includes(item.id)).map(item=>({...item,action:null}));
  const coverage=selected.map(item=>readingCoverage(item,data));
  const observation={...data,diagnostics:selected,thresholds};
  validateObservation(observation);
  session.performance=observation;
  session.collectionCoverage.push(...coverage);
  return coverage;
}

export const hasReadings=session=>session.performance?.diagnostics?.some(item=>item.status!=='unavailable');
