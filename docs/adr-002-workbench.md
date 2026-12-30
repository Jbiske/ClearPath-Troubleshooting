# ADR 002 · Diagnostic Workbench Update

**Accepted for implementation in EventTrail 0.9.0. Deployment acceptance is pending.**

## Context

The [December merge audit](merge-audit.md) found 43 text conflicts across 14 files in `8aa0edc`. Its parents `bf7474d` and `daa68f8` carried different Windows investigation and performance paths. Main at `0fe78a2` already contained the reconciliation and the [first collector decision](adr-001-collection.md). The remaining production script added a policy dependency to read-only inventory. A single collector error could be hard to distinguish from an uneventful Windows history. The [implementation plan](workbench-plan.md) kept baseline compatibility and non-elevated execution as constraints.

## Decision

Keep a single application release version and two fixed, explicitly named helpers. Both validate protocol 1. The investigation executable owns native device and service snapshots in an independent child. This replaces the script-specific part of ADR 001. The performance executable retains the Framework 4.8 measurement and separately authorized action boundary. This avoids moving cleanup into an executable that otherwise only reads diagnostic data. It also preserves the existing filesystem identity, file age, preview and immediate revalidation checks.

```mermaid
flowchart TB
  UI["Eight local workspaces · dark, light or system theme"]
  Bridge["Sandboxed preload · explicit operations"]
  Main["Electron main · sender checks, operation IDs, deadlines"]
  Plan["Validated symptom profile and module selection"]
  Inv["EventTrail.Collector.exe · self-contained .NET 10 · protocol 1"]
  Logs["15 bounded event selectors + 3 network snapshots"]
  Health["Independent --health · 5 system snapshots"]
  Meta["--status · local Windows metadata and token"]
  Perf["EventTrail.Performance.exe · Framework 4.8 · protocol 1"]
  Observations["Read-only performance measurements"]
  Action["Reviewed cleanup manifest + native confirmation + revalidation"]
  Analysis["Normalize, deduplicate, correlate, rank, qualify coverage"]
  Case["Case evidence, prior runs, technician verification"]
  Saved["Local investigation and performance histories"]
  Ops["Bounded local operational JSONL"]
  Support["Redacted support preview · single-use export"]
  Report["Markdown preview · summary or full evidence"]
  UI <--> Bridge <--> Main
  Main --> Plan --> Inv
  Inv --> Logs & Health & Meta
  Plan --> Perf --> Observations
  Main -->|Explicit action only| Action --> Perf
  Logs & Health & Observations --> Analysis --> Case
  Case --> Main
  Main <--> Saved
  Case --> Report
  Meta --> Main
  Main -->|Allowlisted operational fields| Ops --> Support
```

## Contracts and isolation

- The app version comes from `package.json`. The build passes it to both projects. Preflight checks the version and protocol of each installed helper. Packaging checks also test the actual executables, assembly version, manifests and bytes. These checks detect mistakes and stale resources. Publisher trust requires a separate signing process.
- Development uses `artifacts/collector/win-x64`. Both packages use `resources/collector`, outside ASAR. The three allowed names are the two executables and `EventTrail.Performance.exe.config`. Selection never searches PATH. The legacy provider runs exclusively in developer parity tests.
- A user requests a profile, description, time range and optional module overrides. Only validated values reach fixed collector operations. Event queries, offline configuration, live samples and inferred associations maintain separate provenance. Missing, partial, timed-out, capped and denied sources stay visible. Completed evidence survives cancellation and other source failures.
- The main process controls storage, launching, export destinations, clipboard writes and approved external tools. The renderer cannot provide an arbitrary path, command or IPC channel. Sandboxing, disabled Node integration, context isolation, sender-frame checks, CSP, disabled page navigation and restricted reference links remain in place. The UI defaults to dark while honoring an existing choice.
- Preflight is an explicit local read plus disposable write probes. Startup only checks helper metadata, runtime responses and histories. The app never modifies execution policy, elevates itself, changes services or turns off endpoint controls. File cleanup always requires its own fresh preview and approval. No release step uploads evidence.
- Legacy identifiers remain where Windows installation and user profiles depend on them. Schema 2 investigations gain optional fields. Performance history remains separate. Old investigations can reopen without invented measurements, resolution or profile details. Case status changes and verification remain technician decisions.
- Logs use a bounded queue, UTC rotation and a fixed vocabulary. Support export uses an expiring preview token and omits device and case contents. Investigation reports use their own preview, with recent notes hidden by default in the summary. Full reports and event copies can contain sensitive data. Local profile access controls still matter.

## Consequences

Two process contracts require separate version checks, runtime tests and signing. The investigation helper bundles .NET 10 while performance depends on an installed Framework 4.8 runtime. Unsupported hardware and access restrictions reduce coverage. Neither a successful preflight nor an empty event window certifies the machine. A launch blocked before Electron starts requires an external Windows log review.

See [native source inventory and parity](native-health.md), [profile and case rules](analysis.md), [logging and preflight](operations.md), [cleanup safeguards](performance.md) and [release evidence](workbench-0.9.md).
