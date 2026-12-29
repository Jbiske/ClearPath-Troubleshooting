# EventTrail Desktop - 0.8.1

EventTrail runs local Windows investigations, shows device health, and samples performance. Start with a general check or describe a specific problem, inspect the evidence and compare follow-up readings. See the [merge audit](docs/merge-audit.md), [collection decision](docs/adr-001-collection.md) and [stabilization results](docs/stabilization.md).

## Run it

- `release-desktop/EventTrail-0.8.1-Portable.exe`: Windows x64 executable; no installation required.
- `release-desktop/EventTrail-0.8.1-Setup.exe`: per-user installer with shortcuts.
- `Start-EventTrail.cmd`: opens the unpacked desktop build when available, otherwise the development app. The earlier `Start-Clearpath.cmd` forwards to it.

Use a standard account on Windows x64. Electron and the investigation runtime are bundled. Performance requires .NET Framework 4.8 or later. Device health uses a fixed Windows PowerShell script under the existing policy. If it is blocked, event and networking collection still run and missing sources stay visible. Applications are unsigned. EventTrail does not request elevation or change execution policy.

## Performance: why is this PC slow?

Open **Performance**, then **Run Performance Check**. The native C# collector observes CPU and disk activity over four one-second intervals, then reads memory, kernel uptime, restart indicators, system-drive capacity, startup entries, recent update outcomes, supported storage health and a bounded current-user Temp estimate. Progress and cancellation are available. Findings use Healthy, Attention recommended, Needs investigation and Unavailable. Healthy is scoped to an observed component reading; it never certifies the PC. Priority findings appear first, with other checked areas expandable.

Use **Review cleanup** for a fresh list of eligible files. Only `.tmp`, `.temp` and `.log` files beneath the current user's standard LocalAppData/Temp root are allowlisted. Creation, modification and access times must all be older than seven days. Protected attributes, reparse points, hard links, locked or unreadable files, scripts, executables, documents and other types are excluded. Every file is revalidated by identity, timestamps, size, path and attributes before handle-based deletion. A separate Windows confirmation is required. Changed files are skipped. Downloads, Documents, browser profiles and Windows directories are never cleanup roots. Verified deleted file bytes and observed volume free-space change are reported separately because concurrent activity affects actual space reclaimed.

Approved actions open **Startup Apps**, **Windows Update**, or **Task Manager**, or display a restart checklist. EventTrail never disables startup entries, terminates processes, runs supplied scripts or performs/schedules a restart. No elevation is requested.

Use **Check Again** to retain up to three previous observations and compare readings under potentially different workload/power conditions. Save retains measurements and up to 100 action outcomes in a separate atomic history, `%APPDATA%/Clearpath/performance.json` (10 checks / 8 MB), displayed under **Saved**. Existing investigations remain in their original file and schema. **Share / export** reuses the review/redaction controls for performance reports. Process command lines and startup command values are not collected.

See the [performance design, rules and validation](docs/performance.md) for the .NET Framework helper and its cleanup safeguards.

## Investigation workflow

