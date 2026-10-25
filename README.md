# EventTrail Desktop · 0.5

A local Windows troubleshooting assistant with a simpler dark purple interface. Run a general check or describe a specific problem, follow the event timeline, choose a manual next check, and compare another collection with the preserved evidence.

## Run it

- `release-desktop/EventTrail-0.5.1-Portable.exe`: Windows x64 executable; no installation required.
- `release-desktop/EventTrail-0.5.1-Setup.exe`: per-user installer with shortcuts.
- `Start-EventTrail.cmd`: opens the unpacked desktop build when available, otherwise the development app. The earlier `Start-Clearpath.cmd` forwards to it.

Packaged builds include the runtime and collectors. They need no browser, Node installation, server, account, or AI API key. Executables are unsigned. Windows PowerShell 5.1 and permission to read the selected sources are required for live collection; the app does not elevate or bypass execution policy.

## Investigation workflow

1. **General check** is selected when the app opens. Click **Scan this PC** to check all four sources over the last 24 hours without entering a description. Choose a different lookback if needed. **Collection options** contains optional source overrides.
2. For a focused investigation, choose the visible **Specific problem** card, describe the issue, and optionally select a local problem time. Specific-time collection covers 30 minutes either side, ending no later than collection start. Keyword matching suggests sources and explains why; an unmatched description selects three exploratory sources without asserting a diagnosis. Switching back to General check restores all sources and ignores the specific description and incident time.
3. Click **Scan this PC** or **Investigate problem**. Real source progress appears. **Cancel** stops the active PowerShell process and further modules; evidence from completed modules remains available. Closing the app cancels collection too.
4. Results lead with one next check and up to three supporting findings. **Findings** shows concise grouped issues; **Timeline** orders failures and successes around the reported problem time. Background events are optional. Readable symptom fields precede expandable original evidence, XML, and configuration details. Limited coverage stays visible above the collapsed **Collection details**.
5. Mark findings reviewed or steps tried, then **Save** to retain evidence and notes. The save indicator tracks changes; replacing unsaved work offers save, continue without saving, or keep editing. Closing with unsaved work offers keep editing or discard and close. **Saved** opens previous investigations.
6. **Check again** collects a fresh lookback ending now, retains up to three complete independent earlier runs, and opens **Changes**. Comparisons distinguish new, recurring, and not-observed finding groups, including shared historical event counts and differences in source coverage/window duration. Not observed never means fixed. A historical incident is intentionally not reused for the fresh check. Sample investigations rerun with sample evidence only.
7. **Share / export** opens a preview. The sharing summary omits raw logs and offers default redaction for device/user names, paths, IPs, and network names. Review the best-effort preview. **Full evidence report** is explicitly unredacted and includes current and retained earlier evidence. Both use the native Save As dialog.

General check and Specific problem are always visible at the top of the form. New investigation resets to the default general check. No findings does not certify device health. **Try a sample** explicitly loads illustrative data; startup does not simulate a scan.

## Collectors and analysis

| Module | Read-only sources |
| --- | --- |
| Applications | Application Critical/Error/Warning events; Windows Error Reporting 1001; Windows Installer 1033, 11707, 11708 including outcomes |
| Windows Update | WindowsUpdateClient System events 19, 20, 21, 25, 31; operational warnings/errors; operational installation success/failure 19/20 |
| Networking | WLAN operational connection/association/disconnection events 8001, 8002, 8003, 11001, 11002; System DNS timeout 1014; selected TCPIP/NDIS/Netwtw driver warnings; current adapters, IP/DNS configuration, and connection profiles |
| System context | System and Setup Critical/Error/Warning events, including shutdown/service context |

Collection uses an absolute UTC window anchored at scan start, fixed PowerShell files, and validated arguments. The description is never passed to PowerShell. No active connectivity probes, cache deletion, downloads, configuration changes, or repairs run.

Recurring symptoms group by category, provider, event ID, component identity, failure type, and relevant signature fields such as faulting module, exception, update revision, error, or wireless reason code. Process IDs, offsets, message text, and app versions do not fragment otherwise matching crashes. Missing app/update/network identities remain separate. XML named fields are preferred; known provider properties and limited English message fallbacks support older evidence. Original fields remain available.

Matching later installer/update/wireless successes are retained beside failures. Matching requires component identity and failure stage; differing update GUIDs/revisions, wireless adapters/networks, and earlier successes cannot establish recovery. Wireless recovery is bounded to 30 minutes; installer recovery to 24 hours; update recovery to 7 days within the collected window. Another later failure of the same component is considered even if its error signature changes. A successful attempt does not prove the reported problem is fixed.

