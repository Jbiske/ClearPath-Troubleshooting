# EventTrail 0.9.1 · Advanced Diagnostics & Guided Troubleshooting

Windows x64 engineering build, December 31, 2026. **Unsigned. Deployment acceptance pending.**

## Executive summary

A technician can select a finding, run one of 11 supported read-only checks, examine evidence for and against an explanation and record a verification outcome. Each check retains its own time, source coverage and assessment. A new timeline combines the original Windows records with investigation activity. No automatic resolution, elevation, startup probe, cloud analysis or background recording was added.

The work started from a verified clean main at `2dcc4898387f7bb53cc6bdc327319c05b4146b3f`. The [review and plan](review-0.9.1.md) identifies the original gaps. The two collectors, case directory, cleanup safeguards and workbench layout are retained. The supplied brief contained text only. Visual comparison used the earlier workbench screenshots and the written Concept 5 criteria. Changes are local and uncommitted.

| Engineering record | Scope |
| --- | --- |
| [Architecture decision, diagram and inventory](adr-003-guided.md) | Check IDs, request and output contract, retained history, limits, strength and uncertainty |
| [Source and accuracy review](accuracy-0.9.1.md) | Provider and channel matching, crash and hang metadata, update revisions, services, WHEA and code references |
| [Performance](performance-0.9.1.md) | Sampling, trends, process deltas, pressure thresholds and native validation |
| [Network and application metadata](network-0.9.1.md) | Confirmation, reachability boundaries, per-process rate limit and registry matching |
| [Operational logging](logging-0.9.1.md) | Seven-day retention, 25 MiB budget, error categories, file identity and remaining threats |
| [16-scenario matrix](scenarios-0.9.1.md) | Expected and observed results, gaps, false-positive and false-negative risks, follow-ups |
| [Validation data](validation-0.9.1.json) and [modified files](changes-0.9.1.md) | Host and dependency versions, individual UI checks, aggregate live readings, source manifest and repeat build hashes |

## Local test evidence

The Windows 11 Home build 26300 development host used Node 24.16.0, npm 11.13.0 and .NET SDK 10.0.403. Live operation and collector tests verified standard permissions. No policy exception or change to Windows execution settings was made.

