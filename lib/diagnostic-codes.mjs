// Offline, context-specific interpretations. Neither keys nor URLs come from
// messages, local files or the network. Unknown codes stay in structured evidence.
const references={
  crash:'https://learn.microsoft.com/en-us/troubleshoot/windows-server/performance/troubleshoot-application-service-crashing-behavior',
  update:'https://learn.microsoft.com/en-us/windows/deployment/update/windows-update-error-reference',
  updateCommon:'https://learn.microsoft.com/en-us/troubleshoot/windows-client/installing-updates-features-roles/common-windows-update-errors',
  diskFull:'https://learn.microsoft.com/en-us/troubleshoot/windows-server/installing-updates-features-roles/troubleshoot-windows-update-error-0x80070070',
  network:'https://learn.microsoft.com/en-us/troubleshoot/azure/virtual-machines/windows/troubleshoot-windows-update-network-proxy-azure-vm',
  driverPower:'https://learn.microsoft.com/en-us/windows-hardware/drivers/debugger/bug-check-0x9f--driver-power-state-failure',
  wheaBug:'https://learn.microsoft.com/en-us/windows-hardware/drivers/debugger/bug-check-0x124---whea-uncorrectable-error',
  memory:'https://learn.microsoft.com/en-us/windows-hardware/drivers/debugger/bug-check-0x1a--memory-management',
  irql:'https://learn.microsoft.com/en-us/windows-hardware/drivers/debugger/bug-check-0xd1--driver-irql-not-less-or-equal'
};
const exception=new Map([
  ['0xc0000005',['STATUS_ACCESS_VIOLATION','The process attempted an invalid memory access.','crash']],
  ['0xc0000374',['STATUS_HEAP_CORRUPTION','Windows detected damage to a process heap. The point of detection can differ from where the damage occurred.','crash']]
]);
const update=new Map([
  ['0x80240016',['WU_E_INSTALL_NOT_ALLOWED','Another installation or a required restart prevented installation.','update']],
  ['0x80240017',['WU_E_NOT_APPLICABLE','Windows found no applicable updates for that operation.','update']],
  ['0x80240022',['WU_E_ALL_UPDATES_FAILED','Every update in this operation failed. Individual failure codes may differ.','update']],
  ['0x80242014',['WU_E_UH_POSTREBOOTSTILLPENDING','Post-restart work for this update was still underway.','update']],
  ['0x8024402c',['WU_E_PT_WINHTTP_NAME_NOT_RESOLVED','The update server or proxy name could not be resolved.','update']],
  ['0x80070005',['E_ACCESSDENIED','Access was denied during the operation. This code alone cannot identify the blocked resource or account.','updateCommon']],
  ['0x800f081f',['CBS_E_SOURCE_MISSING','Servicing could not locate the required package or file source.','updateCommon']],
  ['0x80072ee2',['WININET_E_TIMEOUT','The network operation timed out.','updateCommon']],
  ['0x80072ee7',['WININET_E_NAME_NOT_RESOLVED','The server name or address could not be resolved.','network']],
  ['0x80072efd',['WININET_E_CANNOT_CONNECT','The client could not establish a server connection.','network']],
  ['0x80070070',['ERROR_DISK_FULL','The operation reported insufficient space. Verify the affected volume and its current free space.','diskFull']]
]);
const stop=new Map([
  ['0x0000009f',['DRIVER_POWER_STATE_FAILURE','A driver was in an inconsistent power state. Check recent driver changes and sleep or wake timing.','driverPower']],
  ['0x00000124',['WHEA_UNCORRECTABLE_ERROR','WHEA reported a fatal hardware error. Match the error record to the component before drawing a conclusion.','wheaBug']],
  ['0x0000001a',['MEMORY_MANAGEMENT','Windows encountered a serious memory management error. Additional evidence is needed to identify the cause.','memory']],
  ['0x000000d1',['DRIVER_IRQL_NOT_LESS_OR_EQUAL','A kernel driver attempted a memory access incompatible with its interrupt level.','irql']]
]);

function lookup(kind,table,code) {
  const entry=table.get(code);
  if (!entry) return;
  const [symbol,meaning,key]=entry;
  return {kind,code,symbol,meaning,reference:references[key]};
}
export function explainCode({failureType,structured}) {
  switch (failureType) {
    case 'app-crash':
    case 'crash-report': return lookup('exception',exception,structured.exceptionCode);
    case 'update-installation':
    case 'update-scan':
    case 'update-download':
    case 'servicing': return lookup('update',update,structured.errorCode);
    case 'unexpected-shutdown':
    case 'bug-check': return lookup('stop',stop,structured.bugCheckCode);
  }
}
