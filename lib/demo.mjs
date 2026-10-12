import { analyze } from './analyze.mjs';
export function demo(hours = 24) {
  const now = Date.now();
  const make = (id, provider, log, message, minutes, level = 2) => ({ id, provider, log, message, level, recordId: 4000 + minutes, time: new Date(now - minutes * 60000).toISOString() });
  const events = [
    ...[14,38,52].map(m => make(1000, 'Application Error', 'Application', 'Faulting application name: Outlook.exe, version: 16.0.\nFaulting module name: sample-addin.dll\nException code: 0xc0000005\nThis is illustrative sample evidence, not a diagnosis of this PC.', m)),
    make(20, 'Microsoft-Windows-WindowsUpdateClient', 'Microsoft-Windows-WindowsUpdateClient/Operational', 'Installation Failure: Windows failed to install the following update with error 0x80070070: Example cumulative update. Sample data only.', 45),
    make(11708, 'MsiInstaller', 'Application', 'Product: Example Desktop App -- Installation failed. Detailed installer log required to establish the cause. Sample data only.', 57),
    make(7031, 'Service Control Manager', 'System', 'The Example Sync Service terminated unexpectedly. It has done this 1 time. Sample data only.', 120),
    make(10016, 'Microsoft-Windows-DistributedCOM', 'System', 'The application-specific permission settings do not grant Local Activation permission. Sample event for demonstration.', 180, 3)
  ].filter(e => new Date(e.time) >= now - hours * 3600000);
  const names = ['Application', 'System', 'Setup', 'Microsoft-Windows-WindowsUpdateClient/Operational', 'Microsoft-Windows-DeviceSetupManager/Admin'];
  return analyze({ device: { name: 'YOUR-WORKSPACE', os: 'Windows 11 · sample device' }, collectedAt: new Date(now).toISOString(), hours, events, sources: names.map(name => ({ name, status: 'read', count: events.filter(e => e.log === name).length, capped: false })) }, 'demo');
}
