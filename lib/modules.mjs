export const MODULES = Object.freeze([
<<<<<<< HEAD
  {id:'applications',name:'Windows applications',script:'applications.ps1',keywords:/\b(apps?|applications?|install(?:er|ation)?|crash(?:es|ing)?|hang(?:s|ing)?|freez(?:e|es|ing)|outlook|teams|excel|word|chrome|edge|firefox|adobe|office)\b|\.exe\b/i,description:'App failures, Windows Error Reporting, and installer outcomes.'},
  {id:'windows-update',name:'Windows Update',script:'windows-update.ps1',keywords:/\b(updat(?:e|es|ing)|patch(?:es|ing)?|upgrade|kb\d+)\b/i,description:'Update failures and successful installation events for comparison.'},
  {id:'networking',name:'Networking',script:'networking.ps1',keywords:/\b(network(?:ing)?|internet|wi[ -]?fi|wireless|dns|vpn|ethernet|disconnect(?:s|ed|ing)?|connection|adapter|router|offline)\b/i,description:'Wi-Fi and DNS events, plus current local adapter/IP configuration.'},
  {id:'system',name:'System & device health',script:'system.ps1',keywords:/\b(reboot|restart|shutdown|blue.?screen|bsod|boot|service|battery|hardware|storage|disk|ssd|bios|memory|ram)\b/i,description:'Battery, storage, and device snapshots with system warnings, shutdowns, and service events.'}
=======
  {id:'applications',name:'Windows applications',keywords:/\b(apps?|applications?|install(?:er|ation)?|crash(?:es|ing)?|hang(?:s|ing)?|freez(?:e|es|ing)|outlook|teams|excel|word|chrome|edge|firefox|adobe|office)\b|\.exe\b/i,description:'App failures, Windows Error Reporting, and installer outcomes.'},
  {id:'windows-update',name:'Windows Update',keywords:/\b(updat(?:e|es|ing)|patch(?:es|ing)?|upgrade|kb\d+)\b/i,description:'Update failures and successful installation events for comparison.'},
  {id:'networking',name:'Networking',keywords:/\b(network(?:ing)?|internet|wi[ -]?fi|wireless|dns|vpn|ethernet|disconnect(?:s|ed|ing)?|connection|adapter|router|offline)\b/i,description:'Wi-Fi and DNS events, plus current local adapter/IP configuration.'},
  {id:'system',name:'System context',keywords:/\b(reboot|restart|shutdown|blue.?screen|bsod|boot|service)\b/i,description:'System warnings, unexpected shutdowns, and service events.'}
>>>>>>> daa68f8c5c39f94a6385a364cd8b40dc24841fee
]);
export const moduleById = id => MODULES.find(module => module.id === id);
export function validateHours(hours) {
  if (typeof hours !== 'number' || ![1,24,72,168].includes(hours)) throw new Error('Choose a supported time window.');
  return hours;
}
export function validateRequest(input, now = new Date().toISOString()) {
  if (!input || !['targeted','general'].includes(input.mode)) throw new Error('Choose targeted troubleshooting or a general device scan.');
  if (typeof input.problemDescription !== 'string' || input.problemDescription.length > 2000) throw new Error('Describe the problem in at most 2,000 characters.');
  const problemDescription = input.problemDescription.trim();
  if (input.mode === 'targeted' && !problemDescription) throw new Error('Describe the problem you want to investigate.');
  validateHours(input.hours);
  let incidentTime;
  if (input.incidentTime !== undefined) {
    const match=typeof input.incidentTime==='string' && input.incidentTime.match(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.(\d{1,3}))?Z$/);
    const instant=match ? Date.parse(input.incidentTime) : NaN;
    const canonical=match ? `${input.incidentTime.slice(0,19)}.${(match[1] || '').padEnd(3,'0')}Z` : '';
    if (!Number.isFinite(instant) || new Date(instant).toISOString()!==canonical || canonical.startsWith('0000-')) throw new Error('Choose a valid incident date and time in UTC.');
    if (!Number.isFinite(Date.parse(now)) || instant>Date.parse(now)) throw new Error('The incident time cannot be in the future.');
    incidentTime=new Date(instant).toISOString();
  }
  if (input.incidentWindowMinutes !== undefined && (!incidentTime || ![30,60].includes(input.incidentWindowMinutes))) throw new Error('Choose 30 or 60 minutes around an incident time.');
  if (input.categories !== undefined && (!Array.isArray(input.categories) || !input.categories.length || input.categories.length > 4 || input.categories.some(id => !moduleById(id)) || new Set(input.categories).size !== input.categories.length)) throw new Error('Choose valid diagnostic categories.');
  if (input.sessionId !== undefined && (typeof input.sessionId !== 'string' || !/^[a-zA-Z0-9-]{1,80}$/.test(input.sessionId))) throw new Error('Invalid investigation identifier.');
  return {mode:input.mode,problemDescription,hours:input.hours,categories:input.categories,sessionId:input.sessionId,...(incidentTime ? {incidentTime,incidentWindowMinutes:input.incidentWindowMinutes ?? 30} : {})};
}
export function selectModules(input, now) {
  const request = validateRequest(input,now);
  if (request.categories) return {method:'manual',categories:request.categories,reasons:request.categories.map(id=>({moduleId:id,reason:'Selected by the technician.'}))};
  if (request.mode === 'general') return {method:'general',categories:MODULES.map(m=>m.id),reasons:MODULES.map(m=>({moduleId:m.id,reason:'Included in the optional general device scan.'}))};
  const matched = MODULES.filter(m=>m.keywords.test(request.problemDescription));
  if (!matched.length) return {method:'fallback',categories:['applications','windows-update','networking'],reasons:['applications','windows-update','networking'].map(moduleId=>({moduleId,reason:'No category keyword matched; collect the three core modules as exploratory evidence.'}))};
  return {method:'keywords',categories:matched.map(m=>m.id),reasons:matched.map(m=>({moduleId:m.id,reason:`Matched category keyword: “${request.problemDescription.match(m.keywords)[0]}”.`}))};
}
