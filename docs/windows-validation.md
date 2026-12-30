# Windows validation

Current results, reproduction steps and pending VM checks are in the [0.9.0 workbench validation record](workbench-0.9.md). See the [0.9.0 architecture decision](adr-002-workbench.md) for the current collection design. The [0.8.1 stabilization record](stabilization.md) and the older records below are historical. Their requirements and counts apply only to the stated versions.

## EventTrail 0.8 Performance validation

December 12, 2026: all 92 Node test cases passed on Windows, with no skips. The native test executable reported 19 passed / 0 failed sub-checks, including CPU normalization, permission-denied files, locked files, changed metadata, handle-based deletion, hard links, path traversal, alternate streams, junction traversal/execution rejection, cancellation and preservation of last-access metadata. Deletion tests operated only on a generated owned fixture container; no real user temporary files were deleted.

All 68 isolated UI checks passed, preserving the earlier investigation regressions and adding Performance navigation/progress, ranked diagnostic cards, cleanup preview cancellation, declined/accepted confirmation contracts, outcomes, saving, reopening, export redaction, comparisons and compact layouts. The confirmation is stubbed in UI automation; native Windows confirmation and actual interactive tool launches remain manual validation.

The C#/.NET Framework 4.8 collector compiled successfully; all six existing PowerShell collectors passed the Windows parser. Real native observations and a non-deleting current-user Temp preview completed on this laptop. Known identity redaction and same-device follow-up comparisons were checked. Unsupported counters and multiple processor groups remain explicitly qualified. Broader managed-policy, localized-counter and storage-provider compatibility still requires authorized Windows devices.

Portable and NSIS 0.8.0 builds completed. All 37 packaged production source files, both native executable/config resources and six PowerShell collectors were checked against the workspace. The native test executable is excluded from release resources. The initial NSIS generation encountered a transient Windows spawn UNKNOWN; a later build succeeded without changing application-control policy.

See [Performance design, file inventory, safety contract and remaining validation](performance.md).

## EventTrail 0.6.2 drawer close fix

December 5, 2026: 57 isolated UI checks passed. Event/finding drawers now reserve the native title-bar height and keep their close header visible when scrolled. Dialog controls explicitly opt out of window dragging, other dialogs reserve caption space, and long evidence identifiers wrap within the drawer. Regression checks cover the native caption boundary, visible hit target, closing back to Evidence, 840 x 640 windows, 125% zoom and a scrolled finding. Desktop and compact screenshots were visually reviewed.

## EventTrail 0.6.1 appearance checks

December 5, 2026: 74 automated tests and 52 isolated UI checks passed after integrating the Windows title bar and adding hardware artwork. The UI harness now uses the production window-frame configuration. It verifies a draggable header without a divider, matching renderer/native light and dark surfaces, available native caption control space, decorative hardware icons, compact layouts, and existing investigation workflows. Light/dark health screenshots were visually reviewed. Native buttons remain supplied by Windows; the existing unsaved-close behavior is retained.

## EventTrail 0.6 checks

Validation on December 5, 2026: all 74 automated tests and 49 isolated UI checks passed. Windows PowerShell provider fixtures validate identity-based joins for two batteries with reordered capacity/cycle records, relative units, unknown zero cycles, full-disk free space, missing graphics, unavailable storage counters, and Windows build revision. All collector scripts passed the Windows PowerShell parser.

Screenshot review covered light/dark start screens, both health themes, original evidence, sharing, timelines, hardware/configuration changes, and 840-pixel health/change layouts. Theme preferences persist in the isolated profile. The health dashboard's sample refresh stays sample-only, saves health evidence, retains a comparison baseline, and honors unsaved-work cancellation. No horizontal overflow was observed at 1400, 1000 or 840 pixels; the primary general scan action remains visible at 840 x 640.

Two consecutive read-only live System scans completed in about 13 seconds total. Inventory, battery, storage space and physical-disk sources were readable. The host's battery design-capacity WMI provider failed; the bounded Windows battery-report fallback recovered capacity and cycle readings, and no generated temporary reports remained. Storage reliability counters were unavailable and retained as unknown while Windows drive status remained visible. The two runs produced no spurious hardware/configuration differences. These are observations of one device, not a hardware compatibility guarantee.