Installer outcome codes 0, 1641, and 3010 are success states; restart-related outcomes retain that qualification in structured evidence. Missing or unreadable installer status is context, not an asserted failure. See the [Microsoft installer return-code definitions](https://learn.microsoft.com/en-us/windows/win32/msi/error-codes).

Time correlation links matching crash/report events or components within five minutes, shared nonempty activity IDs, and DNS timeouts near specific update connectivity errors within two minutes. Links retain event keys and explain their basis. They do not establish causation. Relevance labels express a description/category match; there are no confidence percentages or automatic root-cause claims.

## Session model and architecture

- `lib/modules.mjs`: collector descriptors, deterministic selection, request validation.
- `lib/investigation.mjs`: schema-v2 sessions, incident windows, notes, history, bounded nonrecursive detailed earlier runs.
- `lib/comparison.mjs`: finding comparisons, overlapping-event counts, source/window qualifications.
- `scripts/collectors/`: independently runnable modules and shared event/snapshot capture helpers.
- `lib/collector-runner.mjs` and `lib/collect-investigation.mjs`: bounded PowerShell execution, cancellation, module progress, partial results, source errors.
- `lib/normalize.mjs`, `lib/correlate.mjs`, `lib/analysis.mjs`, `lib/explanations.mjs`: structured symptoms, deduplication, recovery, correlation, conservative summaries.
- `desktop/`: Electron main process and narrow preload bridge. The renderer has no Node or filesystem access; context isolation, sandboxing, CSP, permission denial, navigation restrictions, sender validation, and HTTPS Microsoft-reference allowlisting remain enabled.
- `public/`: simplified local UI, event timelines, run comparison, readable evidence drawers, previewed sharing summaries and complete Markdown reports.

Sessions store problem description, absolute window, categories and selection reasons, device metadata, coverage, module progress, events, current snapshots, findings, correlations, summary, manual notes, activity, and prior-run counts. Main-process session records are authoritative; the UI cannot submit arbitrary reports for persistence.

Saving writes atomically to `%APPDATA%/Clearpath/investigations.json`, limited to ten sessions and 24 MB total. The original app identity and data directory are retained for compatibility with Clearpath. Legacy desktop `saved-scans.json` reports are imported in memory with explicit missing-success/XML limitations; the original file remains unchanged. Existing compact prior-run records stay identifiable as summary-only. Browser prototype storage is not imported. Notes are saved only when you click Save again. Clearing saved history requires confirmation; the current session remains in memory and becomes unsaved. Full exports include all retained events, raw XML/messages/properties, snapshots, source errors, correlations, limitations, notes, history, and detailed earlier runs. Sharing summaries intentionally omit this raw detail and provide reviewable redaction controls. No cloud upload, AI service, or telemetry is used.

## Limits

- This is selected diagnostic coverage, not every Windows log or cache. No Security log, browser history/cache, crash dumps, arbitrary app logs, verbose installer files, CBS/DISM logs, or WindowsUpdate ETL parsing yet. VPN and wired-network coverage is limited to the listed sources/snapshots.
- A source query returns at most 200 newest events. Reaching the cap is treated as incomplete, even if the true count happens to be exactly 200. Each module has a 75-second timeout and 24 MB output limit; four modules can take up to about five minutes. Unavailable channels, permission errors, policy failures, and timeout/buffer errors are visible. A failed module does not erase another module's results.
- Message/XML/data/property caps are 32,768/65,536/16,384/16,384 characters. Truncated fields are explicitly labeled. An aborted or failed module cannot return its unfinished evidence.
- Provider schemas differ by Windows version, localization, and installer. Known mappings are deliberately limited. Unknown warnings/errors keep evidence and have no specific translation. Malformed IDs/timestamps are excluded from analysis with counts. Correlations cap at 100 links.
- Events are historical. No later success collected can mean missing coverage rather than an active fault. App/service/DNS recovery is not collected. Snapshots describe configuration at collection time, not the historical event time. WER reports may accompany the same crash; normal disconnects and noisy DCOM warnings are context, not additional confirmed faults.
- Keyword selection supports common English terms and manual overrides; it does not understand every description or prove relevance. Suggested steps require technician judgment. No automatic repair or AI-generated script execution is implemented.
- Activity retains the latest 200 entries and three complete earlier runs. Older evidence ages out; this is not an audit archive or forensic acquisition tool. Saving can fail at the total 24 MB limit; the current evidence remains in memory and can be exported.

## Develop and validate

```powershell
npm ci
npm start
npm test
npm run test:ui
npm run build
```

Use Node 20 or newer. If dependencies were installed with scripts disabled, run `node node_modules/electron/install.js` before `npm start`. Builds produce portable and NSIS Windows x64 artifacts, bundling `scripts/collectors/*.ps1` under `resources/collectors`. To regenerate the icon, run `powershell -NoProfile -File scripts/create-icon.ps1`.

Unit tests exercise recurring variable crashes, provider identity, noisy events, success/recovery ordering and identities, different subsequent error codes, partial collection, cancellation, malformed results, time/component correlations, session history, argument/IPC payload policies, and complete exports. Windows-specific checks and the validation record are in [docs/windows-validation.md](docs/windows-validation.md).

## Primary references

- [Microsoft Get-WinEvent filtering and XML](https://learn.microsoft.com/en-us/powershell/module/microsoft.powershell.diagnostics/get-winevent?view=powershell-5.1)
- [Microsoft application crash investigation](https://learn.microsoft.com/en-us/troubleshoot/windows-server/performance/troubleshoot-application-service-crashing-behavior)
- [Microsoft Windows Installer error codes](https://learn.microsoft.com/en-us/windows/win32/msi/error-codes)
- [Microsoft Windows Update troubleshooting](https://support.microsoft.com/en-us/windows/troubleshoot-problems-updating-windows-188c2b0f-10a7-d72f-65b8-32d177eb136c)
- [Microsoft wireless connectivity troubleshooting](https://learn.microsoft.com/en-us/troubleshoot/windows-client/networking/wireless-network-connectivity-issues-troubleshooting)
- [Microsoft Kernel-Power 41 interpretation](https://learn.microsoft.com/en-us/troubleshoot/windows-client/performance/event-id-41-restart)
- [Microsoft expected DCOM 10016 events](https://learn.microsoft.com/en-us/troubleshoot/windows-client/application-management/event-10016-logged-when-accessing-dcom)
- [Electron security guidance](https://www.electronjs.org/docs/latest/tutorial/security)
