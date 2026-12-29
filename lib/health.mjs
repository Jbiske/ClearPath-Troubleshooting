// Shared by the renderer, reports, and comparison tests. Missing readings stay unknown.
const list = value => Array.isArray(value) ? value : value ? [value] : [];
const numeric = value => typeof value === 'number' && Number.isFinite(value) && value >= 0 && value < 0xffffffff ? value : null;
export const capacityPercent = battery => {
  const design = numeric(battery?.DesignedCapacity), full = numeric(battery?.FullChargedCapacity);
  return design > 0 && full > 0 ? Math.round(full / design * 1000) / 10 : null;
};
export function healthSource(session, name) {
  const snapshot = session?.snapshots?.find(item => item.name === name);
  const coverage = session?.collectionCoverage?.find(item => item.name === name && item.kind === 'snapshot');
  const partial=coverage?.status === 'partial' || Boolean(coverage?.capped);
  const available=Boolean(snapshot && (!coverage || coverage.status === 'read' || (coverage.status === 'partial' && list(snapshot.details).length)));
  return {name, available, partial, collectedAt:snapshot?.collectedAt || null,
    items:available ? list(snapshot?.details) : [], reason:coverage?.error?.message || coverage?.reason || 'Not collected. Include System in your next scan.'};
}
export function deviceHealth(session) {
  const inventory = healthSource(session, 'Device inventory');
  const batteries = healthSource(session, 'Battery health');
  const disks = healthSource(session, 'Storage health');
  const volumes = healthSource(session, 'Storage space');
  return {inventory, batteries:{...batteries, items:batteries.items.map(battery => {
    const retained = capacityPercent(battery);
    return {...battery, retained, status:retained === null ? 'unknown' : retained < 60 ? 'attention' : retained < 80 ? 'review' : 'reported'};
  })}, disks:{...disks, items:disks.items.map(disk => {
    const wear = numeric(disk.Wear);
    const status = /^(unhealthy|warning)$/i.test(disk.HealthStatus || '') || (wear !== null && wear >= 100) ? 'attention' : wear !== null && wear >= 80 ? 'review' : /^healthy$/i.test(disk.HealthStatus || '') ? 'reported' : 'unknown';
    return {...disk, Wear:wear, Temperature:numeric(disk.Temperature) > 0 ? disk.Temperature : null, status};
  })}, volumes:{...volumes, items:volumes.items.map(volume => {
    const size = numericBytes(volume.SizeBytes), free = numericBytes(volume.FreeBytes);
    const freePercent = size > 0 && free !== null && free <= size ? Math.round(free / size * 1000) / 10 : null;
    return {...volume, freePercent, status:freePercent === null ? 'unknown' : freePercent < 5 ? 'attention' : freePercent < 10 ? 'review' : 'reported'};
  })}};
}
const numericBytes = value => typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null;
const display = value => value === null || value === undefined || value === '' ? 'Not available' : Array.isArray(value) ? value.join(', ') : String(value);
const comparableValue = value => value !== null && value !== undefined && value !== '' && (!Array.isArray(value) || value.length > 0);
const stable = value => JSON.stringify(Array.isArray(value) ? value.slice().sort() : value);
const gib = value => `${(value / 1073741824).toFixed(1)} GB`;