Portable and NSIS Windows x64 0.6.0 builds completed. The production renderer/preload was exercised by the isolated UI harness; native installer execution, Save As and unsaved-close dialogs remain manual checks. Packaged collectors and app sources are checked against the workspace before delivery.

| New check | Expected result |
| --- | --- |
| Device health before collection | Empty state with scan action and sample exploration; no invented readings |
| General scan / focused scan with System | Device, battery, physical-disk and volume snapshots with collection timestamps |
| Battery absent / capacity unavailable | Not applicable and Unknown remain distinct; zero or invalid capacities never imply health |
| Firmware provider incomplete | Battery-report fallback is bounded to ten seconds, XML parsed safely, temporary report removed |
| Storage counters unavailable | Windows drive status remains visible; missing wear, temperature and errors stay unknown |
| Save and reopen health | Original snapshot values and timestamps preserved |
| What changed after another scan | Before/after hardware, BIOS, Windows revision, capacity, storage and network configuration |
| Missing source between runs | Availability difference; no assertion that hardware was removed |
| Different device or sample/live evidence | Hardware comparison unavailable |
| First sample repeat | Illustrative BIOS, OS build, driver, DNS and free-space differences |
| Dark / light / system | Appearance switches without replacing the investigation and is remembered locally |

## EventTrail 0.7.0 glass interface checks

Version 0.7.0 adds a light glass interface with translucent surfaces, a warm background, clear blue selected states, dark text, and light native window styling. General check remains the default, with the one-button **Scan this PC** action and **Specific problem** beside it. The collector implementation and investigation behavior remain as validated for version 0.6.0 below; the helper version is supplied by the desktop build.

Validation on the development Windows host:

- All 79 JavaScript unit tests and 43 isolated UI checks passed, with no renderer errors.
- Computed styling confirmed the light color scheme, a glass panel background alpha of approximately 0.678, and a 28-pixel backdrop blur. The primary button's opaque text/background contrast measured 6.40:1.
- At the minimum 840×640 window size, **Scan this PC** remained visible and the workspace had no horizontal overflow. Temporarily disabling backdrop blur in the isolated harness preserved the visible General check, Specific problem, and scan controls at that size.
- Screenshot review covered General check, Specific problem, Findings, Timeline, Changes, evidence details, sharing, failed collection, Saved investigations, and Original evidence. Navigating from a saved investigation to Original evidence and back retained its saved state.
- Portable and NSIS 0.7.0 builds completed. All 25 packaged desktop/library/renderer files matched the workspace by hash; the bundled collector matched the published helper, and packaged metadata reported 0.7.0.
- Windows Application Control blocked execution of the rebuilt unsigned 0.7.0 helper on this host during the final version/self-test check. No policy or execution workaround was applied. Native self-tests and live collection with this exact rebuilt executable remain pending on an approved device or after signing/allowlisting.

These UI checks use sample data, in-memory storage, and stubbed export handlers; they do not read device logs or exercise the native Save As dialog. No new live collector result is asserted for the 0.7.0 visual update. The 0.6.0 live checks below retain their original version and scope.

## EventTrail 0.6.0 collector checks

Version 0.6.0 replaces the application's PowerShell collection path with the bundled C# helper `resources/collector/EventTrail.Collector.exe`. It uses fixed Windows Event Log queries, .NET network APIs, and direct local WMI/CIM configuration reads. The helper's .NET runtime is self-contained: packaged use requires neither the .NET SDK/runtime installation nor PowerShell. The application does not change execution policy or request elevation. Source permissions and Windows executable application-control rules still apply.

Development builds require Node 20 or newer and the .NET 10 SDK. `EVENTTRAIL_DOTNET` can identify a private SDK executable; the build script also checks `.tools/dotnet` before PATH. `npm start` builds the helper through `prestart`, and the development fallback in `Start-EventTrail.cmd` uses that command. Packaging builds the same helper first.

```powershell
npm ci
npm run build:collector
.\artifacts\collector\win-x64\EventTrail.Collector.exe --self-test
npm test
npm run test:ui
npm run build
```

The helper self-tests are deterministic fixtures. They check argument rejection, UTC query bounds and source selectors, provider-prefix matching, XML named/unnamed/UserData fields, truncation labels, DTD/oversize rejection, source-error classification, JSON shape, and network-field interpretation. They do not collect event logs or local network configuration. JavaScript tests inject collector results and failures; UI tests use isolated sample data and storage.

