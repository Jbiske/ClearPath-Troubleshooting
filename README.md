<<<<<<< HEAD
# EventTrail Desktop - 0.8.0

A local Windows troubleshooting assistant with a charcoal and teal interface, light/dark/system appearance, and device health snapshots. Run a general check or describe a specific problem, follow the event timeline, choose a manual next check, and compare another collection with the preserved evidence.

## Run it

- `release-desktop/EventTrail-0.8.0-Portable.exe`: Windows x64 executable; no installation required.
- `release-desktop/EventTrail-0.8.0-Setup.exe`: per-user installer with shortcuts.
=======
# EventTrail Desktop · 0.7.0

A local Windows troubleshooting assistant with a light glass interface: translucent panels, a soft warm background, clear blue selections, and readable dark text. Run a general check or describe a specific problem, follow the event timeline, choose a manual next check, and compare another collection with the preserved evidence.

## Run it

- `release-desktop/EventTrail-0.7.0-Portable.exe`: Windows x64 executable; no installation required.
- `release-desktop/EventTrail-0.7.0-Setup.exe`: per-user installer with shortcuts.
>>>>>>> daa68f8c5c39f94a6385a364cd8b40dc24841fee
- `Start-EventTrail.cmd`: opens the unpacked desktop build when available, otherwise the development app. The earlier `Start-Clearpath.cmd` forwards to it.

Packaged builds include Electron and a compiled Windows collector with its self-contained .NET runtime. They need no browser, Node installation, .NET installation, PowerShell, server, account, or AI API key. Live collection uses Windows APIs directly and makes no PowerShell execution-policy changes. Executables are unsigned; Windows application-control rules and permission to read the selected sources still apply. The app does not elevate.

## Performance: why is this PC slow?

Open **Performance**, then **Run Performance Check**. The native C# collector observes CPU and disk activity over four one-second intervals, then reads memory, kernel uptime, restart indicators, system-drive capacity, startup entries, recent update outcomes, supported storage health and a bounded current-user Temp estimate. Progress and cancellation are available. Findings use Healthy, Attention recommended, Needs investigation and Unavailable. Healthy is scoped to an observed component reading; it never certifies the PC. Priority findings appear first, with other checked areas expandable.

Use **Review cleanup** for a fresh list of eligible files. Only `.tmp`, `.temp` and `.log` files beneath the current user's standard LocalAppData/Temp root are allowlisted. Creation, modification and access times must all be older than seven days. Protected attributes, reparse points, hard links, locked or unreadable files, scripts, executables, documents and other types are excluded. Every file is revalidated by identity, timestamps, size, path and attributes before handle-based deletion. A separate Windows confirmation is required. Changed files are skipped. Downloads, Documents, browser profiles and Windows directories are never cleanup roots. Verified deleted file bytes and observed volume free-space change are reported separately because concurrent activity affects actual space reclaimed.

Approved actions open **Startup Apps**, **Windows Update**, or **Task Manager**, or display a restart checklist. EventTrail never disables startup entries, terminates processes, runs supplied scripts or performs/schedules a restart. No elevation is requested.

Use **Check Again** to retain up to three previous observations and compare readings under potentially different workload/power conditions. Save retains measurements and up to 100 action outcomes in a separate atomic history, `%APPDATA%/Clearpath/performance.json` (10 checks / 8 MB), displayed under **Saved**. Existing investigations remain in their original file and schema. **Share / export** reuses the review/redaction controls for performance reports. Process command lines and startup command values are not collected.