| Check | Observed result |
| --- | --- |
| Original baseline | 149 Node tests and 135 renderer checks passed before editing. [Hosted push 52786166025](https://github.com/Jbiske/ClearPath-Troubleshooting/actions/runs/52786166025) completed successfully for **0.9.0**. |
| Source review | No unmerged index entries. Conflict, JavaScript syntax and JSON checks passed. The [December merge audit](merge-audit.md) remains historical evidence. |
| Locked installation | npm ci restored 284 packages. Both native Release projects restored with locked files. |
| Node | 202 passed, zero failures, cancellations or skips. The fixture matrix is a subset of this suite. The .NET Framework native test binary also reported 22 assertions passed. |
| Electron renderer and preload | 151 checks passed with no renderer errors on the final dependencies. Includes progress, cancellation, narrow layout, duration, symptoms, case history, export privacy, linked timeline and network refusal. Deliberate fixture failures print expected IPC errors to the test log. |
| Development main process | Offline and live operations smoke passed. Temporary case save, open and clear worked. A second renderer was refused. An invalid check was rejected, overlapping performance collection was blocked and a guided check was cancelled. Support export used a disposable dialog stub. Shutdown was logged. |
| Real preflight | Final run fully read 27 of 33 sources. Storage health and processor showed partial access denials. IP configuration, Windows Update, disk activity and temporary file estimates were partial without confirmed denial. A prior run fully read 28 of 33. The extra gap on the final run was disk activity. |
| Real slow profile | A one-hour case returned 25 sources and eight current readings, with partial coverage. A verification entry was accepted. Its storage follow-up had partial coverage. |
| Local guided checks | All eight local operations returned valid records with the packaged helpers. Application metadata, application reports, update history and stability completed. Processor and storage had permission limits, IP configuration was incomplete and capped, and the retained services reached a cap. Application matching used a synthetic nonexistent executable. The case was in memory only. |
| Packaged event collector | Over 24 hours, 108 Application, 13 Update, 42 Networking and 37 System records across module reads, before cross-module deduplication. Two sources were partial. The restricted child test read 108 Application records, passed 15 self-tests and left execution policy scopes unchanged. Event and health cancellation terminated child processes. |
| Packaged network helper | One connection to an ephemeral loopback listener, zero bytes of application data, five malformed requests rejected and a local registration read. No external destination, DNS lookup or live gateway probe was used for this test. |
| Native health parity | Two controlled scenarios, four legacy sources and 72 fields. Real translated Windows messages and firmware-specific behavior remain separate tests. |
| Bundle | Both builds passed extraction, comparison of 57 app source files, archive startup, helper resource checks, 15 investigation self-test groups, performance self-test and five health sources. The desktop and both helpers requested asInvoker. No elevation helper was found in the final unpacked tree or either embedded payload. |
| Direct launch | Both the final portable EXE and unpacked desktop started with separate fresh profiles on this host. Each reported 0.9.1, startup and diagnostics, zero logged errors, ET-SHUTDOWN and exit code 0. Each test closed only its own window. |
| Hosted candidate | **No hosted 0.9.1 result.** The modified workflow has not been pushed. It adds a bundled loopback and registration check. The baseline workflow result applies only to the baseline. |

During development, a support preview close handler was guarded against a stale close event. A later renderer run exposed a saved-case filter still active from a previous test. The harness now clears those filters before verifying the new case. The controls and history checks passed on the final reruns.

## Artifacts and reproducibility

The files below are in the local `release-desktop` directory. Windows returned NotSigned for both packages, the desktop executable and both native helpers. The two EXEs below are the final builds using the pinned packaging tools.

| File | Bytes | SHA-256 |
| --- | ---: | --- |
| EventTrail-0.9.1-Portable.exe | 156266612 | `3d5115327addc242fb76468dce113ef9c8758336259ca0ac85e3432af1ea0c21` |
| EventTrail-0.9.1-Setup.exe | 156480232 | `05053f5338b1fb33dee382689cf2fd21093320ea705b59e892d40539729c715c` |

Rebuild from the complete working tree using the versions above, with the SDK on PATH or EVENTTRAIL_DOTNET set to its absolute executable. Build inputs include newly added source files outside the original commit. The [validation JSON](validation-0.9.1.json) lists 83 source, configuration, asset and build files. Its input digest uses sorted relative paths, each line consisting of the lowercase SHA-256 of the exact file bytes, two spaces, the slash-separated name and a line feed, then SHA-256 of the complete UTF-8 list.

```powershell
node scripts/check-source.mjs
npm.cmd ci
npm.cmd test
npm.cmd run test:ui
npm.cmd run build
npm.cmd run smoke:bundle
node test/health-parity.mjs release-desktop/win-unpacked/resources/collector/EventTrail.Collector.exe
npm.cmd run test:operations
Get-FileHash -Algorithm SHA256 -Path release-desktop/EventTrail-0.9.1-*.exe
```

For approved standard-user Windows testing, the following commands read local sources or exercise a loopback listener. They do not install the application.

```powershell
npm.cmd run test:operations -- --live
npm.cmd run test:collector -- --bundled
node scripts/check-guided.mjs
node scripts/check-network.mjs release-desktop/win-unpacked/resources/collector
```

A second fresh directory received the source files including untracked additions, excluding documentation, build output and dependencies. It ran npm ci, locked native restoration, build and smoke independently with the same SDK and caches. Both unpacked payloads contained 76 files with digest `d67ce4e75ab66020575d0b85e4e1f872d7c02b9949e88ab3b3f0befe309c34a2` using the [bundle manifest algorithm](../scripts/smoke-bundle.mjs). The ASAR hash was `a6f972405f24da911a1930df8966a4e7aa93d72b9448dc847a31b1bf79cdbf2f`. All collector hashes matched. Both outer executable hashes differed between builds. This demonstrates reproducibility of the unpacked payload on this host. Exact-byte repeatability of the self-extracting wrappers and cross-host reproducibility remain unverified.

## Dependency and security review

- Electron moved from 44.13.3 to 44.13.4. It ships in the app even though npm lists it under development dependencies. An empty production dependency audit cannot attest to Chromium, Node, Windows or the embedded .NET runtime.
- The transitive js-yaml lock moved from 4.3.2 to 4.3.3 after the audit identified a new high-severity item. Final npm audit reported seven moderate items and one high item across the build tree. npm audit --omit=dev reported zero. The affected packages were tar (high), minimatch, semver, @electron/universal, app-builder-lib, dmg-builder, electron-builder and electron-builder-squirrel-windows. Some entries represent affected dependency chains. Treat archive handling on the build machine as exposed. Restrict builds to trusted inputs and review available patches.
- Isolated packaging trials used 26.18.0 and 26.18.1. The minor upgrades and a non-forced lockfile audit repair did not clear the eight remaining findings. A 26.18.1 build included resources/elevate.exe despite the per-user installer settings. The safety gate rejected it. Both builder packages remain at 26.15.3. The final build overwrote those rejected outputs. Smoke now explicitly extracts and checks both package payloads as well as the unpacked directory. No forced major changes or security exceptions were used.
- The SDK package vulnerability query including transitive dependencies reported no vulnerable packages on either project from the configured NuGet source. This is a point-in-time package advisory check. Keep the bundled .NET runtime and installed .NET Framework patched independently.

## Screenshots

These are sandboxed renderer fixtures. The UI harness supplies synthetic observations and a simulated clock interval for each measurement. A guided fixture can complete faster than its simulated sample. No desktop identifiers from live collection are included.

| Workspace | View |
| --- | --- |
| Guided check and assessment | [Desktop](screenshots/0.9.1/guided.png) · [840 by 640](screenshots/0.9.1/guided-840.png) |
| Network diagnostics | [Explicit TCP destination before confirmation](screenshots/0.9.1/network.png) |
| Performance | [Sample interval, chart and symptom](screenshots/0.9.1/trends.png) |
| Evidence | [Inspector](screenshots/0.9.1/03-evidence-details.png) · [Timeline](screenshots/0.9.1/timeline.png) |
| Operations and history | [Correlated log controls](screenshots/0.9.1/diagnostics.png) · [Saved cases](screenshots/0.9.1/history.png) |

## Deployment gates and next milestone

No approved disposable VM or authorized signing credentials were supplied. The installer was built and inspected. **Clean installation, upgrade and uninstall were not executed.** Existing local applications and user profiles were left in place. The development-host checks do not establish enterprise deployment readiness.

1. Have the authorized publisher sign and timestamp the helpers, packaged desktop, uninstaller, installer and portable executable in the approved build pipeline. Protect signing credentials outside the repository. Verify the resulting signatures and certificate chain with [Microsoft SignTool](https://learn.microsoft.com/en-us/windows/win32/seccrypto/signtool). Rebuild the verification manifest for signed payloads and repeat the gate with those exact files.
2. Submit publisher, hashes, runtime inventory and intended per-user locations to the application-control owner. On a block, retain the exact message, timestamp, version, path, hash, token and corresponding [App Control events](https://learn.microsoft.com/en-us/windows/security/application-security/application-control/app-control-for-business/operations/event-id-explanations). Preserve policy and endpoint controls.
3. In an approved clean Windows VM use a standard account with normal restricted PowerShell policy, supported .NET Framework and no separately installed modern .NET. Test installation, first and shortcut launches, portable extraction, both collectors, preflight, cancellation, real report and support save dialogs, save and reopen after restart. Exercise missing runtime behavior in a suitable separate image.
4. Test upgrades from 0.8.1 and 0.9.0 with pre-existing histories and compare retained evidence and notes. Check uninstall and expected user-data retention. Verify scaling, keyboard use, localized records, battery and storage readings, and approved network fixtures for DNS, ICMP filtering, refusal, timeout and cancellation. Direct resolver comparison and full routing diagnostics remain outside this release.
5. Require a passing hosted run for the exact candidate, review residual dependency exposure and validate signed artifacts. The next milestone is a signed deployment candidate backed by the clean-VM acceptance report.