For optional read-only live validation on an authorized Windows device, run:

```powershell
npm run test:collector
```

This script checks the published helper using existing logs and network configuration. It prints only source/event counts and check results, without raw logs or saved investigations. Windows PowerShell is used by this validation script to inspect policies and launch a child with effective `Restricted` policy; live collection itself uses the compiled helper. The script compares all policy scopes before and after, checks a non-elevated token, verifies the bundled runtime, and waits for an aborted helper to exit.

Version 0.6.0 validation completed on the development Windows host:

- All 79 JavaScript unit tests and 39 isolated UI checks passed. UI checks include an incomplete-scan next check that opens source errors.
- The C# Release build completed with zero warnings/errors; all 11 deterministic native self-test groups passed, including the packaged helper. Self-tests also passed with .NET runtime-root environment variables pointed at unavailable paths.
- Read-only live validation exercised all four modules and returned 20 event records and three network snapshots. Schema, source filters, retained counts, UTC windows, field limits, and cap qualifications passed. These are point-in-time counts, not expected results on another device.
- The applications helper ran under effective `Restricted` policy in a non-elevated child, returning four events with all three event sources readable. All five policy scopes were unchanged before and after validation; both normal and restricted children used non-elevated tokens.
- Aborting a real helper through `AbortController` produced cancellation and confirmed that the native child closed and exited.
- Portable and NSIS Windows x64 version 0.6.0 artifacts built successfully. Packaged version metadata reported 0.6.0; all 25 checked main-process/library/renderer files matched the workspace by hash, and the packaged 75,105,225-byte helper matched the published helper by hash. Resources contained no `.ps1` collector files.

Executing the full installer and testing the new build on the originally affected device remain pending. The isolated UI checks use fixtures rather than a live scan. A single development host does not establish compatibility with every Windows/provider/application-control configuration. Earlier records below apply only to their stated versions.

| Check | Expected result |
| --- | --- |
| Start the 0.6.0 portable build on a Windows x64 device without a separately installed .NET runtime | The application and bundled helper run with their packaged runtimes; no runtime installation prompt |
| Launch normally from Explorer under the device's existing PowerShell policy | General check works without a process-scope policy workaround; no PowerShell child process or execution-policy change |
| Inspect the unpacked resources | `resources/collector/EventTrail.Collector.exe` is present; collection does not depend on `resources/collectors/*.ps1` |
| General check | All four modules are scheduled; source counts represent retained events or records, and the default remains 24 hours |
| Specific problem at a historical time | Actual UTC bounds cover the selected ±30-minute interval, with no events queried from the future |
| Compare a retained record with Event Viewer | Provider/log/event ID, record ID, timestamp, message, XML, named fields, positional properties, and activity ID match the selected source |
| Missing or unreadable channel/provider | Source error and native details are visible; other sources and previously retained records remain available |
| Record XML or ordered-property read failure | Source is partial; readable evidence already captured is retained, and the affected event's read errors are explicit |
| Matching driver events behind unrelated System events | Only exact TCPIP/NDIS or `Netwtw*` matches consume the 200-event limit; unrelated records never establish a false cap or successful zero-result shortcut |
| Source budget, event cap, or partial network snapshot | Coverage is limited explicitly; the remaining 15-second event-source budget is passed to the native reader, and native timeout 258 is partial coverage. Five-second WMI deadlines preserve completed records where available |
| Cancel during a later module | Active helper exits, further modules are not scheduled, and completed earlier modules remain available; the unfinished module's evidence is not asserted complete |
| Keep editing after an unsaved-close prompt | Application and active collection remain open; discard-and-close cancels collection |
| Windows denies execution of the helper | Visible collector launch/security error with technical details; no automatic policy change or elevation |

Run live comparisons only on an authorized device using existing logs and configuration. Do not deliberately crash applications, interrupt networking, change permissions or policies, or clear saved investigations for validation. On the affected device, launch from Explorer or a normal new session so it does not inherit the earlier temporary process-scope PowerShell workaround. Keep exported evidence local unless the user authorizes sharing it.

