# ADR 003 · Versioned checks inside a case

Accepted for the 0.9.1 engineering build. See [the review](review-0.9.1.md) and [the collection decision](adr-001-collection.md).

## Decision and workflow

Preserve the two helpers. The .NET 10 self-contained executable already handles Windows event queries, current snapshots and source-level permissions. It also owns bounded network and registration calls. The .NET Framework 4.8 executable already owns timed sampling, cooperative cancellation and the protected cleanup preview. Combining their runtime or privilege requirements would make it harder to preserve independent failure handling. Both speak native protocol 1. GuidedCheck/1 is a separate, additive case record.

```mermaid
flowchart TD
  A[Symptom and objective] --> B[Initial collection and source coverage]
  B --> C[Provider-aware findings and evidence]
  C --> D[Technician selects check and input]
  D --> E[Sandboxed renderer and fixed preload API]
  E --> F[Electron main process]
  F --> G{Validate case, target and bounds}
  G -->|active network only| H[Confirm a single destination]
  H -->|approved| I[Check installed version and computer name]
  G -->|local| I
  I --> J[.NET 10 investigation collector]
  I --> K[.NET Framework 4.8 performance collector]
  J --> L[Typed readings, limits and errors]
  K --> L
  L --> M[Deterministic assessment]
  M --> N[Append GuidedCheck/1 to current case]
  N --> D
  N --> O[Technician actions and verification]
  O --> P[Save case or preview report]
  F --> Q[Separate operational log with controlled fields]
```

1. In a live investigation choose a finding. Review the initial explanation, original event keys and times. A case with no finding can still run profile checks.
2. Review the highlighted check. The selector also offers alternatives. Choose a sample duration or explicitly enter one approved network target when requested. A sample case cannot run live checks.
3. Run the check while reproducing the symptom if safe. Follow progress or cancel. Compare the resulting observations, opposing evidence, coverage and verification advice. Record whether a performance symptom occurred. An annotation preserves both the original assessment and each earlier response.
4. Select another result in **Case checks** or open it from **Timeline**. Record actions and outcomes in **Case notes**, then repeat the check or use **Check again** for a new investigation window. Save to retain the case on disk. A technician must supply verification text to select Resolved.

## Contract

[The shared inventory](../lib/guidance.mjs) defines the stable IDs, names, required input, permissions, profiles, durations, sources, limits, interpretation, caveats, state-change flag and result schema. Profiles prioritize relevant operations. An applicable finding can also enable its own targeted operation. General and custom cases allow all ordinary checks. Each application operation requires a suitable finding. There is no executable command text, destination default, remediation or scheduling field.

```json
{
  "version": 1,
  "sessionId": "current-live-case-id",
  "findingId": "optional-existing-finding-id",
  "checkId": "performance.sample",
  "input": {"preset": "standard"}
}
```

[The main dispatcher](../lib/guided-check.mjs) resolves the case and finding from main-process memory. The request object has exactly the fields above with optional findingId. Inputs and operations are allowlisted. The main frame, origin and argument count are checked at IPC entry. Only one investigation, preflight, performance operation or guided collection runs at once. Active network checks require confirmation for every attempt. Declining sends no probe and creates no evidence record. Failed validation throws without appending a row. An accepted operation returns the updated session and result. The case name check detects many accidental cross-device reruns. Two computers with the same name cannot be distinguished by this check.

The [history validator](../lib/check-history.mjs) accepts schema 2 cases without guidedChecks. A new record includes version, random row ID, check ID, operation ID, case collection time, optional finding ID and title, up to 24 original event keys, UTC start and completion, monotonic elapsed milliseconds, validated input, status, facts, interpretation, limitations, compact evidence, coverage and assessments. A performance check can retain ten dated symptom annotations. Each records its own assessment. The check ID and version define the evidence shape below. The selected destination is retained in the private case. It never enters the operational log.

Coverage separates read (including zero rows), partial, unavailable, cancelled and error, with count, cap and a bounded error identifier and message when available. An unsuccessful connectivity observation can be a successful read. Hardware and service checks use the health command and retain just the selected sources. Network configuration uses the local networking module and retains just the configuration snapshots. Additional sources read by these commands can require permissions independently. The targeted check shows the selected source coverage. The main investigation still shows the full source inventory.

Cases stop accepting new checks at 40 or when a record would exceed 64 KiB. A large detail payload is omitted with a visible limitation above 60,000 bytes. Original case events remain available. A whole-case rerun keeps the shared check list once and retains three detailed prior runs, with no recursive copies. Save remains explicit. The sharing summary emits operation names, time, status, evidence strength and sample annotations. Check inputs and raw records appear only in the unredacted full report. Technician text, symptom descriptions and original findings can include identifying data. Review every export.

## Supported read-only operations and retained evidence

All operations run with the current Windows token. Provider policy and firmware may restrict them. Timing below excludes the initial version and device check of up to ten seconds, manual confirmation and scheduling. Event queries use the last 24 hours as of execution, up to 200 records per selector. Up to 24 matched records are retained. A repeated historical query can see the exact same event.

