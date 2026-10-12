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
    if (!scan || !['demo','live'].includes(scan.mode) || !Array.isArray(scan.findings) || !Array.isArray(scan.sources) || !scan.device || typeof scan.device.name !== 'string' || !Number.isFinite(Date.parse(scan.collectedAt))) throw new Error('This saved scan is not valid.');
  }
  const json = JSON.stringify(scans);
  if (Buffer.byteLength(json,'utf8') > 24 * 1024 * 1024) throw new Error('Saved scans are too large. Export a report instead.');
  return json;
}
export function validateExport(payload) {
  if (!payload || typeof payload.text !== 'string' || Buffer.byteLength(payload.text,'utf8') > 24 * 1024 * 1024 || typeof payload.name !== 'string' || !/^clearpath-(demo|live)-\d{4}-\d{2}-\d{2}\.md$/.test(payload.name)) throw new Error('This report cannot be exported.');
  return payload;
}
