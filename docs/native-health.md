# Native device health in EventTrail 0.9.0

This updates the health path in [ADR 001](adr-001-collection.md). Protocol 1 keeps the same envelope, PascalCase hardware fields, UTC snapshot timestamps and current-only semantics. The versioned x64 investigation executable now supplies all event and health sources. The Framework 4.8 performance executable retains its separate input and safety boundary. The desktop requires matching application and collector versions. The old script and mock providers remain under `test/` for parity checks only.

## Commands and trust boundary

- `EventTrail.Collector.exe --status` reads the current token, machine name, Windows edition ID and OS build with update revision when available. It returns those values plus `protocolVersion` and the three-part assembly version. The caller limits the response to 64 KiB and ten seconds. This is an offline metadata check. It says nothing about access to event logs or WMI providers.
- `EventTrail.Collector.exe --health` returns a system envelope with zero events, five snapshots and five separate coverage records. The caller launches this process alongside the independent `--module system --start-utc … --end-utc …` process. Either can fail without discarding evidence from the other. Both use absolute paths, no shell, a 75-second guard, a 24 MiB output limit and a shared cancellation signal. Diagnostic preflight can set a shorter deadline.
- `EventTrail.Collector.exe --self-test` includes synthetic normal and denied records in `healthFixtures` so the packaged binary can be tested without querying the device. No user data, query text or executable name can be passed to any of these options.

No application process invokes PowerShell for health collection, requests elevation, changes execution policy, starts or reconfigures services, or enables extra WMI privileges. The health reader uses fixed local queries with five-second deadlines. A timed-out call retains completed records. Each snapshot runs independently, and only completed data is merged into the result. Logging receives the command category, duration, exit result and a bounded error stream for classification. Raw diagnostics stay out of operational logs.

## Current evidence

| Snapshot | Read-only sources | Limits and interpretation |
| --- | --- | --- |
| Device inventory | Win32_ComputerSystem, Win32_OperatingSystem, Win32_BIOS, Win32_Processor, Win32_VideoController and Windows CurrentVersion | Manufacturer, model, memory, CPU, graphics, BIOS, edition, version, build and UTC boot time. Uptime can be derived at collection time. Missing fields preserve other readings. |
| Battery health | Win32_Battery and root/wmi BatteryStaticData, BatteryFullChargedCapacity and BatteryCycleCount | Join by unique instance names. Preserve relative units. Unknown, zero and sentinel capacities or cycle counts remain null. Capacity retained is full charge divided by design capacity. A confirmed empty battery query emits a not-present record. |
| Storage space | Win32_LogicalDisk filtered to fixed volumes | Size and free space in bytes. Zero free space remains zero. |
| Storage health | root/Microsoft/Windows/Storage MSFT_PhysicalDisk and MSFT_StorageReliabilityCounter | Join counters by unambiguous device ID. The provider's disk status is distinct from counter availability. Preserve model, medium, bus, capacity, operational state, wear, temperature, power-on hours and uncorrected errors where available. Never fill absent counters with zero. |
| Service status | Win32_Service and Win32_DependentService | Display and service names, state, start mode and direct dependency names. The snapshot excludes process paths and service account names. DependenciesComplete flags incomplete association reads. A current state cannot establish a historical service state. |

The first four snapshots retain up to 256 rows each. Service status allows 1,024 services and reads up to 4,096 associations. Capped results are partial. Coverage uses `read`, `partial` and `unavailable`. The additional snapshot state identifies `collected`, `not-applicable`, `partial` or the typed failure. A failed presence check cannot produce an absent-battery record.

When firmware cannot supply capacity, the only external utility is the fixed system executable `powercfg.exe /batteryreport /xml /duration 7 /output <unique temporary file>`. It has a ten-second deadline. The collector reads at most 8 MiB of XML, prohibits DTDs and external resolution, derives a stable report identity without emitting the raw serial number, and removes its own file and directory on normal exit or handled error. Forced termination during a fallback can prevent cleanup. Firmware and report identities differ. Check the source before interpreting apparent replacement across versions.