This checkout previously used PowerShell collectors only. Version 0.8 adds a separate C#/.NET Framework 4.8 collector under `collector/`; it preserves the existing investigation architecture. Windows x64 with .NET Framework 4.8 is required; no .NET SDK, NuGet packages, cloud service or API key is needed at runtime. See [Performance design, rules, files and validation](docs/performance.md).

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
<<<<<<< HEAD
- `lib/health.mjs`: hardware readings, battery capacity, and identity-aware snapshot comparison.
- `public/health.js`: device dashboard and snapshot difference views.
- `scripts/collectors/`: independently runnable modules and shared event/snapshot capture helpers.
- `lib/collector-runner.mjs` and `lib/collect-investigation.mjs`: bounded PowerShell execution, cancellation, module progress, partial results, source errors.
=======
- `collector/`: compiled C# Windows Event Log and local network-configuration collector; fixed sources, bounded records/fields, per-source errors, and deterministic `--self-test` checks. Version 0.6.0 removes the earlier PowerShell collection scripts.
- `scripts/build-collector.mjs`: publishes the self-contained Windows x64 helper to `artifacts/collector/win-x64`.
- `lib/collector-runner.mjs` and `lib/collect-investigation.mjs`: bounded helper execution, cancellation, module progress, partial results, source and launch errors.
>>>>>>> daa68f8c5c39f94a6385a364cd8b40dc24841fee
- `lib/normalize.mjs`, `lib/correlate.mjs`, `lib/analysis.mjs`, `lib/explanations.mjs`: structured symptoms, deduplication, recovery, correlation, conservative summaries.
- `desktop/`: Electron main process and narrow preload bridge. The renderer has no Node or filesystem access; context isolation, sandboxing, CSP, permission denial, navigation restrictions, sender validation, and HTTPS Microsoft-reference allowlisting remain enabled.
- `public/`: light glass local UI, event timelines, run comparison, readable evidence drawers, previewed sharing summaries and complete Markdown reports.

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

```powershell
npm ci
npm run build:collector
<<<<<<< HEAD
=======
.\artifacts\collector\win-x64\EventTrail.Collector.exe --self-test
>>>>>>> daa68f8c5c39f94a6385a364cd8b40dc24841fee
npm start
npm test
npm run test:ui
npm run build
```

<<<<<<< HEAD
Use Node 20 or newer. If dependencies were installed with scripts disabled, run `node node_modules/electron/install.js` before `npm start`. Builds compile and bundle the C# collector under `resources/native` and produce portable and NSIS Windows x64 artifacts, bundling `scripts/collectors/*.ps1` under `resources/collectors`. To regenerate the icon, run `powershell -NoProfile -File scripts/create-icon.ps1`.
=======
Development requires Node 20 or newer and the .NET 10 SDK. `npm start` builds the collector through `prestart`; `npm run build` also builds it before packaging. The explicit `build:collector` command is useful for running the helper's deterministic self-tests, which do not collect live evidence. The build script uses `EVENTTRAIL_DOTNET` when set, then a local `.tools/dotnet` SDK if available, otherwise `dotnet` on PATH. If dependencies were installed with scripts disabled, run `node node_modules/electron/install.js` before `npm start`.

Builds produce portable and NSIS Windows x64 artifacts containing `resources/collector/EventTrail.Collector.exe`. The [self-contained .NET deployment](https://learn.microsoft.com/en-us/dotnet/core/deploying/single-file/) includes the helper's runtime; the SDK is needed only to build it. `Start-EventTrail.cmd` uses `npm start` for its development fallback so the collector is built before Electron starts. The optional icon-generation script remains a developer-only PowerShell utility.
>>>>>>> daa68f8c5c39f94a6385a364cd8b40dc24841fee

Unit tests exercise recurring variable crashes, provider identity, noisy events, success/recovery ordering and identities, different subsequent error codes, partial collection, cancellation, malformed results, time/component correlations, session history, argument/IPC payload policies, and complete exports. Windows-specific checks and the validation record are in [docs/windows-validation.md](docs/windows-validation.md).

Version 0.7.0's visual update passed all 79 JavaScript unit tests and 43 isolated UI checks. Review covered the light glass surfaces, readable primary action, minimum 840×640 window, a no-blur fallback, Saved investigations, Original evidence, and the existing investigation/sharing workflow. The earlier 0.6.0 live collector checks remain recorded separately; this restyle does not claim a new live collection result.

On an authorized Windows device, `npm run test:collector` performs optional read-only live validation of all four modules, UTC bounds, source filters/counts, snapshots, bundled-runtime operation, and actual helper cancellation. It prints counts and check results rather than raw evidence, and does not save investigations. The validation script uses Windows PowerShell to inspect execution policies and launch a restricted child for comparison; the application's collector does not depend on PowerShell. It verifies that execution policies remain unchanged.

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
