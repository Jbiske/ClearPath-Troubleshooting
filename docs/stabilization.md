# EventTrail 0.8.1 stabilization record

This page preserves the historical 0.8.1 checks, results and release decision. For 0.9.0 see the [workbench validation record](workbench-0.9.md) and [architecture decision](adr-002-workbench.md).

**Release acceptance is pending.** Automated tests, two Windows x64 builds and live collector checks passed on December 29, 2026. Windows Application Control blocked a direct launch of the unsigned unpacked desktop executable. No policy change, elevation or exception was requested. Installer execution and direct desktop launch still need an approved Windows VM. The UI redesign remains deferred.

The starting point was the December 12 merge at `8aa0edc7659d09642cc4f00a584cb52f27738c36`, verified against remote `main`. These results cover the local stabilization changes on top of that commit. See the [43-block conflict inventory and parent comparison](merge-audit.md) and [collection decision](adr-001-collection.md).

## What ran

The host was Windows x64 build 26300, using a non-elevated token, Node 24.16.0, npm 11.13.0, Electron 44.7.0, electron-builder 26.15.3 and SDK 10.0.403. The machine had runtimes but no installed SDK. A Microsoft SDK archive was checked against the release metadata SHA-512 and unpacked under ignored `.tools/dotnet` for this workspace. The .NET Framework release registry value was 534296.

| Check | Observed result |
| --- | --- |
| Git and source checks | No unmerged paths, remaining marker lines or whitespace errors. All 48 JS, MJS and CJS files passed syntax validation. Five JSON files parsed with duplicate-key detection. The workflow YAML parsed locally. |
| Clean dependency install | `npm.cmd ci --no-fund --no-audit` installed 284 packages in a separate source directory. Both projects restored with locked NuGet packages. npm printed deprecation warnings for transitive tooling. |
| `npm.cmd test` | **121 passed, 0 failed, 0 skipped**. Includes Windows PowerShell provider fixtures, injected permission and policy failures, cancelled collection, history, reports, IPC, startup configuration and performance safety. |
| Native test executable | **20 passed, 0 failed**, also invoked by the Node suite. Deletion, hard-link, junction, ACL and lock tests used a new owned fixture tree. No user's temporary files were cleaned. |
| `npm.cmd run test:ui` | **79 passed** with the real renderer and preload, isolated user data and simulated IPC. Deliberate collection and save rejections produced expected test logs. |
| `npm.cmd run build` | Compiled both helpers and built x64 NSIS and portable packages with publishing disabled. The final MSBuild summary reported zero warnings and zero errors. |
| `npm.cmd run smoke:bundle` | Passed in both locations. Compared 38 production files against ASAR, verified the resource allowlist and extracted matching resources from both wrappers. Checked three asInvoker manifests and absence of the elevation helper. Ran all 12 investigation self-test groups with unavailable .NET roots, the performance protocol self-test and four mocked health sources including access denial. |
| Startup integration | Electron loaded the production ASAR entry point, preload and renderer with fresh temporary user data. Real IPC returned the version, four-category plan and two empty histories. No Node access was exposed to the renderer. This test uses the Electron test host. A separate direct launch attempt of `win-unpacked/EventTrail.exe` was blocked by Application Control during stabilization. Direct launch of the final build remains unverified. |
| `npm.cmd run test:collector` and `npm.cmd run test:collector -- --bundled` | Both passed as a standard user. Both returned 118 event rows across four modules in the final 24-hour checks. The Restricted child collected 45 application rows. The active native child exited on cancellation. All five execution-policy scopes were unchanged. |
| CI | The Windows workflow is in the working tree. Local equivalents ran. No hosted GitHub Actions run was triggered. |

### Live source coverage

These counts describe this host and time window. They count returned rows before cross-source deduplication. No raw events, hardware identifiers or saved investigations are included in this record.

| Module | Event rows | Snapshot sources | Fully read sources | Partial sources |
| --- | ---: | ---: | ---: | ---: |
| Applications | 45 | 0 | 3 | 0 |
| Windows Update | 8 | 0 | 3 | 0 |
| Networking | 10 | 3 | 5 | 1 |
| System and device health | 55 | 4 | 4 | 2 |
| Total | 118 | 7 | 15 | 3 |

An additional general scan through `collectInvestigation` using packaged resources returned **partial**. IP configuration and battery readings had incomplete fields. Storage health had a permission denial with usable data retained. All 11 historical and seven current sources had coverage entries. A separate Restricted PowerShell fixture was blocked and classified as a policy failure. The application never changes PowerShell execution policy.

## Reproduce the build

Use a clean Windows x64 checkout containing these changes with the tool versions above. The SDK can also be on PATH or selected with `EVENTTRAIL_DOTNET`. The build needs access to its package and Electron tool caches or their download sources.

```powershell
node scripts/check-source.mjs
npm.cmd ci --no-fund --no-audit
npm.cmd test
npm.cmd run test:ui
npm.cmd run build
npm.cmd run smoke:bundle
```

Repeat in a second directory without copying dependencies or build outputs. Compare the `Unpacked files` digest emitted by the bundle check. It hashes the sorted list of relative paths and SHA-256 file digests for the entire unpacked distribution. The smoke test also verifies the embedded ASAR and collector resources against the unpacked tree. Live scans are separate and optional.

The local checkout and a fresh copy outside the repository used the same SDK, Windows host and download caches. The copy had no original Git history. The initial comparison exposed inferred repository metadata and a checkout-specific .NET informational version. Explicit repository metadata, stable line endings and a common assembly version removed those differences. The final comparison matched **all 77 unpacked files** and the **155,473,768-byte embedded 7z payload** in both formats across both builds. The outer EXE wrappers differed byte-for-byte. Their individual hashes identify these builds only.

