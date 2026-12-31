# EventTrail 0.8 Performance

This document preserves the original 0.8 design and cleanup safeguards. The [0.9.1 sampling and validation record](performance-0.9.1.md) supersedes the four-interval sampling rules, memory analysis and process measurements below.

Performance adds a native short-observation workflow for the helpdesk complaint "my computer is slow." It preserves the existing event investigations, schema-v2 history, device-health views, themes, evidence drawers and export controls. The .NET Framework helper remains separate from the read-only .NET 10 investigation executable. See [ADR 001](adr-001-collection.md).

## Workflow

1. Open Performance and select Run Performance Check.
2. Review progress. Cancel retains completed native readings when the collector can return normally.
3. Review the highest-priority diagnostic cards, recommended next checks and optional top-process tables. Other checked areas and raw measurements are expandable.
4. Use approved Windows tools or review cleanup. Restart is guidance only.
5. Run Check Again after an action or during the reported symptom. Comparisons explicitly qualify workload and power-condition differences.
6. Save readings and action outcomes. Saved performance checks appear separately under Saved. Export a reviewed, redacted sharing report or explicitly unredacted full measurements.

## Measurements and rules

| Area | Source / interpretation |
| --- | --- |
| CPU | Four one-second GetSystemTimes deltas. At least three valid samples and 80% above 85% trigger investigation. Process CPU-time deltas are divided by elapsed time and active logical processor count. Protected/exited processes are skipped. Total CPU is unavailable on multiple processor groups rather than misreporting a per-group total. |
| Memory | GlobalMemoryStatusEx physical total/available; over 85% used triggers investigation. Top five working sets may include shared pages. Pages/sec is optional supporting context, not a standalone diagnosis. |
| Capacity | System drive, total size and quota-available bytes. Less than 10% free triggers attention. Capacity is independent from speed/activity. |
| Disk activity | LogicalDisk idle-time and average queue samples where supported. Sustained busy time above 90% plus average queue above 1 triggers investigation. Busy time alone triggers attention with workload qualification. |
| Uptime | Kernel uptime and derived last boot; Fast Startup may preserve a kernel session. Long uptime alone is informational. |
| Restart | CBS RebootPending and Windows Update RebootRequired are credible servicing indicators. PendingFileRenameOperations alone is weaker context. Denied sources remain unknown. |
| Updates | Up to 50 reverse-ordered WindowsUpdateClient System outcomes 19, 20 and 21 from seven days. Event 20 is a historical failed installation; event 19 remains success. Different updates do not prove recovery. |
| Startup | Readable 32/64-bit Run entry names and current/shared Startup-folder names; StartupApproved state where recognized. Commands, shortcut targets and user documents are not read. Impact is unavailable when not exposed. |
| Hardware | Supported MSFT_PhysicalDisk HealthStatus/OperationalStatus warnings. Unknown states remain unavailable. No invented SMART or remaining-life percentage. |
| Temp | Bounded estimate of eligible current-user Temp files, separate from recent, excluded, locked, unreadable and reparse items. File volume is not a performance-cause rule. |

Thresholds are defined in `lib/performance-analysis.mjs` and can be overridden by trusted callers in tests. Invalid percentage/sampling thresholds are rejected. The four component states are Healthy, Attention recommended, Needs investigation and Unavailable; no overall Healthy certificate is produced.

## Cleanup contract

- Only the native current account's LocalAppData/Temp beneath its user profile is approved. UNC, redirected/outside-profile and Windows roots fail closed. The main process independently checks the returned root.
- Only `.tmp`, `.temp` and `.log` files are allowlisted. Creation, modification and access timestamps must all predate seven days.
- Read-only, hidden, system and encrypted files, directories, executable/script/document types, hard links and all reparse points are excluded. Directory traversal depth is limited to eight, inspected entries to 20,000, candidates to 1,000 and preview traversal to eight seconds. Limits are visible and only listed files can be cleaned.
- A preview is held in the main process for five minutes. The renderer receives display paths/sizes and an opaque preview ID, not editable file identities or a generic deletion API.
- Cleanup requires a separate native Windows confirmation with Cancel as default. Expiry and session ownership are checked again after confirmation. A confirmed preview is one-use.
- The native collector validates the operation and entire manifest before any deletion. Every file is reopened exclusively with reparse-point handling. Every ancestor is held without delete sharing to prevent rename/junction swaps; resolved paths, single-link identity, creation/write timestamps, size, age and attributes are rechecked.
- Preview probes use metadata handles and effective Windows ACL checks for read/delete permissions, without reading file data or refreshing access time. No permissions or file attributes are changed to make a candidate eligible.
- Deletion uses SetFileInformationByHandle on the verified handle. Changed, locked, denied and unavailable files are skipped. No directory deletion, ACL changes, readonly-attribute changes or elevation occurs in production.
- Cancellation stops additional files. Already completed deletions cannot be undone. A forced timeout/termination is reported as an uncertain interrupted outcome rather than a successful zero-file cleanup.
- Outcomes distinguish verified deleted file lengths from observed volume free-space increase. Compression, filesystem allocation, concurrent writes and background cleanup prevent attributing exact physical bytes reclaimed from a volume delta alone.

