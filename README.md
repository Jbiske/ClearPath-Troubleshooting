# EventTrail Desktop 0.9.1

**Advanced Diagnostics & Guided Troubleshooting**

EventTrail is a local Windows troubleshooting workbench. Start with a symptom, inspect related events and current measurements, record a diagnostic action, then compare another run. Findings distinguish what Windows reported from possible explanations and suggest a way to verify the outcome.

**Release status** — The Windows x64 packages are unsigned. The portable and unpacked apps launched on the development PC. Clean installation, upgrade and policy acceptance in an approved Windows VM remain release gates. See the [0.9.1 release record](docs/workbench-0.9.1.md) for completed checks and outstanding risks.

[![Guided check with synthetic memory evidence](docs/screenshots/0.9.1/guided.png)](docs/screenshots/0.9.1/guided.png)

## Run or install

Use a standard account on Windows x64. Electron and the self-contained investigation collector are bundled. The separate performance helper requires .NET Framework 4.8 or later. The application needs no PowerShell scripts or execution policy exceptions.

Choose one of the following from the repository root after building, or run the corresponding package from its download folder.

| Package | PowerShell command | Behavior |
| --- | --- | --- |
| Portable | `& .\release-desktop\EventTrail-0.9.1-Portable.exe` | Runs without an installation wizard. Saved cases and operational logs still use the Windows user profile. |
| Setup | `& .\release-desktop\EventTrail-0.9.1-Setup.exe` | Opens a per-user installer with a destination choice, Start menu entry and desktop shortcut. |

If Windows blocks a launch, keep the security controls in place. Record the exact error, time, filename and SHA-256 hash for the administrator reviewing the application. Consult [operational troubleshooting](docs/operations.md) if EventTrail cannot start its own logger. A generic launch error alone cannot identify the security product or policy responsible.

For a local checkout, `Start-EventTrail.cmd` tries the unpacked desktop build first and otherwise starts the installed development dependencies. The earlier `Start-Clearpath.cmd` forwards to it. Both the checkout launcher and the npm startup script clear editor-specific `ELECTRON_RUN_AS_NODE` for the app process only.

## First investigation

1. Open **Diagnostics** and choose **Run preflight** to check collector versions, current privileges, application storage and individual source permissions. A readable source can have zero matching events. A denied or timed-out source leaves a gap.
2. In **Overview**, choose **Quick Scan** for a general investigation, or **New Investigation** to choose a symptom and time window. **Investigate → Try a sample** opens illustrative evidence without starting a live investigation.
3. Under **Specific problem**, choose a profile or describe the symptom for keyword-based source suggestions. Use **Collection options** to change the selected modules. Choose a lookback of one hour, 24 hours, three days or seven days. A specific incident time covers up to 30 minutes on either side, ending no later than collection start.
4. Review **Findings** for the observation, supporting evidence, limitations and suggested next check. Open **Timeline** for the sequence of events or **Event Logs** to inspect messages, named fields and original XML. **Collection details** identifies incomplete sources. Cancellation preserves completed modules.
5. In **Guided troubleshooting**, select a targeted check for the finding and run it. Compare evidence and limitations. For resource samples, record whether the symptom occurred. Use **Case checks** to review earlier results. You can repeat one check without repeating the entire investigation.
6. Use **Case notes** to record actions, outcomes and verification. Click **Save** to retain the case on this computer. After trying a step, use **Check again** and **What changed** to compare observations. Resolution requires written technician verification. A quiet follow-up window alone cannot establish that a problem is fixed.

### Investigation profiles

| Profile | What to examine |
| --- | --- |
| General Windows diagnostics | Application, update, network and system events together with device snapshots |
| Slow computer | CPU and memory pressure, disk activity, startup entries and recent changes |
| Application crashes and freezing | Repeated crashes or hangs, faulting components, error reporting and current resources |
| Windows Update failures | Update identity, later attempts, servicing, current restart indicators and available space |
| Unexpected shutdowns and restarts | Restart history, bug checks, hardware, storage and driver evidence |
| Network and connectivity problems | DNS timeouts, wireless connection history, driver warnings and current network configuration |
| Hardware and storage reliability | Physical disks, fixed volumes, battery readings and device installation events |
| Service failures | Termination and recovery events, current state, direct dependencies and nearby application failures |

The slow computer, crash and update profiles also request selected current observations from the performance helper when System is selected. Historical Windows events and current measurements use different timestamps. The latter cannot reconstruct the conditions at a past incident. Ordinary investigations run locally. **Network diagnostics** can check a specific DNS name, TCP destination or configured IPv4 gateway after a separate confirmation. Choose only an authorized destination. See [network boundaries](docs/network-0.9.1.md). See [analysis and case rules](docs/analysis.md) for identity matching, deduplication and recovery windows.