export function compareDeviceSnapshots(current, previous = current?.runs?.at(-1)) {
  const result = {available:false, changes:[], limitations:[], baselineCollectedAt:previous?.collectedAt || null};
  if (!previous) return {...result, limitations:['Check again to establish a second hardware and configuration snapshot.']};
  if (current.mode !== previous.mode) return {...result, limitations:['Sample and device snapshots cannot be compared.']};
  const a = current.device?.name, b = previous.device?.name;
  if (!a || !b || a !== b || ['This device','Unknown'].includes(a)) return {...result, limitations:['Matching device identities are required to compare hardware and configuration.']};
  const changes = result.changes;
  const add = (area, label, before, after, kind='configuration', format=display) => {
    if (!comparableValue(before) || !comparableValue(after)) {
      if (comparableValue(before) !== comparableValue(after)) changes.push({area, label, before:format(before), after:format(after), kind:'availability'});
    } else if (stable(before) !== stable(after)) changes.push({area, label, before:format(before), after:format(after), kind});
  };
  let comparableSources = 0;
  const sources = ['Device inventory','Battery health','Storage health','Storage space','Current network adapters','Current IP configuration'];
  for (const name of sources) {
    const now = healthSource(current, name), prior = healthSource(previous, name);
    if (!now.available || !prior.available) {
      if (now.available !== prior.available) changes.push({area:name,label:'Collection availability',before:prior.available ? 'Collected' : 'Not available',after:now.available ? 'Collected' : 'Not available',kind:'availability'});
      result.limitations.push(`${name}: ${!now.available && !prior.available ? 'neither run has' : 'one run lacks'} a readable snapshot. Missing readings do not establish a hardware change.`);
      continue;
    }
    comparableSources++;
    if (now.partial || prior.partial) result.limitations.push(`${name}: incomplete coverage. Only matching records can be compared.`);
    if (name === 'Device inventory') {
      for (const [field,label] of Object.entries({Manufacturer:'Manufacturer',Model:'Model',Processor:'Processor',MemoryBytes:'Installed memory',OSVersion:'Windows version',OSBuild:'Windows build',BiosVersion:'BIOS version',VideoControllers:'Graphics'})) {
        add('Device',label,prior.items[0]?.[field],now.items[0]?.[field],'configuration',field === 'MemoryBytes' ? value => comparableValue(value) ? gib(value) : 'Not available' : display);
      }
      continue;
    }
    const key = item => String(name === 'Storage space' ? item.Drive : name === 'Current network adapters' ? item.InterfaceGuid || item.InterfaceDescription : name === 'Current IP configuration' ? item.InterfaceAlias : item.Id || '');
    const keyed = items => {
      const map = new Map();
      for (const item of items) { const id=key(item); if (!id || map.has(id)) return null; map.set(id,item); }
      return map;
    };
    const oldItems = keyed(prior.items), newItems = keyed(now.items);
    if (!oldItems || !newItems) { result.limitations.push(`${name}: item identities are missing or ambiguous; individual items cannot be compared.`); continue; }
    for (const id of new Set([...oldItems.keys(),...newItems.keys()])) {
      const old = oldItems.get(id), item = newItems.get(id);
      const label = (item || old).Name || (item || old).Drive || (item || old).InterfaceAlias || (item || old).InterfaceDescription || name;
      if (!old || !item) {
        if (!now.partial && !prior.partial) changes.push({area:name,label, before:old ? 'Reported' : 'Not reported',after:item ? 'Reported' : 'Not reported',kind:'observation'});
        continue;
      }
      if (name === 'Battery health') {
        add('Battery',`${label} · presence`,old.State,item.State,'observation');
        const before = capacityPercent(old), after = capacityPercent(item);
        if (before === null || after === null || Math.abs(after-before) >= 1) add('Battery',`${label} · capacity retained`,before,after,'measurement',value => value === null ? 'Not available' : `${value}%`);
      } else if (name === 'Storage space') {
        add('Storage',`${label} · size`,old.SizeBytes,item.SizeBytes,'configuration',value => comparableValue(value) ? gib(value) : 'Not available');
        if (numericBytes(old.FreeBytes) === null || numericBytes(item.FreeBytes) === null || Math.abs(item.FreeBytes-old.FreeBytes) >= 1073741824) add('Storage',`${label} · free space`,old.FreeBytes,item.FreeBytes,'measurement',value => comparableValue(value) ? gib(value) : 'Not available');
      } else {
        const fields = name === 'Storage health' ? {Name:'Drive model',SizeBytes:'Drive size',HealthStatus:'Reported health',Wear:'Wear used'} : name === 'Current network adapters' ? {DriverVersion:'Driver version',Status:'Adapter status'} : {IPv4Addresses:'IPv4 addresses',IPv4Gateway:'Gateway',DnsServers:'DNS servers'};
        for (const [field,title] of Object.entries(fields)) add(name,`${label} · ${title}`,old[field],item[field],field === 'Wear' ? 'measurement' : field === 'Status' || field === 'HealthStatus' ? 'observation' : 'configuration');
      }
    }
  }
  return {...result,available:comparableSources > 0, limitations:[...result.limitations,'Snapshots describe conditions at their collection times. Measurements can fluctuate and changes do not establish a cause. Battery changes under 1 percentage point and free-space changes under 1 GB are omitted.']};
}
