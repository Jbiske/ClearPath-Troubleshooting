# Windows validation - EventTrail 0.8.0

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

## Earlier EventTrail 0.5 checks

Version 0.5.1 makes **General check** the visible default with **Scan this PC**, and shows **Specific problem** beside it. Verify that a fresh scan needs no description and includes all four sources. Switching from a specific incident back to General check must drop the hidden description, incident timestamp, and earlier custom source selection. New investigation resets to general mode and 24 hours. The primary scan action should fit without scrolling at the minimum 840×640 window size. The isolated UI suite now covers these paths in addition to the earlier workflow.

Validation on October 21, 2026: all 62 unit tests and 36 isolated UI checks passed. Default general submission, mode switching with stale specific filters, preserved specific drafts, and primary scan-button visibility at 840×640 were verified. Portable and NSIS 0.5.1 builds completed; packaged HTML, renderer code, and CSS matched the final workspace.

The simplified UI keeps collection options and technical detail collapsed. Validate Findings, Timeline, and Changes separately. A historical problem time must query its absolute ±30-minute window; **Check again** must collect a new rolling window ending now. Detailed earlier evidence, collection errors, and notes must remain accessible for the three retained runs.

Use `npm run test:ui` for isolated sample-only desktop checks and screenshots under `artifacts/ui`. It uses the production renderer/preload with test IPC handlers, an isolated profile, and in-memory history. It never runs real collectors or writes to the user's saved investigations. This does not validate native Save As dialogs or every policy/provider environment.

Manually verify the native unsaved-close choice on an authorized device: **Keep editing** keeps the window and any active collection; **Discard and close** closes it and cancels collection. In-app replacement offers **Save & continue**, **Continue without saving**, and **Keep editing**. Failed saves must leave the current investigation unsaved and open.

Sharing opens a preview first. Summary redaction choices must update that preview; full evidence must clearly say it is unredacted. Export must write exactly the reviewed text.

Validation on October 20, 2026: all 62 unit tests and 27 isolated renderer lifecycle checks passed. Screenshot review covered the start screen, readable evidence drawer, sharing preview, run comparison, event timeline, and 1400/1000/840-pixel window widths with no horizontal overflow. The renderer test deliberately simulates a failed save and confirms unsaved evidence remains open; it checks incident-time requests and rejects future times without collection. Windows x64 portable and NSIS builds completed, and the packaged renderer/backend sources matched the final workspace. The UI tests use fixture data and stubbed storage/export handlers; the native close prompt and Save As dialog remain manual checks.

## Earlier 0.4 validation and compatibility checklist

Use a Windows x64 test device with Windows PowerShell 5.1. Compare existing records rather than deliberately crashing software, disabling networks, uninstalling updates, changing permissions, or weakening execution policy. Controlled installation/update reproduction should be done separately in an authorized disposable lab.

## Automated checks

```powershell
npm ci
npm test
npm run build
```

Tests inject collector responses and failures, so they do not depend on a particular device's logs. They cover varying crash messages, noisy providers, matching and nonmatching successes, failures after success, partial source/module collection, cancellation before/during modules, invalid JSON, correlation windows, unknown identities, preserved raw fields, session notes/runs, and report contents.

Parse all collector files under Windows PowerShell:

```powershell
Get-ChildItem scripts/collectors/*.ps1 | ForEach-Object {
    $parseTokens = $null
    $parseErrors = $null
    [System.Management.Automation.Language.Parser]::ParseFile(
        $_.FullName, [ref]$parseTokens, [ref]$parseErrors
    ) | Out-Null
    if ($parseErrors.Count) { throw ($parseErrors | Out-String) }
    Write-Output ($_.Name + ': syntax OK')
}
```

## Desktop workflow checks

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

## Compare with Event Viewer

1. Identify a collected provider, log, event ID, record ID, and UTC timestamp from a finding. Find that record in Event Viewer using the same absolute range. Compare the rendered message and Details → XML with Clearpath. Counts can overlap across queries; Clearpath deduplicates a record by log/provider/record/time and retains collection source names.
2. Check known Application Error 1000 fields: AppName, ModuleName, ExceptionCode, ProcessId. Different ProcessId/message/version fields should group when the signature matches; a different app/module/exception should remain separate.
3. If existing update failures and later successes are available, compare WindowsUpdateClient 20 and 19 for the same updateGuid or known title and compatible revision. Different updates or earlier successes must not mark recovery. Another later failure, even with a different code, must prevent an earlier group from implying the latest attempt succeeded.
4. Compare WLAN 8002 → 8001 or 11002 → 11001 on the same InterfaceGuid/DeviceGuid and SSID within 30 minutes. Different adapters/networks/stages must not mark recovery. WLAN 8003 is disconnection context. A full connection does not prove internet access.
5. Compare app crash and WER events within five minutes for the same app. WER is contextual and should not add another confirmed crash. Check DNS/update timing links against the two-minute rule and limited connectivity codes; the UI must state causation is not established.
6. Compare current network snapshots to read-only Windows adapter/IP/profile views. Do not interpret those snapshots as conditions at a historical failure time.

## Partial and restricted environments

Use devices/profiles that already have missing channels or restricted log access. The app must report source name, error code, readable explanation, and native details while retaining other sources. It must not prompt for elevation or change execution policy. A denied script should produce a module error and allow the next module to run. Shorten the lookback if a cap is reached. Unit fixtures provide cap, timeout, malformed output, and partial-collection cases without modifying the host.

## Validation record

This iteration's automated and local Windows results are recorded below after testing. A single device does not cover every Windows version, provider schema, locale, managed policy, or installer. Those cases remain manual compatibility work.

- All 38 unit tests passed on the Windows development host; all five PowerShell files passed the Windows PowerShell parser.
- A live targeted scan of the three core modules completed with all 12 sources readable. A subsequent general scan completed in about seven seconds with 178 unique events, 20 finding groups, 14 readable source queries/snapshots, and all four modules completed. Counts are a point-in-time observation of this host, not expected values for other devices.
- A real cancellation test used the packaged `resources/collectors` files. Cancellation during the second module retained 55 Application events, marked Windows Update cancelled, and returned a cancelled session.
- Native desktop review confirmed live/general results, explicitly labeled sample events, repeated crash grouping, recovery labels, cautious explanations, related crash/report evidence, and the original-evidence drawer. Review identified and corrected the finding-card layout and service timeout parameter mapping. The rebuilt portable executable was opened and confirmed to start with a blank targeted form, choose the three expected modules from the sample description, and render the corrected cards and sample summary.
- Windows x64 portable and NSIS build targets completed. Broader compatibility checks for restricted policies, missing/disabled logs, localized MSI schemas, actual update retries, and installation on another device remain manual validation steps above.
- After the final rebuild (including installer restart-success handling and automatic progress/result scrolling), Windows Application Control blocked launching the unsigned unpacked executable on this host. No policy bypass or security setting change was attempted. The earlier 0.4 portable UI was validated as described above; the last rebuilt executable needs launch validation on an authorized device or through the organization's signing/allowlisting process. Both final artifacts were produced successfully and their bundled source/resources were checked against the workspace.
