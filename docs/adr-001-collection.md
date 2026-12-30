# ADR 001 — Collection protocol v1 with separate Windows helpers

This historical decision was accepted for EventTrail 0.8.1 on 2026-12-29. The [0.9.0 architecture decision](adr-002-workbench.md) updates the runtime health path, source inventory and packaging. The script, four-file bundle and 18-source count below apply to 0.8.1. See the [0.9.0 validation record](workbench-0.9.md) for current release gates.

## Context

In the [December 12 merge](merge-audit.md), both parents supplied a project, entry point and installer resource named `EventTrail.Collector.exe`. The two input formats, cancellation rules, runtime dependencies and authority over files differ. Selecting either implementation for both callers could make a working desktop silently lose half its evidence.

## Decision

Use a single desktop collection contract with two named, separately compiled executables. Keep investigation read-only. Keep the existing Framework serializer, performance counters, Windows file handles, ACL checks and cleanup tests in the performance project. Porting those APIs and changing serialization during stabilization would require a new safety review of the destructive operation. A single general command dispatcher would also expose cleanup to the investigation process.

| Component | Runtime and input | Response and limits |
| --- | --- | --- |
| `EventTrail.Collector.exe` | Self-contained .NET 10, win-x64. Six CLI arguments for `--module`, `--start-utc`, `--end-utc`. Allows applications, windows-update, networking and system. Also accepts standalone `--version` or `--self-test`. | One UTF-8 JSON object for a module. Nonzero exits return structured stderr. The parent enforces 75 seconds and 24 MiB. Cancellation terminates the active helper. |
| `health.ps1` | Fixed Windows PowerShell path with `-NoProfile -NonInteractive -File` and the bundled script path. Only the system module starts this independent child. Existing policy applies. | Same v1 shape with four current snapshots and an empty event array. The child has its own 75-second and 24 MiB limits. The battery report fallback uses a unique temporary XML file with a 10-second process limit. |
| `EventTrail.Performance.exe` and its `.exe.config` | .NET Framework 4.8 x64. No CLI arguments. A single UTF-8 JSON line selects `performance.collect`, `temp.preview`, `temp.clean` or the offline `self-test`. Only cleanup accepts a candidate array. | Newline-delimited progress and a terminal result or error. Input line limited to 1,048,576 characters, output to 8 MiB, default operation timeout 60 seconds. A subsequent `cancel` line requests a partial result. Terminate after a 2.5-second grace period. |

`lib/collector-contract.mjs` fixes filenames, paths and integer `protocolVersion: 1`. Investigation and health results and performance request/response frames carry that version. Reject missing or incompatible versions. An incompatible change requires a protocol bump, updated validators, native fixtures and package smoke checks together. The desktop product version comes from `package.json` and is embedded in both assemblies. The on-disk investigation schema stays at v2 and performance history stays at v1.

## Evidence and failures

The main process validates input and uses absolute paths without a shell. No symptom text, arbitrary command or user-provided executable path reaches the helpers. The sandboxed renderer has fixed IPC methods. The main process checks the sender, main frame and document URL. It serializes investigations and performance work.

| Module | Historical event sources | Current snapshots |
| --- | ---: | ---: |
| Applications | 3 | 0 |
| Windows Update | 3 | 0 |
| Networking | 3 | 3 |
| System and device health | 2 | 4 |

The runner checks the expected names, module identities, snapshot shape and retained counts. A general investigation accounts for **18 sources**. A successful empty query is valid. Missing, denied, timed-out, capped, cancelled or malformed sources remain identifiable. If only one system child succeeds, keep its evidence and report the other child's failure against each affected source. Never infer a missing battery, healthy disk or resolved issue from a failed read. Previously completed modules survive cancellation.

The performance service retains the authoritative preview for five minutes. Cleanup requires a matching session, validated sizes and totals, explicit native confirmation and revalidation by handle. Cleanup cannot be invoked through investigation arguments. Forced interruption may leave completed deletions. See [performance safeguards](performance.md).

## Build and consequences

The pinned SDK publishes the investigation helper and builds the Framework helper with locked reference assemblies. Explicit compile lists prevent cross-project entry points and fixture code from leaking into production. Development uses `artifacts/collector/win-x64`. Packaged builds use `process.resourcesPath/collector`, outside ASAR. Only the four files above are staged for distribution. The native test binary lives in `artifacts/collector/tests`.

All three application executables request `asInvoker`. The portable launcher uses the user token. NSIS defaults to per-user installation with elevation disabled. The build never publishes. Application Control may reject unsigned executables, and script policy can limit device health. There is no automatic retry with higher privileges, policy change or fallback to legacy event scripts. A user who cannot run a helper can still review retained evidence when the desktop itself is permitted.