Downloads, Documents, browser profiles, Windows Temp and Windows Update stores are not cleanup roots. Native tests may create/clean only their own uniquely named fixture container, validate its location, and remove fixture junctions without following them.

## Security and storage

All new IPC channels use the existing sender, main-frame and exact-file-URL checks. Context isolation, renderer sandboxing, CSP, denied permissions and navigation restrictions remain enabled. Native work is serialized; arguments are fixed operation IDs. There is no renderer shell/PowerShell, executable-path, process-kill or arbitrary-delete capability. Native requests and output, operation duration, previews, session counts, history and action logs are bounded.

Settings IDs resolve only to fixed Startup Apps / Windows Update URIs; Task Manager is a fixed System32 executable with no caller arguments. No action installs updates, disables programs, terminates processes or restarts the PC.

Performance history is separate from investigations: `performance.json`, atomic writes, ten checks and 8 MB. Each session retains three nonrecursive earlier observations and the latest 100 action outcomes. Saving remains explicit. The renderer cannot supply a replacement persisted report. Process command lines are never collected. The existing sharing preview redacts known device/user identities and file paths by default; full measurements are explicitly unredacted.

## Files

The performance helper uses `collector/performance/Program.cs`, `PerformanceCollector.cs`, `NativeFiles.cs`, `SafeTemp.cs`, `app.manifest`, `performance/EventTrail.Performance.csproj`, and `tests/NativeTests.cs`.

New application modules: `lib/native-runner.mjs`, `performance-analysis.mjs`, `performance-policy.mjs`, `performance-service.mjs`; `public/performance.js`, `performance.css`, `performance-report.js`; `scripts/build-collector.mjs`.

Offline evidence/tests: `lib/performance-fixture.mjs`, `test/performance.test.mjs`, and extended `scripts/ui-smoke.cjs`. Production performance checks never call the fixture.

Integration changes: `desktop/main.mjs`, `desktop/preload.cjs`, `public/index.html`, `public/app.js`, `lib/desktop-policy.mjs`, `scripts/build-desktop.mjs`, `.gitignore`, package files, README and Windows validation notes. Existing investigation collectors and stored investigations are preserved.

## Build and validate

```powershell
npm ci
npm run build:collector
npm start
npm test
npm run test:ui
npm run build
```

Build on Windows x64 with the .NET 10 SDK pinned in `global.json` and locked Framework reference assemblies. The performance executable runs asInvoker on .NET Framework 4.8. Its executable and configuration ship beside the investigation helper. Production packaging excludes native test binaries. Run `npm.cmd run smoke:bundle` after packaging. See [current results](stabilization.md) for test scope and pending VM checks.

Automated coverage includes calculations, thresholds, unknown readings, pending-restart interpretation, ranking, comparison identity, report redaction, operation validation, IPC scope, confirmation/expiry, serial jobs, cancellation, permission/locked/changed files, traversal, hard links, junction rejection and existing investigation workflows. Native filesystem tests operate on generated fixtures; UI tests use an isolated profile and stubbed native operations.

## Remaining compatibility validation

Validate installer execution, native confirmation and Save As dialogs, settings/Task Manager launches, managed application-control policies, localized/missing counters, redirected profiles, storage-provider differences, processor groups and sustained real-world slowdowns on authorized Windows devices. Actual cleanup was exercised on owned test fixtures; no real user Temp cleanup is part of agent validation. A short check cannot replace a longer performance trace or vendor diagnostics.

Useful next improvements are signed builds, configurable longer observation windows, group-aware CPU sampling, additional offline incident fixtures and vendor-specific health coverage with documented sources.

## References

- [Microsoft GetSystemTimes and processor-group scope](https://learn.microsoft.com/en-us/windows/win32/api/processthreadsapi/nf-processthreadsapi-getsystemtimes)
- [Microsoft handle-based file disposition](https://learn.microsoft.com/en-us/windows/win32/api/fileapi/nf-fileapi-setfileinformationbyhandle)
