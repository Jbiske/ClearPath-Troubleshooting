// Shared with the renderer. Only these IDs are accepted at the collection boundary.
export const PROFILES = Object.freeze([
  {id:'general', name:'General Windows diagnostics', categories:['applications','windows-update','networking','system'],
    description:'Review recent failures, software changes, connectivity and device health.'},
  {id:'slow', name:'Slow computer', categories:['system','applications','windows-update'],
    description:'Sample CPU, memory, disk and startup activity now. Check resource warnings and recent changes.',
    readings:['cpu','memory','capacity','activity','uptime','startup','restart','health']},
  {id:'crashes', name:'Application crashes and freezing', categories:['applications','system','windows-update'],
    description:'Compare recurring crashes and hangs with reporting signatures, changes and current resource use.',
    readings:['cpu','memory','capacity','activity']},
  {id:'updates', name:'Windows Update failures', categories:['windows-update','system','networking'],
    description:'Match failures to later attempts. Review servicing, services, connectivity and current restart indicators.',
    readings:['restart','capacity']},
  {id:'shutdown', name:'Unexpected shutdowns and restarts', categories:['system','windows-update'],
    description:'Check restart history, bug checks, hardware, storage and driver events.'},
  {id:'network', name:'Network and connectivity problems', categories:['networking','system'],
    description:'Review DNS and wireless history, driver warnings and current adapter settings. No active probes.'},
  {id:'hardware', name:'Hardware and storage reliability', categories:['system'],
    description:'Review storage, hardware and device events alongside battery and inventory readings.'},
  {id:'services', name:'Service failures', categories:['system','applications'],
    description:'Check service failures, later state changes, current dependencies and nearby application failures.'}
].map(profile=>Object.freeze({...profile, categories:Object.freeze(profile.categories), readings:Object.freeze(profile.readings || [])})));

export const profileById=id=>PROFILES.find(item=>item.id===id);
export const CASE_STATUSES=Object.freeze([
  {id:'new',name:'New issue'},
  {id:'investigating',name:'Investigation in progress'},
  {id:'verification',name:'Verification required'},
  {id:'resolved',name:'Resolved by technician verification'}
].map(Object.freeze));
export const caseStatusName=id=>CASE_STATUSES.find(item=>item.id===id)?.name;