| Error code | Meaning |
| --- | --- |
| `permission-denied` | Explicit native access denial or missing privilege. Retained fields remain available. |
| `collector-blocked` | Windows reported a recognized security block. A generic failure alone does not establish a policy restriction. |
| `snapshot-unsupported` | Windows returned no usable reading or did not support the provider class. |
| `snapshot-unavailable` / `snapshot-incomplete` | A provider could not be read. Incomplete indicates other evidence survived. |
| `snapshot-timeout` | An individual provider exceeded its deadline. The caller reports a separate module timeout if an entire process stalls. |
| `snapshot-failed` | An unexpected error interrupted the source. |

## Historical evidence

Each event source reads the requested inclusive UTC window in reverse order, with a 200-match limit and explicit cap reporting. The investigation has 23 named sources including current snapshots, before any performance readings selected by a profile. A record can match more than one selector. Coverage counts describe reads before analysis deduplication.

| Module | Historical channels and selectors | Current snapshots |
| --- | --- | --- |
| Applications | Application levels 1–3, Windows Error Reporting 1001, MsiInstaller 1033 / 11707 / 11708 | None |
| Windows Update | System WindowsUpdateClient 19 / 20 / 21 / 25 / 31, operational levels 1–3, operational outcomes 19 / 20 | None |
| Networking | WLAN AutoConfig 8001 / 8002 / 8003 / 11001 / 11002, DNS Client 1014, TCPIP / NDIS / Netwtw* warnings and errors | Adapters, IP configuration and profiles |
| System | System and Setup levels 1–3, plus the four selectors below | All five health snapshots |

| Additional system source | Channel and provider | Event IDs |
| --- | --- | --- |
| Service history | System, Service Control Manager | 7000, 7001, 7009, 7011, 7022, 7023, 7024, 7031, 7032, 7034, 7036, 7040, 7045 |
| Restart history | System, User32 / EventLog / Kernel-General / Kernel-Power | 12, 13, 41, 1074, 6005, 6006, 6008 |
| Servicing outcomes | Setup, Microsoft-Windows-Servicing | 1, 2, 3, 4 |
| Device installation | Microsoft-Windows-Kernel-PnP/Configuration, Microsoft-Windows-Kernel-PnP | 400, 403, 410, 411, 412, 420, 430, 442 |

System reads have a ten-second budget per selector. The other modules retain 15 seconds per event selector. A restart, an installation and a service state transition are context. Their proximity to a failure does not establish its cause.

## Reproduce the checks

Run from the repository root on Windows x64 with the pinned SDK and dependencies installed.

```powershell
npm.cmd run build:collector
node --test test/native-runner.test.mjs test/health.test.mjs
node test/health-parity.mjs artifacts/collector/win-x64/EventTrail.Collector.exe
npm.cmd run test:collector
```

The parity comparison uses the frozen mock provider under the caller's existing PowerShell policy. The live validation script requires a non-elevated token, runs a separate test child under Restricted policy and compares all five policy scopes before and after. It prints counts only. To verify the built package, run `node scripts/check-collector.mjs --bundled` after building it.

## Local measurements on 2026-12-29 and 2026-12-30

- Published 0.9.0 to an isolated staging directory using the repository SDK and locked dependencies. The non-elevated status probe returned protocol 1, version 0.9.0 and nonempty Windows metadata. All 13 native self-test groups and 27 targeted JavaScript tests passed.
- Compared 72 legacy detail fields across two deterministic scenarios covering four original snapshots, missing graphics, a denied BIOS and battery, reversed battery order, relative capacities, zero free space and absent reliability counters. Error details now include provider context. A zero cycle count still becomes null and now makes the battery snapshot explicitly partial.
- Compared live native and former script readings before moving the script into tests. Twenty-nine stable fields agreed. The former provider fell back to a battery report after a WMI failure. Native WMI supplied matching battery measurements directly, so battery identity, display name and source differed. Both paths retained the physical disk and reported counter access denial. Native coverage preserved `0x80041003`. The service query returned 288 services.
- After adding the device installation selector, the isolated four-module check retained 248 events over its 24-hour window. The six system event sources and five current snapshots returned ten complete reads and one partial read. All five health sources ran under the Restricted test child. Cancellation stopped the network and health children, and policy scopes were unchanged. Counts are host and time dependent.

A controlled Windows VM is still needed to verify clean installation, enterprise application-control restrictions, unavailable provider namespaces and host-level timeouts. Physical systems or representative hardware labs are needed for multiple batteries, unsupported controllers, actual report fallback during interruption, and devices with no battery. Deterministic fixtures cover key error branches but cannot validate every firmware implementation.