## Workspaces

**Event Logs** searches the events already retained by the current investigation. Filter by date, level, provider, event ID, category or related finding. A record can match several source queries and still appear as a single event. Event proximity is a reason to investigate a relationship. It cannot prove causation.

**Performance** offers 5, 30 and 60 second samples of CPU, memory, commit, paging and disk activity with [interactive trend charts](docs/performance-0.9.1.md). It also collects process changes, uptime, restart indicators, system-drive capacity, startup entries, recent update outcomes, available storage health and a bounded estimate of current-user temporary files. Interpret the sample in light of the workload. A short burst does not establish persistent pressure. Save or repeat the check for comparison.

**Device Health** displays manufacturer, model, CPU, installed memory, graphics, Windows build, BIOS, boot time, fixed volumes, disks and battery information when available. Battery capacity retained is full charge divided by design capacity. Below 80% warrants review and below 60% warrants closer attention. An absent battery, unavailable firmware reading and denied provider are distinct states. A disk can report its own health while withholding detailed reliability counters. For incomplete coverage, review the individual fields before drawing conclusions.

**Diagnostics** shows EventTrail's own status, preflight results and searchable operational logs. Select **Show same operation** to trace a related error. Use **Preview support bundle** before exporting the redacted local JSON. The preview is limited to 256 KiB and expires in five minutes. See [operations and support](docs/operations.md) for error identifiers, redaction and retention.

**Saved Cases** searches saved investigations by case ID, device, notes or symptom, filters case status and lists saved performance checks. **Settings** controls the default lookback and light, dark or Windows appearance.

### Reviewed actions

Investigations are read-only. Performance can open Windows Startup Apps, Windows Update or Task Manager, or display a restart checklist. EventTrail does not disable startup entries, modify services, terminate user processes or schedule restarts.

**Review cleanup** requests a fresh preview of eligible `.tmp`, `.temp` and `.log` files beneath the current user's standard LocalAppData Temp directory. Creation, modification and access times must all be older than seven days. Protected files, reparse points, hard links, locked or unreadable files and other file types are excluded. The performance helper revalidates each file by handle and requires separate Windows confirmation. Changed files are skipped. Deleted file bytes and observed free-space changes are reported separately. Read the [performance safeguards](docs/performance.md) before using cleanup.

## Data and exports

The original Clearpath application identity and data directory remain in place for upgrades. On Windows the default profile is `%APPDATA%\Clearpath`.

| Local data | Retention |
| --- | --- |
| `investigations.json` | Up to ten saved cases and 24 MiB total. Each case can retain three previous detailed runs, 40 guided checks and 200 technician entries. |
| `performance.json` | Up to ten saved checks and 8 MiB total. Performance history remains separate. |
| `logs/` | Structured JSON Lines, up to seven UTC calendar days and 25 MiB total, with 2 MiB rotation. |

Legacy desktop `saved-scans.json` reports are imported in memory with explicit gaps in earlier evidence. Existing performance history and schema-v2 investigations remain readable. Saving writes atomically. When a size limit prevents saving, current evidence can still be exported.

**Share / export** opens a Markdown preview. The sharing summary omits raw event datasets and offers redaction for device and user names, paths, IP addresses, network names and technician entries. Review free text for personal details. The **Full evidence report** includes unredacted events, XML, prior runs, device configuration, selected network destinations, guided observations and notes. The separate diagnostics support bundle is for troubleshooting the application. No cloud upload, telemetry or external AI service is used.

## Collection and limits

The [guided check architecture and operation inventory](docs/adr-003-guided.md) extend the workbench without changing its two runtime boundaries. The [0.9.0 architecture decision](docs/adr-002-workbench.md) builds on the [original collection decision](docs/adr-001-collection.md). The sandboxed Electron renderer uses a restricted preload bridge. The main process validates the invoking frame and request, supplies fixed absolute paths and keeps the authoritative session and cleanup preview. No symptom text or arbitrary command reaches the helpers.

- `EventTrail.Collector.exe` is a self-contained .NET 10 process. The four investigation modules cover 15 historical selectors and eight current snapshots. System events and the five health snapshots run in independent child processes. The three network snapshots use local Windows data. The bounded Windows battery-report fallback is used only when firmware capacity is incomplete.
- `EventTrail.Performance.exe` and its `.exe.config` use .NET Framework 4.8. This helper owns performance sampling and the guarded cleanup protocol. No cleanup operation is available through the investigation command line.
- Protocol 1 checks module identity, expected sources, retained counts and snapshot timing. The runner limits each investigation child to 75 seconds and 24 MiB of output. Preflight uses shorter deadlines. Each event selector retains up to 200 newest matching events with a ten-second budget for System and 15 seconds elsewhere. Truncated fields and capped, unavailable or incomplete sources are identified.
- Coverage is selective. The app does not collect the Security log, crash dumps, browser history, arbitrary application logs or CBS/DISM traces. Provider availability and localization can change the interpretation of an event. A scan with few findings cannot certify the health of the computer.

