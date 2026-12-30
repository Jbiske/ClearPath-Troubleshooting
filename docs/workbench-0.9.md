# EventTrail 0.9.0 · Diagnostic Workbench Update

**Windows x64 engineering build, December 30, 2026. Release acceptance is pending.** Both unsigned EXEs were built locally. The portable package and unpacked app started as a standard user on the development computer. The installer has been inspected and extracted. A clean per-user installation, upgrade, removal and organizational approval remain unverified.

## What changed

A technician can start with one of eight symptoms, scope a time window, examine ranked findings alongside linked Windows evidence and record how a check turned out. The case keeps earlier observations for comparison. The new Diagnostics workspace separates EventTrail's own failures from Windows evidence. A denied provider is a coverage gap. A subsequent scan with no matching event cannot resolve a case automatically.

The baseline was local and remote main `0fe78a23359ed0f41f38c0ef34e43f512ceb47d3`. The [December 12 audit](merge-audit.md) documents the original 43 committed conflicts in 14 files, both parents and the reconciliations carried into this release. No unresolved index entries or marker blocks were found on the 0.8.1 baseline. Baseline validation passed 121 tests and 79 renderer checks before the workbench changes.

- [ADR 002 and architecture diagram](adr-002-workbench.md) cover the two helpers, shared versioning and security boundaries.
- [Native source inventory](native-health.md) lists the Windows channels, providers, selectors, hardware fallback and limits.
- [Profile and case analysis](analysis.md) describes deterministic grouping, priorities, recovery, context and uncertainty.
- [Operational diagnostics](operations.md) defines stable error codes, field selection, retention, support bundles and pre-startup triage.
- [Changed files](changes-0.9.md) and the [machine-readable validation record](validation-0.9.json) identify the implementation and the checks actually run.

## Build outputs

The filenames below are relative to `release-desktop`. They are generated locally and excluded from Git. The adjacent `EventTrail-0.9.0-SHA256.txt` identifies the two delivery files.

| Deliverable | Bytes | SHA-256 |
| --- | ---: | --- |
| `EventTrail-0.9.0-Setup.exe` | 156452054 | `75a0dd46cdddf62d5c5b2b28c41754b13b315217fbe35737b64440e2c8f9ec7d` |
| `EventTrail-0.9.0-Portable.exe` | 156238526 | `f7e09b42eb8cbd5167d4ab19bad145693a2ee8f1ddbb9c12a0a80ed970e9c381` |

Windows reported `NotSigned` on both packages, the desktop EXE and both helpers. No signing credentials were used. The per-user NSIS target disallows elevation and preserves user data on uninstall. The portable target requests user execution. Bundle tests checked `asInvoker` manifests, absence of an elevation helper, both embedded ASARs and the exact three-file collector directory. The frozen PowerShell provider exists only in developer tests.

### Reproduction

