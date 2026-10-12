# Windows validation · Clearpath 0.4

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
