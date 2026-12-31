# EventTrail 0.9.1 performance sampling

## Running a check

In **Performance**, choose Quick, Standard or Extended, then **Run Performance Check**. Reproduce the reported symptom during the timed observation when safe. The progress message counts the requested intervals. Collection also includes preparation, startup entries and other checks. The displayed sampling duration excludes these additional steps. Collection time marks when the full check finished.

Choose a trend and move the slider with the mouse or arrow keys. Each position corresponds to a recorded interval. The selected point includes its local time. The memory view also shows available GiB. The commit view shows committed GiB and the system limit. A gap means the value is missing. The latest column refers to the last interval, even when its value is unavailable. Average and peak use only valid readings.

Select whether the symptom occurred. **Save** persists that answer with the current check. **Check Again** retains the previous answer and starts a new observation with the answer set to Unknown. Compare similar workloads and power conditions. The selected symptom timing is technician input. No automatic rule marks the case resolved.

## Limits and permissions

| Preset | Target sampling period | Requested intervals | Default helper deadline |
| --- | --- | --- | --- |
| Quick | 5 seconds | 5 | 60 seconds |
| Standard | 30 seconds | 30 | 80 seconds |
| Extended | 60 seconds | 60 | 110 seconds |

One second between reads provides a common interval for CPU-time deltas and formatted Windows counters. Priming the counters before the timed loop avoids treating a first uninitialized rate as a measurement. Reading system counters once per second keeps the maximum at 60 intervals. Process enumeration runs only before and after the loop. The collector records elapsed time with a monotonic stopwatch and records UTC timestamps for individual intervals. Counter reads and host scheduling add some time. The chart spaces the intervals evenly.

The as-invoker .NET Framework 4.8 helper accepts protocol 1 `performance.collect` and an optional `preset` of `quick`, `standard` or `extended`. Omitting it selects Quick. There is no free-form duration, interval, executable, process target or counter selection. Main-process validation and the helper independently reject unexpected arguments. The protocol keeps the existing evidence schema version with additional fields. New responses must match the selected preset and have aligned CPU, memory and disk rows. Previously saved four-reading observations remain readable without any inferred memory history.

On cancellation the collector stops waiting for the next interval, skips subsequent source checks when possible and returns completed intervals. The parent permits 2.5 seconds for cooperative shutdown before terminating a stuck helper. A forced stop may lose in-flight readings. Output is limited to 8 MiB. Concurrent performance operations are rejected. There is no background timer or automatic resampling. Preflight has its own shorter deadline for a Quick check.

The Slow computer and Application crashes profiles retain selected Quick observations when System is included. The Updates profile keeps capacity and restart information from the same helper. General investigations have no implicit sampling. A technician can run a separate, explicitly selected performance check. A profile never receives a cleanup manifest.

## Source inventory

| Observation | Source and interpretation | Important limits |
| --- | --- | --- |
| Machine CPU | GetSystemTimes deltas. Utilization excludes idle time from the combined kernel and user deltas. | Unsupported on multiple active processor groups. Missing or invalid deltas stay unknown. |
| Physical memory | GlobalMemoryStatusEx provides total and available bytes. Use equals 100 × (total − available) / total. | High use can reflect caching and ordinary workload. |
| Commit | K32GetPerformanceInfo returns system commit and limit in pages. Multiply both by the reported page size before computing utilization. | This is a system constraint. It cannot establish an individual process allocation or a leak. |
| Paging | Memory / Pages per second. | Any positive interval is counted as activity. Repeated activity may include ordinary file I/O. |
| Disk activity | LogicalDisk / % Idle Time for the system drive, subtracted from 100. | Out-of-range results are gaps. Free disk capacity is a separate measurement. |
| Disk queue | LogicalDisk / Avg. Disk Queue Length for the same drive. | Hardware and workload affect queue interpretation. Queue and activity can fail independently. |
| Process CPU | Delta in process CPU time divided by elapsed time and total active logical processors. | The two snapshots bracket the sample and can include setup overhead. Exited processes and reused PIDs cannot be compared. |
| Working sets | Final working set and signed byte change over the same pair of snapshots. | Shared pages can appear in several working sets. Brief peaks between snapshots may be missed. |
| Startup | Run entry names in the 32-bit and 64-bit user and machine views, recognized StartupApproved states, current-user and shared Startup folder names. | Up to 100 entries per location. No command lines, shortcut targets or startup impact estimates. |