1. **General check** is selected when the app opens. Click **Scan this PC** to check all four sources over the last 24 hours without entering a description. Choose a different lookback if needed. **Collection options** contains optional source overrides.
2. For a focused investigation, choose the visible **Specific problem** card, describe the issue, and optionally select a local problem time. Specific-time collection covers 30 minutes either side, ending no later than collection start. Keyword matching suggests sources and explains why; an unmatched description selects three exploratory sources without asserting a diagnosis. Switching back to General check restores all sources and ignores the specific description and incident time.
3. Click **Scan this PC** or **Investigate problem**. Real source progress appears. **Cancel** stops the active collector process and further modules; evidence from completed modules remains available. Closing the app cancels collection too.
4. Results lead with one next check and up to three supporting findings. **Findings** shows concise grouped issues; **Timeline** orders failures and successes around the reported problem time. Background events are optional. Readable symptom fields precede expandable original evidence, XML, and configuration details. Limited coverage stays visible above the collapsed **Collection details**.
5. Mark findings reviewed or steps tried, then **Save** to retain evidence and notes. The save indicator tracks changes; replacing unsaved work offers save, continue without saving, or keep editing. Closing with unsaved work offers keep editing or discard and close. **Saved** opens previous investigations.
6. **Check again** collects a fresh lookback ending now, retains up to three complete independent earlier runs, and opens **What changed**. Comparisons distinguish new, recurring, and not-observed finding groups, including shared historical event counts and differences in source coverage/window duration. Not observed never means fixed. A historical incident is intentionally not reused for the fresh check. Sample investigations rerun with sample evidence only.
7. **Share / export** opens a preview. The sharing summary omits raw logs and offers default redaction for device/user names, paths, IPs, and network names. Review the best-effort preview. **Full evidence report** is explicitly unredacted and includes current and retained earlier evidence. Both use the native Save As dialog.

General check and Specific problem are always visible at the top of the form. New investigation resets to the default general check. No findings does not certify device health. **Try a sample** explicitly loads illustrative data; startup does not simulate a scan.

## Window and hardware appearance

The Windows title bar is integrated into the app header, with native minimize, maximize, close, resizing and snap controls. The header and caption buttons follow light, dark and system appearance, with a reserved control area and a draggable header/brand. Health summary cards, panels and individual hardware readings have matching vector icons. Supported manufacturers have local text badges; unknown manufacturers use a laptop icon. All artwork is bundled locally.

## Device health and what changed

Open **Device health** after a general scan, or use **Scan this PC** from the empty dashboard. Health is collected with the System source; focused scans can select System under Collection options. **Refresh health** runs a fresh general check and retains the current investigation as its baseline. Save from either view to preserve readings. Appearance is selected in the sidebar and remembered on this PC.

Battery capacity retained is full-charge capacity divided by design capacity, separate from current charge. Below 80% is flagged for review and below 60% for closer attention. Multiple batteries remain separate; absent batteries and missing readings are explicitly labeled. If battery firmware WMI is incomplete, a Windows battery report is generated in a unique temporary XML file, parsed, then removed. The report process has a ten-second limit. Storage status comes from Windows; detailed counters can require permissions or be unsupported. No elevation is requested. Measurements describe collection time, including when the event window targets an earlier incident.

**What changed** compares the latest run with the immediately preceding retained run on the same identified device: hardware specifications, BIOS/Windows build (including revision), battery capacity, drive observations, free space, network drivers, IP, gateway and DNS configuration. Source failures and missing values are availability differences, not asserted hardware removal. Item/array ordering and transient sensor values do not produce differences. Battery changes under one percentage point and free-space changes under 1 GB are omitted. Measurements can fluctuate; no change establishes the cause of a problem. Older investigations remain readable with unavailable health values until new scans provide a baseline.

**Try a sample** includes illustrative health data. Its first repeat demonstrates BIOS, Windows build, driver, DNS and free-space changes. **Check sample again** never reads this PC. Full evidence exports include hardware snapshots and differences; sharing summaries continue to omit raw snapshots.

## Collectors and analysis

| Module | Read-only sources |
| --- | --- |
| Applications | Application Critical/Error/Warning events; Windows Error Reporting 1001; Windows Installer 1033, 11707, 11708 including outcomes |
| Windows Update | WindowsUpdateClient System events 19, 20, 21, 25, 31; operational warnings/errors; operational installation success/failure 19/20 |
| Networking | WLAN operational connection/association/disconnection events 8001, 8002, 8003, 11001, 11002; System DNS timeout 1014; selected TCPIP/NDIS/Netwtw driver warnings; current adapters, IP/DNS configuration, and connection profiles |
| System & device health | System and Setup events; hardware/OS/BIOS inventory; battery capacity and cycles; fixed-volume free space; physical-disk health and available reliability counters |