See the [provider-aware source review](docs/accuracy-0.9.1.md), [16-scenario validation matrix](docs/scenarios-0.9.1.md), [logging threat model](docs/logging-0.9.1.md) and [native source inventory and migration checks](docs/native-health.md) for exact selectors, WMI classes, limits and permission behavior. The former PowerShell health provider is retained only under `test/fixtures/`.

## Build and verify

Use Windows x64, Node.js 24.16.0 and the .NET SDK pinned in `global.json` (10.0.403). The build resolves `EVENTTRAIL_DOTNET`, then `.tools\dotnet\dotnet.exe`, then `dotnet` on PATH. From the repository root in PowerShell run the following checks and builds.

```powershell
node scripts/check-source.mjs
npm.cmd ci
npm.cmd test
npm.cmd run test:ui
npm.cmd run build
npm.cmd run test:operations
npm.cmd run smoke:bundle
node scripts/check-network.mjs release-desktop/win-unpacked/resources/collector
node test/health-parity.mjs release-desktop/win-unpacked/resources/collector/EventTrail.Collector.exe
```

The explicit network smoke test uses one temporary IPv4 loopback listener. The source gate rejects conflict markers, invalid JavaScript, malformed JSON and duplicate JSON members. The build restores locked dependencies, compiles both collectors, then produces the portable and per-user NSIS executables in `release-desktop`. It does not publish them. The bundle check compares the archive and three collector resources in both packages, validates the helper protocols and exercises archive startup with an isolated Electron profile. The operations check uses real development helpers with a temporary profile and an automated save destination.

For development, `npm.cmd start` builds both helpers and opens Electron. Use `npm.cmd run build:collector` to stage only the helpers. On a Windows computer where live diagnostic reads are authorized, the following checks exercise source coverage, cancellation, the packaged helpers and live preflight.

```powershell
npm.cmd run test:collector
npm.cmd run test:collector -- --bundled
node scripts/check-guided.mjs
npm.cmd run test:operations -- --live
```

The live collector test requires a non-elevated token and verifies unchanged policy scopes. Development fixtures may use Windows PowerShell under existing policy. If a test is blocked, preserve that restriction and record the missing validation.

See the [architecture diagram](docs/adr-003-guided.md), [screenshots and build evidence](docs/workbench-0.9.1.md), [changed paths](docs/changes-0.9.1.md) and [machine-readable test record](docs/validation-0.9.1.json). Consult the [0.9.0 build and release evidence](docs/workbench-0.9.md), [implementation plan](docs/workbench-plan.md), [December merge audit](docs/merge-audit.md), [0.8.1 stabilization record](docs/stabilization.md) and [historical Windows validation](docs/windows-validation.md) for scope and reproducibility.

## Primary references

- [Microsoft EventLogReader API](https://learn.microsoft.com/dotnet/api/System.Diagnostics.Eventing.Reader.EventLogReader)
- [Microsoft self-contained single-file .NET deployment](https://learn.microsoft.com/en-us/dotnet/core/deploying/single-file/)
- [Microsoft application crash investigation](https://learn.microsoft.com/en-us/troubleshoot/windows-server/performance/troubleshoot-application-service-crashing-behavior)
- [Microsoft Windows Installer error codes](https://learn.microsoft.com/en-us/windows/win32/msi/error-codes)
- [Microsoft Windows Update troubleshooting](https://support.microsoft.com/en-us/windows/troubleshoot-problems-updating-windows-188c2b0f-10a7-d72f-65b8-32d177eb136c)
- [Microsoft wireless connectivity troubleshooting](https://learn.microsoft.com/en-us/troubleshoot/windows-client/networking/wireless-network-connectivity-issues-troubleshooting)
- [Microsoft Kernel-Power 41 interpretation](https://learn.microsoft.com/en-us/troubleshoot/windows-client/performance/event-id-41-restart)
- [Microsoft expected DCOM 10016 events](https://learn.microsoft.com/en-us/troubleshoot/windows-client/application-management/event-10016-logged-when-accessing-dcom)
- [Electron security guidance](https://www.electronjs.org/docs/latest/tutorial/security)