The [Microsoft single-file deployment documentation](https://learn.microsoft.com/en-us/dotnet/core/deploying/single-file/) explains self-contained runtime packaging and architecture-specific binaries. A successful helper self-test verifies fixture logic, not the device's source permissions, provider schemas, or application-control policy.

## Earlier EventTrail 0.5 checks

Version 0.5.1 makes **General check** the visible default with **Scan this PC**, and shows **Specific problem** beside it. Verify that a fresh scan needs no description and includes all four sources. Switching from a specific incident back to General check must drop the hidden description, incident timestamp, and earlier custom source selection. New investigation resets to general mode and 24 hours. The primary scan action should fit without scrolling at the minimum 840×640 window size. The isolated UI suite now covers these paths in addition to the earlier workflow.

Validation on October 21, 2026: all 62 unit tests and 36 isolated UI checks passed. Default general submission, mode switching with stale specific filters, preserved specific drafts, and primary scan-button visibility at 840×640 were verified. Portable and NSIS 0.5.1 builds completed; packaged HTML, renderer code, and CSS matched the final workspace.

The simplified UI keeps collection options and technical detail collapsed. Validate Findings, Timeline, and Changes separately. A historical problem time must query its absolute ±30-minute window; **Check again** must collect a new rolling window ending now. Detailed earlier evidence, collection errors, and notes must remain accessible for the three retained runs.

Use `npm run test:ui` for isolated sample-only desktop checks and screenshots under `artifacts/ui`. It uses the production renderer/preload with test IPC handlers, an isolated profile, and in-memory history. It never runs real collectors or writes to the user's saved investigations. This does not validate native Save As dialogs or every policy/provider environment.

Manually verify the native unsaved-close choice on an authorized device: **Keep editing** keeps the window and any active collection; **Discard and close** closes it and cancels collection. In-app replacement offers **Save & continue**, **Continue without saving**, and **Keep editing**. Failed saves must leave the current investigation unsaved and open.

Sharing opens a preview first. Summary redaction choices must update that preview; full evidence must clearly say it is unredacted. Export must write exactly the reviewed text.

Validation on October 20, 2026: all 62 unit tests and 27 isolated renderer lifecycle checks passed. Screenshot review covered the start screen, readable evidence drawer, sharing preview, run comparison, event timeline, and 1400/1000/840-pixel window widths with no horizontal overflow. The renderer test deliberately simulates a failed save and confirms unsaved evidence remains open; it checks incident-time requests and rejects future times without collection. Windows x64 portable and NSIS builds completed, and the packaged renderer/backend sources matched the final workspace. The UI tests use fixture data and stubbed storage/export handlers; the native close prompt and Save As dialog remain manual checks.

## Earlier 0.4 validation and compatibility checklist

The following commands and results document the earlier PowerShell-based version 0.4. They are historical reference, not current runtime requirements or validation results.

Use a Windows x64 test device with Windows PowerShell 5.1. Compare existing records rather than deliberately crashing software, disabling networks, uninstalling updates, changing permissions, or weakening execution policy. Controlled installation/update reproduction should be done separately in an authorized disposable lab.

### Automated checks

```powershell
npm ci
npm test
npm run build
```

Tests inject collector responses and failures, so they do not depend on a particular device's logs. They cover varying crash messages, noisy providers, matching and nonmatching successes, failures after success, partial source/module collection, cancellation before/during modules, invalid JSON, correlation windows, unknown identities, preserved raw fields, session notes/runs, and report contents.

Version 0.4 also parsed all five PowerShell collectors with the Windows PowerShell parser. Those scripts were removed in version 0.6.0; the old parser check is no longer applicable. Current collector validation uses the native helper's `--self-test` command above.

### Desktop workflow checks

| Check | Expected result |
| --- | --- |
| Start the portable executable | Dark purple native window, blank problem form, no simulated results; no browser/server required |
| Type “Outlook crashes when opening email” | Applications suggested with keyword reason; target description required |
| Type “Windows updates fail and Wi-Fi disconnects” | Update and Networking suggested; manual category changes override suggestions |
| Enter an unfamiliar description | Three exploratory modules, explicit missing-keyword explanation |
| Select General device health | All four modules suggested; description optional |
| Run a live investigation | Real queued/running/completed/partial/failed states; source counts and errors appear; UTC window anchored at start |
| Cancel while a later module is running | Visible cancel control; active child exits, later modules do not run; completed module evidence retained; cancelled coverage and summary limitation |
| Close during collection | Child collection cancelled; no continued scheduling |
| Explore sample investigation | Explicit SAMPLE DATA; no device logs read; three grouped variable Outlook crashes, contextual WER, update/wireless later success, DNS/update timing lead |
| Open a finding | Structured signature, cautious meaning, relevance reason, manual steps, recovery status, related event keys, all original message/XML/details |
| Enable background context | WER/disconnect/DCOM context remains distinguishable from confirmed failures |
| Open Evidence | Retained successes and other context available; search and paging work |
| Mark reviewed / tried, then Save | Notes and activity survive opening from History and restarting the app |
| Rerun an opened investigation | Same session ID; new absolute window; previous counts/window in prior runs; activity retained; detailed evidence replaced |
| Export | Native Save As; full raw evidence, source limitations/errors, snapshot times, activity, notes and correlations present |
| Existing desktop saved-scans.json | Imported with legacy limitations; original file unchanged |

Do not clear a user's existing saved history as part of validation. Use an isolated test profile when validating deletion/storage failures. Review sensitive report contents before sharing.

### Compare with Event Viewer

1. Identify a collected provider, log, event ID, record ID, and UTC timestamp from a finding. Find that record in Event Viewer using the same absolute range. Compare the rendered message and Details → XML with Clearpath. Counts can overlap across queries; Clearpath deduplicates a record by log/provider/record/time and retains collection source names.
2. Check known Application Error 1000 fields: AppName, ModuleName, ExceptionCode, ProcessId. Different ProcessId/message/version fields should group when the signature matches; a different app/module/exception should remain separate.
3. If existing update failures and later successes are available, compare WindowsUpdateClient 20 and 19 for the same updateGuid or known title and compatible revision. Different updates or earlier successes must not mark recovery. Another later failure, even with a different code, must prevent an earlier group from implying the latest attempt succeeded.
4. Compare WLAN 8002 → 8001 or 11002 → 11001 on the same InterfaceGuid/DeviceGuid and SSID within 30 minutes. Different adapters/networks/stages must not mark recovery. WLAN 8003 is disconnection context. A full connection does not prove internet access.
5. Compare app crash and WER events within five minutes for the same app. WER is contextual and should not add another confirmed crash. Check DNS/update timing links against the two-minute rule and limited connectivity codes; the UI must state causation is not established.
6. Compare current network snapshots to read-only Windows adapter/IP/profile views. Do not interpret those snapshots as conditions at a historical failure time.

### Partial and restricted environments

Use devices/profiles that already have missing channels or restricted log access. The app must report source name, error code, readable explanation, and native details while retaining other sources. It must not prompt for elevation or change execution policy. A denied script should produce a module error and allow the next module to run. Shorten the lookback if a cap is reached. Unit fixtures provide cap, timeout, malformed output, and partial-collection cases without modifying the host.

### Validation record

This iteration's automated and local Windows results are recorded below after testing. A single device does not cover every Windows version, provider schema, locale, managed policy, or installer. Those cases remain manual compatibility work.

- All 38 unit tests passed on the Windows development host; all five PowerShell files passed the Windows PowerShell parser.
- A live targeted scan of the three core modules completed with all 12 sources readable. A subsequent general scan completed in about seven seconds with 178 unique events, 20 finding groups, 14 readable source queries/snapshots, and all four modules completed. Counts are a point-in-time observation of this host, not expected values for other devices.
- A real cancellation test used the packaged `resources/collectors` files. Cancellation during the second module retained 55 Application events, marked Windows Update cancelled, and returned a cancelled session.
- Native desktop review confirmed live/general results, explicitly labeled sample events, repeated crash grouping, recovery labels, cautious explanations, related crash/report evidence, and the original-evidence drawer. Review identified and corrected the finding-card layout and service timeout parameter mapping. The rebuilt portable executable was opened and confirmed to start with a blank targeted form, choose the three expected modules from the sample description, and render the corrected cards and sample summary.
- Windows x64 portable and NSIS build targets completed. Broader compatibility checks for restricted policies, missing/disabled logs, localized MSI schemas, actual update retries, and installation on another device remain manual validation steps above.
- After the final rebuild (including installer restart-success handling and automatic progress/result scrolling), Windows Application Control blocked launching the unsigned unpacked executable on this host. No policy bypass or security setting change was attempted. The earlier 0.4 portable UI was validated as described above; the last rebuilt executable needs launch validation on an authorized device or through the organization's signing/allowlisting process. Both final artifacts were produced successfully and their bundled source/resources were checked against the workspace.
