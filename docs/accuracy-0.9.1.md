# EventTrail 0.9.1 event interpretation and source review

## Evidence boundary

The [native selectors](../collector/EventCollector.cs) keep bounded reads of the selected logs. This review did not add an event channel, enable a disabled provider, inspect user documents or change Windows permissions. [Normalization](../lib/normalize.mjs) interprets records after collection. [Correlation](../lib/correlate.mjs) links supporting records. [Finding guidance](../lib/finding-guidance.mjs) labels current readings separately from historical evidence.

The local review used Windows build 10.0.26300 and inspected installed provider metadata with `Get-WinEvent -ListProvider`. It covered Application Error, Application Hang, Windows Error Reporting, WindowsUpdateClient, Servicing, Service Control Manager, WHEA-Logger, Kernel-PnP and WER-SystemErrorReporting. This examines templates without querying event instances. For example, the following read-only command reproduces the update template inspection on a Windows system.

```powershell
$provider = Get-WinEvent -ListProvider 'Microsoft-Windows-WindowsUpdateClient'
$provider.Events |
  Where-Object { $_.Id -in @(19, 20, 21, 25, 31) } |
  Select-Object Id, Version, LogLink, Template, Description
```

Provider names and channel names are compared case-insensitively. Specific interpretations require the supported combination of channel, provider and ID. A broader provider warning may be retained without assigning a specific failure. Unsupported signatures and unknown providers stay in the event data. An informational record can appear only in the timeline. Invalid IDs and timestamps are counted separately. Repeated reads of one record retain the collection source names.

## Event source inventory

Query coverage differs from classification. A general warning query may capture many providers. The following table describes the selectors and the main interpretations available for their results.

| Module and channel | Selector coverage | Interpretation and bounds |
|---|---|---|
| Applications · Application | Levels 1–3, Windows Error Reporting 1001 and MsiInstaller 1033, 11707, 11708 | Application Error 1000 and Application Hang 1002 count failures. WER signatures supply context. Installer success requires a matching product within 24 hours to support recovery |
| Windows Update · System | Microsoft-Windows-WindowsUpdateClient 19, 20, 21, 25, 31 | 19 and 20 describe installation outcomes. 21 records a restart request. IDs 25 and 31 are interpreted as stage failures only on the Operational channel observed in the templates |
| Windows Update · Microsoft-Windows-WindowsUpdateClient/Operational | Levels 1–3 plus targeted 19 and 20 | 25 is scan failure. 31 is download failure. Its property ordering changed between template versions, so only named download fields are interpreted. Preserve 19 and 20 outcome support when present |
| Networking · Microsoft-Windows-WLAN-AutoConfig/Operational | 8001, 8002, 8003, 11001, 11002 | Require the WLAN-AutoConfig provider. Compare the same network, adapter and stage within 30 minutes. A disconnect stays context |
| Networking · System | DNS-Client 1014 and TCPIP, NDIS or Netwtw family warnings | Timeout evidence and driver observations. A nearby connectivity-related update failure may warrant a DNS check. The linking window is two minutes |
| System · System | Levels 1–3 plus explicit service and restart history | Includes resource exhaustion, storage and device observations, WHEA errors, unexpected shutdown and bug check evidence. DistributedCOM 10016 is low-priority background |
| System · System service history | Service Control Manager 7000, 7001, 7009, 7011, 7022, 7023, 7024, 7031, 7032, 7034, 7036, 7040, 7045 | Separate failures from transitions and configuration changes. For 7009 and 7011 the service is in param2. For 7032 use param3 |
| System · System restart history | User32 1074, EventLog 6005, 6006, 6008, Kernel-General 12, 13 and Kernel-Power 41 | Separate restart requests and lifecycle context from incomplete shutdowns. Several records can describe one incident |
| System · Setup | Levels 1–3 plus Microsoft-Windows-Servicing 1–4 | Read the package `identifier`. 3 reports a failed change and 4 a historical restart request. A nearby package event alone cannot establish update identity |
| System · Microsoft-Windows-Kernel-PnP/Configuration | Kernel-PnP 400, 403, 410, 411, 412, 420, 430, 442 | Keep available instance ID, driver, version, provider and problem fields. Link warnings with nearby configuration records by instance identity. 403 and 412 can indicate restart requirements at the event time |

For independent current readings see [device health](native-health.md), [performance sampling](performance-0.9.1.md) and [network and registration checks](network-0.9.1.md). The event queries have a 200-record cap per source. Coverage separately identifies a completed read with zero matches, capped and partial data, access problems, timeouts and interruptions. Consult coverage before treating a missing record as evidence. A broad log query that returned no matching events cannot establish that the provider itself was installed.

## Crash, hang and recovery rules