| ID | Profile or target | Evidence and limit | Interpretation and follow-up |
| --- | --- | --- | --- |
| performance.sample | Any, explicit quick, standard or extended preset | 5, 30 or 60 intervals, trends, leading process summaries and matched changes. Parent limits 60, 80 or 110 s | Compare CPU, physical memory, commit, paging, disk busy and queue during the actual symptom. Review the separate Performance charts for individual readings. |
| network.config | Network or general | Local adapters, link state and speed, IPv4 addresses and gateways, DNS and connectivity profiles. 24 rows per source and eight addresses per list, 75 s | An inactive virtual adapter need not affect the intended path. Confirm interface and VPN before probing. |
| network.dns | Network, general or network finding. One ASCII FQDN | Windows IPv4 lookup with up to eight answers, stage, elapsed time and status, 10 s | A cache answer cannot establish service health or identify the answering resolver. |
| network.tcp | Same scope, one IPv4 address or FQDN and one port | One connection to the selected literal or first eligible answer. Status, stage, address and elapsed time, 10 s | Distinguish DNS failure, refusal and timeout. An accepted connection leaves TLS, application and authentication untested. |
| network.ping | Same scope, one configured IPv4 gateway | One empty ICMP echo, two-second reply window, 10 s total | No reply may mean filtering. A reply cannot establish forwarding or internet access. |
| app.reports | Selected application finding | Application Error, Hang and WER metadata matched by basename, versions, module, exception and report IDs, 75 s | Compare distinct times and versions. A report can describe an already counted incident. |
| app.registration | Selected application with validated ASCII executable basename | HKLM uninstall display-icon metadata in both registry views, 512 keys per view, eight matches, 10 s | Compare published versions. File identity and user registrations remain unverified. |
| update.history | General, updates, shutdown, slow or update finding | Recent scan, download, install and restart records, identity and revision, 75 s | Require a later matching success after the latest failure. Missing revision permits context only. Verify restart requirements. |
| system.services | General, services, network, updates or service finding | Named service or relevant services, otherwise stopped automatic services. Up to eight names and 12 direct dependencies each, 75 s | Check trigger-start behavior and event timing before treating a stopped service as relevant. |
| system.storage | Any | Fixed volume free space, disk status and wear, battery presence and capacity. 24 rows per source, 75 s | Check task-specific space requirements separately from reliability. Missing wear or battery data remains unknown. |
| system.stability | General, shutdown, hardware, services, updates or corresponding finding | Typed restart, stop, hardware, storage, driver, resource and service records, 75 s | Match severity, identity and time. Co-occurrence alone offers limited support. |

The native health command caps typical providers at 256 rows, services at 1,024 and dependency associations at 4,096. The registration and network subprocesses have a 32 KiB output guard and validate the returned target and stage. See [network and registration](network-0.9.1.md), [performance](performance-0.9.1.md), [event inventory and interpretation](accuracy-0.9.1.md) and [hardware inventory](native-health.md).

## Evidence classification rules

Strength describes support for a stated explanation within one observation window. It is separate from priority, probability and collection success. New readings receive new assessments. The strongest available explanation is shown first for a resource sample. Contradiction and missing evidence remain visible.

| Strength | Criteria and examples |
| --- | --- |
| Strong supporting | The symptom was observed and complete series show sustained physical memory **and** commit pressure, or sustained disk activity **and** queue elevation. This does not identify a root cause. |
| Moderate supporting | Examples include repeated matched failures, subsequent same-revision update failures, an explicit DNS or TCP failure, a complete all-down adapter inventory, under 10% volume space, or sustained resource elevation with symptom timing or corroboration. |
| Limited supporting | A single relevant event, matching product registration, stopped service, absent ICMP reply, separate stability signal or sustained resource elevation without corroboration or known symptom timing. |
| Contradictory | A linked later success weighs against ongoing failure, a successful targeted test weighs against the tested failure at that time, or complete relevant resource readings remain below or at thresholds throughout a reproduced symptom. This cannot close a case. |
| Insufficient | No supported match, incomplete required observations without a usable positive series, missing identity, failed check or cancellation without usable evidence. Unknown data is never converted to zero. |

Sustained requires at least three readings and a complete requested series with at least 80% of values strictly above the threshold. CPU and physical memory use 85%, commit and disk busy use 90%, and queue uses one request. Paging is contextual. The percentages describe readings, never diagnostic certainty. The [assessment functions](../lib/guidance.mjs) and [evidence projection](../lib/guided-evidence.mjs) define the exact rules.

## Security and consequences

The renderer has sandboxing and context isolation. Fixed executable paths and argument patterns are retained. No script runtime, unrestricted filesystem, AI endpoint or automatic repair is introduced. Active checks are rate limited and accept a single explicit target. Policy denials and unsupported sources remain distinct. The current network path can be observed by network operators and resolvers. Checks can also populate normal Windows caches. No diagnostic payload is sent to the destination.

Private history and explicit exports check their immediate parent, file identity and single-link status. Writes use a random exclusive file, flush, verify and rename. This reduces accidental link traversal. It cannot exclude same-user races, protect against tampering by an equally privileged process, or guarantee the security of ancestor directories. See [operational logging and threat model](logging-0.9.1.md). The application keeps its prior user-data directory. Reports and saved cases remain sensitive local data.