Use Windows x64, Node 24.16.0, npm 11.13.0, the pinned .NET SDK 10.0.403, Framework 4.8 and this source snapshot. The lockfile pins Electron 44.13.3 and electron-builder 26.15.3. Follow [the build commands](../README.md#build-and-verify). Use a second clean source tree and repeat `npm.cmd ci`, `npm.cmd run build` and `npm.cmd run smoke:bundle`. A local SDK can be selected with `EVENTTRAIL_DOTNET`. Use a standard account for the additional live collector checks.

For the repeat build, source files were copied into a fresh directory without the first tree's Git metadata, dependencies, generated files or previous outputs. Both builds used locked restores and the same local SDK. Tool download caches and the host were shared. The smoke test computed a sorted relative path and SHA-256 manifest for the full unpacked distribution. Both runs produced these digests.

| Input to comparison | SHA-256 |
| --- | --- |
| Entire unpacked tree, 76 files | `d31713208241de391abb0064a9e4d9dbed4bb99e83497deda80c793650139dfb` |
| `app.asar` | `d50a746a5ebe5d58c8f1ddb36b0872ec7b717a4a601abfc48d8735d3a2977d86` |
| `EventTrail.Collector.exe` | `7364059d4bf31aeb3440a83a2b084be5f405594dd3816713d8fa3fdf552c9835` |
| `EventTrail.Performance.exe` | `d7b5b75e15151724893182e3b82c2266a4c53c273e10f49d3f729e83b69c6e32` |

The repeat Setup and Portable outer file hashes differed. Both contained the expected ASAR and helper bytes. This establishes reproducibility of the unpacked application on this host. Byte-for-byte repeatability of NSIS wrappers and independent-host reproduction remain unverified. Both sets of hashes are in [validation-0.9.json](validation-0.9.json).

## Test and deployment record

All results below refer to a Windows x64 development computer on build 26300. The renderer harness uses the real sandbox and preload with controlled data. Rejected IPC requests, simulated write errors and partial results are deliberate fixture scenarios.

| Check | Observed result |
| --- | --- |
| Source gate and whitespace | Passed conflict marker, JS syntax, duplicate JSON member, JSON parse and Git whitespace checks |
| Locked installs and native builds | Passed. Investigation published self-contained for win-x64. Framework helper compiled with zero errors and zero warnings |
| `npm.cmd test` | 149 passed, 0 failed, 0 skipped. Includes native Windows tests and controlled error, security, history and filesystem fixtures |
| `npm.cmd run test:ui` | 135 passed, no renderer errors. Navigation, filters, selection, keyboard tabs, profile selection, notes, verified resolution, empty and error states, cancellation, export review, simulated tool and cleanup actions, compact sizes and theme checks |
| `npm.cmd run smoke:bundle` | Passed twice. Compared 44 desktop, library and public files to ASAR. Checked helper bytes and versions, 13 investigation self-test groups, five health sources, performance self-test and startup through an isolated Electron host |
| Former provider vs bundled native health | Two controlled scenarios, four original sources and 72 detail fields matched. The live parity exercise compared 29 stable fields before retiring the runtime script |
| `npm.cmd run test:collector -- --bundled` | Passed with a standard token. The 24-hour scan retained 275 selector results. Network and health cancellation stopped their child processes. The Restricted test child ran native checks. Policy scopes were unchanged |
| `npm.cmd run test:operations -- --live` | Passed with a temporary profile. Both helpers launched, an invalid sender and invalid operations were rejected, preflight cancellation worked, logs recorded shutdown, and the single-use reviewed JSON matched the file saved through a test dialog stub. A live slow profile returned a partial case, 25 source rows, eight observations and one in-memory verification entry |
| Direct process launches | Unpacked desktop and portable EXEs each created an EventTrail window, loaded both histories, completed both helper checks and closed normally with exit code 0 and a shutdown log. Windows were started hidden with new disposable user-data directories and closed after initialization |
| Hosted CI | [GitHub Actions run 52540483874](https://github.com/Jbiske/ClearPath-Troubleshooting/actions/runs/52540483874) succeeded on the 0.8.1 base. The revised workflow steps ran locally. No branch was pushed and no hosted 0.9.0 run has occurred |
| Pending acceptance | No clean VM installation, shortcut launch, upgrade, uninstall, administrator comparison, manual native save dialog, actual user cleanup, exhaustive keyboard or screen reader test, or organization-wide trust validation |

During the verification cycle a stale collector omitted the new device selector. Rebuilding both helpers fixed the mismatch. The live IPC smoke now checks the complete provider count and rejects helpers returning invalid data. A cancellation test also initially stopped at a valid unsaved-case prompt. The test now explicitly checks and handles that prompt before cancelling. An initial direct launch inherited the editor's `ELECTRON_RUN_AS_NODE=1` and exited early. Project launchers now clear it only in their own environment. Final direct tests used a normal desktop child environment. This development flag and the earlier policy blocks have distinct evidence.

### Coverage and limits

| Investigation module | 24-hour selector results | Fully read | Partial |
| --- | ---: | ---: | ---: |
| Applications | 120 | 3 | 0 |
| Windows Update | 34 | 3 | 0 |
| Networking | 24 | 5 | 1 |
| System including native health | 97 | 10 | 1 |

This is 21 complete reads and two partial reads across 23 named sources. The 275 results are before cross-query deduplication. They are neither a finding count nor a claim of complete log coverage. The current IP configuration lacked some fields. Storage returned disk evidence while the reliability counters reported permission denial (`0x80041003`).

Preflight tests these sources and ten performance areas. The last run read 28 of 33 fully. Current IP configuration, storage, the current Windows Update sample and the temporary-file estimate were partial. Disk activity was unavailable after returning data in an earlier 29-of-33 run. Only storage reported access denial. The performance sources are CPU, memory, drive capacity, disk activity, uptime, startup entries, restart indicators, update records, drive health and a bounded temporary-file estimate. A sample describes its collection time. No background polling, active network probe or automatic repair was introduced.

## Workbench gallery

These are Electron screenshots from the renderer harness, using illustrative evidence, synthetic host metadata and mock operational entries. They contain no captures of the technician's live Windows events. The available attachment supplied a written description of Concept 5. The image itself was absent, so visual comparison is against the specified structure and palette.

| Workspace | Design and workflow |
| --- | --- |
| [Overview](screenshots/overview.png) | Fixed navy sidebar, compact finding counters, ranked checks, resource strip, collector status and selectable horizontal timeline |
| [Investigate](screenshots/investigate.png) | Case header, linked findings, event evidence, recommended checks and verification. [Specific problem form](screenshots/specific.png) |
| [Event Logs](screenshots/event-logs.png) | Bounded evidence table with local dates, sorting and filters for the current case |
| [Performance](screenshots/performance.png) | Labeled short samples and interpreted readings. [Separate cleanup preview](screenshots/cleanup.png) |
| [Device Health](screenshots/device-health.png) | Capacity and reliability evidence with current inventory and provider limitations |
| [Diagnostics](screenshots/diagnostics.png) | Application readiness, provider access, operational search, details and support export |
| [Saved Cases](screenshots/saved-cases.png) | Search, case status, earlier runs, notes and separate performance history |
| [Settings](screenshots/settings.png) | Theme, default scope and local data controls |

The shared stylesheet uses Segoe UI, dark surfaces, blue selection and restrained severity colors. [Light startup](screenshots/light-start.png) shows the uncollected state. [Compact layout](screenshots/compact.png) shows the reflow at 840 × 640. Raw details are available on demand. The 135 checks exercise representative workflows. A complete accessibility assessment and every combination of native controls, locales and DPI remain manual work.

## Security and deployment gates

On December 29, this host recorded Code Integrity enforcement events 3077 for the earlier 0.8.1 setup (records 739, 754 and 759), desktop (744) and a performance helper attempt (749). The accompanying 3033 records alone would be insufficient to attribute a block. [Microsoft's event documentation](https://learn.microsoft.com/en-us/windows/security/application-security/application-control/app-control-for-business/operations/event-id-explanations) describes the difference. A successful launch on this host does not certify another host's trust policy. Review [external triage](operations.md) if startup fails before EventTrail can write a log.

1. Supply the package hashes, publisher identity, intended paths and runtime inventory to the organization's application-control owner. Use its approved certificate and protected signing service to sign the helpers and desktop before packaging, then the installer and portable wrappers. Review the unsigned build configuration and enable release signing in that controlled pipeline. Timestamp signatures and verify every shipped executable with the organization's trust chain and [Microsoft SignTool](https://learn.microsoft.com/en-us/windows/win32/seccrypto/signtool). Recompute hashes and repeat extraction, startup and compatibility checks after signing. A renamed unsigned file cannot establish publisher trust.
2. Use an approved clean Windows x64 VM with Windows 10 or later and the required Framework runtime. Confirm organizational support for the specific OS and build. No SDK, Node, separate .NET 10 installation or script-policy exception should be needed at runtime. Under a standard account verify setup, absence of elevation prompts, shortcuts, both startup paths, cancellation, blocked or missing helpers, partial WMI access, support preview, case save/reopen and export. Preserve security settings. Record the exact Windows errors, policy events and coverage gaps.
3. Upgrade a copy of 0.8.1 data, check both histories and uninstall without losing them. Test managed devices, localized providers, absent and multi-battery hardware, disk controllers and denied or timed-out providers. English service recovery matching and incomplete hardware counters limit inference. Report redaction is best effort, full evidence is unredacted, and a copied event may contain sensitive identifiers.
4. The initial dependency audit reported 12 findings. Updates within the existing release lines included Electron 44.13.3 and cross-spawn 7.1.2. The final full npm audit reported **one high and seven moderate** findings in development tooling, including `tar` 7.5.24. The production-dependency-only audit reported zero. That narrower check excludes the packaged Electron runtime and cannot establish overall security. Evaluate compatible build-tool upgrades in a separate vetted build. No forced major-version overrides or policy changes were used.

**Recommended next milestone** — A signed Windows deployment candidate, with an approved standard-user VM acceptance report, reviewed build-tool dependencies, tested upgrades and a successful hosted run for the actual candidate commit.