Microsoft defines the commit fields and page size in [PERFORMANCE_INFORMATION](https://learn.microsoft.com/en-us/windows/win32/api/psapi/ns-psapi-performance_information) and describes the source in [GetPerformanceInfo](https://learn.microsoft.com/en-us/windows/win32/api/psapi/nf-psapi-getperformanceinfo).

The process collector inspects up to 1,024 entries per snapshot. It joins the PID with the process creation time and keeps up to five leaders each for normalized CPU, final working set and absolute change in working set. A signed change preserves the direction. Unreadable processes are skipped and counted. Permission failures and caps qualify the corresponding coverage. No elevation is requested. Localized, restricted or disabled Windows counters can leave incomplete series. The application never modifies the counters or Windows policy.

See [the performance safeguards](performance.md) for existing uptime, update, restart, storage health, capacity and Temp checks. Only a separately reviewed and confirmed cleanup can delete eligible files. Sampling cannot terminate processes, change startup configuration, schedule restarts or install updates.

## Interpreting pressure

A sustained reading requires a complete, uncancelled series with at least three valid samples and at least 80% of the intended intervals strictly above the screening value. One peak remains visible even if the sustained rule fails. Partial series can support further checking but cannot establish sustained pressure. The distinction applies independently to each metric.

- CPU over 85% warrants investigation when sustained. If a listed process accounts for at least half the mean machine load, compare it with the active workload and symptom timing.
- Physical use over 85% warrants review. Investigate potential pressure when physical use coincides with commit above 90% or recurring paging for at least 80% of the full sample. Paging by itself cannot establish pressure.
- System-drive busy time over 90% warrants review. Investigation of contention requires a queue above one request in the same high-busy intervals for at least 80% of the full sample.
- Capacity under 10% free is an independent storage concern.

These are screening thresholds. A high percentage or a normal follow-up does not establish causation or prove a repair. A provider gap, background activity, subsecond spike or symptom outside the measured interval can change the conclusion.

## Validation record

On a non-elevated Windows 11 Home build 26300 session with Node 24.16.0 and .NET SDK 10.0.403, the locked Release build of the x64 helper succeeded without warnings. The native test executable passed 22 isolated assertions. The following observations came from the development helper through the real runner, without imposing an artificial load or performing cleanup on the device.

| Run | Measured sampling duration | CPU, physical memory, commit, paging and queue | Valid disk busy intervals | Working-set changes |
| --- | --- | --- | --- | --- |
| Quick | 5.032 s | 5 each | 5 / 5 | 5 |
| Standard | 30.237 s | 30 each | 29 / 30 | 5 |
| Extended | 60.542 s | 60 each | 57 / 60 | 5 |
| Extended cancelled during sampling | 1.081 s | 1 each | 1 / 60 | No final snapshot |
| Extended cancelled during preparation | 0 s | 0 each | 0 / 60 | No final snapshot |

The longer observations returned some idle-time counter values above 100%. They were recorded as unavailable with an explicit counter error. The independent queue series remained usable. All four tested invalid preset types or values were rejected by the helper. Exact timings, process counts and provider coverage vary by machine.

The focused Node suite passed 51 tests across performance, profile and operations files. Native tests were run separately. To repeat these checks from the repository root with the local SDK, run the following PowerShell commands.

```powershell
node --test --test-skip-pattern='^native' test/performance.test.mjs test/performance-trends.test.mjs test/profile-analysis.test.mjs test/operations.test.mjs
.tools/dotnet/dotnet.exe build collector/performance/EventTrail.Performance.csproj -c Release -o .tools/perf091 --nologo -p:Version=0.9.1 -p:RestoreLockedMode=true -p:IncludeSourceRevisionInInformationalVersion=false
.tools/dotnet/dotnet.exe build collector/performance/EventTrail.Performance.csproj -c Release -o .tools/perf091-tests -p:NativeTests=true --nologo -p:Version=0.9.1 -p:RestoreLockedMode=true -p:IncludeSourceRevisionInInformationalVersion=false
.tools/perf091-tests/EventTrail.Performance.Tests.exe
```

A bounded read-only replay can verify real preset lengths without printing local device or process details.

```powershell
@'
import path from 'node:path';
import { runNative } from './lib/native-runner.mjs';
import { performanceTrends } from './lib/performance-analysis.mjs';
const exe=path.resolve('.tools/perf091/EventTrail.Performance.exe');
for (const preset of ['quick', 'standard', 'extended']) {
  const data=await runNative(exe,{operation:'performance.collect',preset});
  const counts=Object.fromEntries(Object.entries(performanceTrends(data)).map(([k,v])=>[k,v.count]));
  console.log({preset,sampledMs:data.sampledMs,counts});
}
'@ | node --input-type=module
```

The automated pressure, CPU saturation, disk contention and missing-source scenarios use deterministic fixtures. Reproducing actual resource exhaustion, restrictive policies, localized providers and multi-group behavior requires designated test systems or approved disposable VMs. These checks do not establish overhead under stress or production diagnostic accuracy.