- Compare executable basenames, faulting module and exception across app failures. Keep application and module versions in evidence. Show bounded counts by version and compare the latest app version with the preceding run only when the same finding, mode and named device match. An observed version difference cannot date an installation. A shared module alone cannot identify the original fault.
- Recognize APPCRASH, BEX and BEX64 report signatures and AppHangB1 and AppHangXProcB1 hang signatures. The WER field layout is a heuristic. Match by application and report family within five minutes. Contradictory versions, report identifiers, modules or exception codes prevent a signature match. A shared activity or other timing link has its own reason. Reports never add confirmed crashes or hangs. Hang types are grouped separately.
- Compare recent successful installer or update events and current CPU, memory and disk readings with the reported workload. Time proximity is a lead. Correlation stops at 100 links per run. The guided report check targets an executable basename and the registration check reads bounded machine-wide metadata. Registered paths are never opened. WER event metadata provides reliability context without collecting dumps or enumerating report folders. The review did not add Reliability Monitor history or full crash analysis.
- Separate scans, downloads, installations and servicing. Installation recovery requires a later 19 within seven days of a 20 and within the collected window. Normalize braces, casing and numeric revision padding. When either update ID exists, both must match. Only two absent IDs allow an exact normalized title fallback. A revision present on just one side prevents recovery. Two absent revisions permit a limited historical match with a warning. The guided comparison requires a known numeric revision. A subsequent matching failure supersedes an earlier success even if the error code changes.
- Verify the latest matching revision in Update history. Compare restart indicators, destination volume space and service state for Windows Update, BITS, Update Orchestrator and Windows Modules Installer when available. An idle on-demand service can be stopped. A previous request to restart cannot establish the current reboot state. None of these checks reset an update cache or modify servicing.
- Allow service recovery only after a matching 7036 within 30 minutes. Named `CurrentState`, `ServiceState` or `State` values take precedence. A named numeric 4 corresponds to [SERVICE_RUNNING](https://learn.microsoft.com/en-us/windows/win32/api/winsvc/ns-winsvc-service_status). Whole-value `running` and `SERVICE_RUNNING` are accepted. The inspected 7036 template supplies param1 and localized param2 plus binary data. Arbitrary binary state encodings and translated text remain uninterpreted. A running snapshot alone cannot prove a historical transition. Verify the affected workflow independently.

## Hardware evidence

[Kernel-Power 41](https://learn.microsoft.com/en-us/troubleshoot/windows-client/performance/event-id-41-restart) and EventLog 6008 indicate an unclean shutdown. A missing or zero stop code leaves the cause open. System WER-SystemErrorReporting or BugCheck 1001 can supply a separate stop code. Application WER 1001 is an independent record family.

Use explicit [WHEA severity](https://learn.microsoft.com/en-us/windows-hardware/drivers/ddi/ntddk/ne-ntddk-_whea_error_severity) when present. The inspected System WHEA-Logger templates identify fatal records at 1, 16, 18, 20, 22, 24, 26, 29, 40, 42, 44, 46 and 48 and corrected records at 2, 17, 19, 21, 23, 25, 27, 28, 41, 43, 45, 47 and 49. Unsupported or contradictory severity stays generic. An explicit fatal record warrants escalation. The provider name or Windows event level alone cannot identify a defective part.

[Storage event guidance](https://learn.microsoft.com/en-us/troubleshoot/windows-server/backup-and-storage/troubleshoot-data-corruption-and-disk-errors) distinguishes supported controller 129 resets, disk 153 retries, disk 157 unexpected removal and NTFS 55 or 98 integrity warnings. Verify the device identity, current backup status and supported vendor health readings. Missing counters, ambiguous drive identity and partial health reads limit any conclusion about degradation. Battery and wear thresholds remain those of the existing health analysis.

## Offline code references

[The local catalog](../lib/diagnostic-codes.mjs) returns the code family, normalized code, symbol, meaning and reference for recognized cases only. The raw record remains available. No web lookup occurs during analysis. A reference opens only through the existing Microsoft documentation allowlist. A denied update operation describes that operation and cannot by itself establish a permission failure in EventTrail.

| Evidence family | Supported codes and source |
|---|---|
| Application exceptions | [Access violation 0xC0000005 and heap corruption 0xC0000374](https://learn.microsoft.com/en-us/troubleshoot/windows-server/performance/troubleshoot-application-service-crashing-behavior) |
| Windows Update | [0x80240016, 0x80240017, 0x80240022, 0x80242014 and 0x8024402C](https://learn.microsoft.com/en-us/windows/deployment/update/windows-update-error-reference) |
| Servicing and common errors | [0x80070005, 0x800F081F and 0x80072EE2](https://learn.microsoft.com/en-us/troubleshoot/windows-client/installing-updates-features-roles/common-windows-update-errors) and [0x80070070](https://learn.microsoft.com/en-us/troubleshoot/windows-server/installing-updates-features-roles/troubleshoot-windows-update-error-0x80070070) |
| Connection errors | [0x80072EE7 and 0x80072EFD](https://learn.microsoft.com/en-us/troubleshoot/azure/virtual-machines/windows/troubleshoot-windows-update-network-proxy-azure-vm) |
| Stop codes | [0x9F](https://learn.microsoft.com/en-us/windows-hardware/drivers/debugger/bug-check-0x9f--driver-power-state-failure), [0x124](https://learn.microsoft.com/en-us/windows-hardware/drivers/debugger/bug-check-0x124---whea-uncorrectable-error), [0x1A](https://learn.microsoft.com/en-us/windows-hardware/drivers/debugger/bug-check-0x1a--memory-management) and [0xD1](https://learn.microsoft.com/en-us/windows-hardware/drivers/debugger/bug-check-0xd1--driver-irql-not-less-or-equal) |

## Limits and verification

Named XML fields are preferred. Ordered properties or English text can still supply missing application names, module names, exception codes, installer product names and update codes. Localized messages, truncated data, omitted report fields, changed templates and same-name executables can reduce precision. A source error can leave an otherwise useful record incomplete. Unknown code meanings remain unspecified. Stored sessions keep their original findings. Refined grouping for hang types, hardware severity, shutdown codes and title-only updates may change comparison IDs across versions.

See the [controlled scenario matrix](scenarios-0.9.1.md) and [accuracy tests](../test/accuracy.test.mjs). Live translated provider behavior, real installer and service transitions, actual hardware errors and full packaged operation under restricted Windows accounts still require representative machines or disposable VMs. Avoid inducing failure on the development host.