Collection uses an absolute UTC window anchored at scan start, fixed Windows Event Log queries, and validated module/time arguments. The C# helper uses `EventLogReader` for events and .NET network APIs or direct local WMI/CIM reads for configuration snapshots. It does not invoke PowerShell, and the problem description is never passed to the helper. No active connectivity probes, cache deletion, downloads, configuration changes, or repairs run.

Recurring symptoms group by category, provider, event ID, component identity, failure type, and relevant signature fields such as faulting module, exception, update revision, error, or wireless reason code. Process IDs, offsets, message text, and app versions do not fragment otherwise matching crashes. Missing app/update/network identities remain separate. XML named fields are preferred; known provider properties and limited English message fallbacks support older evidence. Original fields remain available.

Matching later installer/update/wireless successes are retained beside failures. Matching requires component identity and failure stage; differing update GUIDs/revisions, wireless adapters/networks, and earlier successes cannot establish recovery. Wireless recovery is bounded to 30 minutes; installer recovery to 24 hours; update recovery to 7 days within the collected window. Another later failure of the same component is considered even if its error signature changes. A successful attempt does not prove the reported problem is fixed.

Installer outcome codes 0, 1641, and 3010 are success states; restart-related outcomes retain that qualification in structured evidence. Missing or unreadable installer status is context, not an asserted failure. See the [Microsoft installer return-code definitions](https://learn.microsoft.com/en-us/windows/win32/msi/error-codes).

Time correlation links matching crash/report events or components within five minutes, shared nonempty activity IDs, and DNS timeouts near specific update connectivity errors within two minutes. Links retain event keys and explain their basis. They do not establish causation. Relevance labels express a description/category match; there are no confidence percentages or automatic root-cause claims.

## Session model and architecture

- `lib/modules.mjs`: collector descriptors, deterministic selection, request validation.
- `lib/investigation.mjs`: schema-v2 sessions, incident windows, notes, history, bounded nonrecursive detailed earlier runs.
- `lib/comparison.mjs`: finding comparisons, overlapping-event counts, source/window qualifications.
- `lib/health.mjs`: hardware readings, battery capacity, and identity-aware snapshot comparison.
- `public/health.js`: device dashboard and snapshot difference views.
- `collector/EventTrail.Collector.csproj` builds the self-contained .NET 10 investigation helper. `collector/performance/EventTrail.Performance.csproj` builds the .NET Framework 4.8 helper.
- `scripts/collectors/health.ps1` reads four device snapshots independently of event collection.
- `lib/collector-contract.mjs` defines protocol v1 and file paths. The investigation runner combines source coverage and the performance service guards actions, previews and cancellation.
- `lib/normalize.mjs`, `lib/correlate.mjs`, `lib/analysis.mjs`, `lib/explanations.mjs`: structured symptoms, deduplication, recovery, correlation, conservative summaries.
- `desktop/`: Electron main process and narrow preload bridge. The renderer has no Node or filesystem access; context isolation, sandboxing, CSP, permission denial, navigation restrictions, sender validation, and HTTPS Microsoft-reference allowlisting remain enabled.
- `public/`: local UI with system, light and dark appearance, event timelines, run comparison, readable evidence drawers, previewed sharing summaries and complete Markdown reports.

Sessions store problem description, absolute window, categories and selection reasons, device metadata, coverage, module progress, events, current snapshots, findings, correlations, summary, manual notes, activity, and prior-run counts. Main-process session records are authoritative; the UI cannot submit arbitrary reports for persistence.

Saving writes atomically to `%APPDATA%/Clearpath/investigations.json`, limited to ten sessions and 24 MB total. The original app identity and data directory are retained for compatibility with Clearpath. Legacy desktop `saved-scans.json` reports are imported in memory with explicit missing-success/XML limitations; the original file remains unchanged. Existing compact prior-run records stay identifiable as summary-only. Browser prototype storage is not imported. Notes are saved only when you click Save again. Clearing saved history requires confirmation; the current session remains in memory and becomes unsaved. Full exports include all retained events, raw XML/messages/properties, snapshots, source errors, correlations, limitations, notes, history, and detailed earlier runs. Sharing summaries intentionally omit this raw detail and provide reviewable redaction controls. No cloud upload, AI service, or telemetry is used.

## Limits

- This is selected diagnostic coverage, not every Windows log or cache. No Security log, browser history/cache, crash dumps, arbitrary app logs, verbose installer files, CBS/DISM logs, or WindowsUpdate ETL parsing yet. VPN and wired-network coverage is limited to the listed sources/snapshots.
- A source query returns at most 200 newest matching events. Reaching the cap is treated as incomplete, even if the true count happens to be exactly 200. `Netwtw*` provider matching filters records without letting unrelated System events consume that limit. Each event source has a 15-second budget, with its remaining time passed to the native reader; a source timeout is partial coverage and retains events already read. Each module also has a 75-second timeout and 24 MB output limit. Unavailable channels, permission errors, application-control launch blocks, and timeout/buffer errors are visible. A failed module does not erase another module's results.
- Network snapshots retain at most 256 records. Direct WMI queries have five-second deadlines and preserve completed records with explicit partial-coverage details. Missing or unrecognized fields remain unavailable with their original values or limitations; they are not replaced with assumed network identity or connectivity.
- Message/XML/data/property caps are 32,768/65,536/16,384/16,384 characters. Truncated fields are explicitly labeled. An aborted or failed module cannot return its unfinished evidence.
- Provider schemas differ by Windows version, localization, and installer. Known mappings are deliberately limited. Unknown warnings/errors keep evidence and have no specific translation. Malformed IDs/timestamps are excluded from analysis with counts. Correlations cap at 100 links.
- Events are historical. No later success collected can mean missing coverage rather than an active fault. App/service/DNS recovery is not collected. Snapshots describe configuration at collection time, not the historical event time. WER reports may accompany the same crash; normal disconnects and noisy DCOM warnings are context, not additional confirmed faults.
- Keyword selection supports common English terms and manual overrides; it does not understand every description or prove relevance. Suggested steps require technician judgment. No automatic repair or AI-generated script execution is implemented.
- Activity retains the latest 200 entries and three complete earlier runs. Older evidence ages out; this is not an audit archive or forensic acquisition tool. Saving can fail at the total 24 MB limit; the current evidence remains in memory and can be exported.

## Develop and validate

Use Windows x64, the SDK in `global.json` (10.0.403) and Node.js 24.16.0 for the verified build. The scripts use `EVENTTRAIL_DOTNET`, then a private `.tools/dotnet/dotnet.exe`, then `dotnet` on PATH. Run these commands from the repository root in PowerShell.

```powershell
node scripts/check-source.mjs
npm.cmd ci
npm.cmd test
npm.cmd run test:ui
npm.cmd run build
npm.cmd run smoke:bundle
```

`npm.cmd start` builds both helpers before opening Electron. To stage the helpers alone use `npm.cmd run build:collector`. Both paths use locked NuGet dependencies and the same four allowlisted resources as packaging. The desktop build writes portable and per-user NSIS packages to `release-desktop`. The optional icon generator is `scripts/create-icon.ps1`.

The bundle check compares resources inside both executables, runs offline tests from `win-unpacked/resources/collector` and exercises the production app archive in an isolated Electron profile. On an authorized Windows PC, `npm.cmd run test:collector` checks the development helpers and `npm.cmd run test:collector -- --bundled` checks the packaged helpers. Each live check verifies source counts, UTC bounds, cancellation and unchanged policy scopes. See [Windows validation](docs/windows-validation.md) for the distinction between historical and current results.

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