| Shared artifact | SHA-256 |
| --- | --- |
| Unpacked file manifest | `3e55f59adb5362e5c4373c4a59ffa9eee962e42a86e1f5e910f682e55a95820f` |
| Embedded 7z application payload | `cd4f0873bc1d99d92f26a556ebdbef19c8e131a16fc8e85088d3cbea4be0884f` |
| app.asar | `f670627465c747db7fe9e8126482d1c7f3e36fa042cb2b71792a2b3e65e88836` |
| EventTrail.Collector.exe | `cee5876249e1416e51f471bea7146850424adb31157cdb0e0f672b20d099eee2` |
| EventTrail.Performance.exe | `b20728f88e58b6419783f1d821c125f663ce4d64dc0266b2a8b548ed27a15f14` |
| EventTrail.Performance.exe.config | `051099983b896673909e01a1f631b6652abb88da95c9f06f3efef4be033091fa` |
| health.ps1 | `a9a26eaec523c75691b676f6ef7de4c2e7d891cb84d28c0381511af787e0f170` |

| Output under release-desktop | SHA-256 |
| --- | --- |
| EventTrail-0.8.1-Setup.exe | `6b887bee0e5d1f978c18cdd25ca18e04eb5f16a6bab0a1fa06e4322d8731fbc7` |
| EventTrail-0.8.1-Portable.exe | `227450d8b179110677cc04a0c5b6430ab28e33fb71a805d2817dca5e15bef6fd` |
| Independent Setup rebuild | `36905060bf3f2bc6bff7998578059d0d65e015d7f5d3478d675d16d8f212e9f1` |
| Independent Portable rebuild | `7b1c1ec4099eddbe6432a725fb6f03cf151602c0d7a94b07725914dbcd2d7916` |

## Outstanding risks and Windows VM checks

1. **Application Control and installation.** Use an approved standard-user Windows VM with the organization's normal controls. Verify the per-user NSIS install, shortcuts, direct launch, second-instance handling, portable startup, upgrade, uninstall and retention of existing Clearpath data. The desktop and helpers are unsigned. Use the organization's release-signing process where required. Keep protections in place.
2. **Clean runtime and restricted users.** Test without Node, SDK or a separately installed modern .NET runtime. Verify performance with .NET Framework 4.8 and check failure messaging when unsupported. Verify missing and restricted logs, device script policy blocks, denied hardware counters and missing helper files. Confirm unaffected modules continue and permissions remain unchanged.
3. **Interactive behavior.** Check native Save As and discard dialogs, cleanup preview/decline/confirmation on disposable test fixtures, settings links, Task Manager and closure during a live scan. The UI suite stubs these actions. Run a full real workload check on suitable test hardware. Local native performance testing included cancellation and isolated safety cases.
4. **Provider differences.** Exercise localized or unavailable counters, redirected profiles, multiple processor groups, multi-battery and battery-free hardware, and different storage providers. No single development host establishes compatibility.
5. **Build environment.** During intermediate verification, NSIS uninstaller generation and a temporary-directory performance launch each encountered `spawn UNKNOWN`. Subsequent ordinary builds and smoke checks passed. The cause was undetermined. Keep these distinct from the explicit desktop policy block. Hosted CI and independent-machine reproducibility remain unverified.

## Changed files

Paths below are relative to the repository root. Generated installers, local SDK files, logs and build outputs are ignored.

| Area | Files |
| --- | --- |
| .github | `.github/workflows/stabilization.yml` (new) |
| Root | `.gitattributes` (new), `.gitignore`, `global.json` (new), `package-lock.json`, `package.json`, `README.md`, `Start-Clearpath.cmd`, `Start-EventTrail.cmd` |
| collector | `collector/app.manifest`, `collector/CollectorModels.cs`, `collector/EventCollector.cs`, `collector/EventTrail.Collector.csproj`, `collector/NetworkCollector.cs`, `collector/packages.lock.json` (new), `collector/performance/EventTrail.Performance.csproj` (new), `collector/performance/packages.lock.json` (new), `collector/performance/Program.cs` (new), `collector/PerformanceCollector.cs`, `collector/Program.cs`, `collector/tests/NativeTests.cs` |
| desktop | `desktop/main.mjs` |
| docs | `docs/adr-001-collection.md` (new), `docs/merge-audit.md` (new), `docs/performance.md`, `docs/stabilization.md` (new), `docs/windows-validation.md` |
| lib | `lib/analysis.mjs`, `lib/collect-investigation.mjs`, `lib/collector-contract.mjs` (new), `lib/collector-runner.mjs`, `lib/health.mjs`, `lib/modules.mjs`, `lib/native-runner.mjs`, `lib/performance-analysis.mjs`, `lib/performance-policy.mjs` |
| public | `public/health.js`, `public/index.html`, `public/report.js`, `public/workspace.css` |
| scripts | `scripts/build-collector.mjs`, `scripts/build-desktop.mjs`, `scripts/check-collector.mjs`, `scripts/check-source.mjs` (new), `scripts/collectors/health.ps1`, `scripts/collectors/system.ps1` (removed), `scripts/run-ui-smoke.mjs`, `scripts/smoke-bundle.mjs` (new), `scripts/startup-smoke.cjs` (new), `scripts/ui-smoke.cjs` |
| test | `test/health-collector-fixture.ps1`, `test/health.test.mjs`, `test/native-runner.test.mjs`, `test/performance.test.mjs`, `test/stabilization.test.mjs` (new) |
