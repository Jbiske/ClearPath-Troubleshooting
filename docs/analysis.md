# Diagnostic analysis and case records

The [0.9.1 guided workflow](adr-003-guided.md) adds individual case checks and strength classifications. The [provider review](accuracy-0.9.1.md) documents event recognition, code references and recovery limits.

## Scope

The investigation request accepts a fixed profile ID, an optional description, a time window and optional module overrides. The main process independently validates each value. Profiles choose existing local collectors. They cannot specify a command, path, provider query or action. A manual selection takes precedence and the analysis names omitted profile modules. Older requests without a profile retain keyword selection, general scans and the exploratory fallback.

| Profile ID | Default modules | Main evidence |
| --- | --- | --- |
| general | Applications, Update, Networking, System | Failures, installer and update outcomes, device inventory, connectivity and health |
| slow | System, Applications, Update | Short resource sample, startup entries, recent changes, hangs and resource or storage warnings |
| crashes | Applications, System, Update | App, module, exception code, hang and reporting signatures, changes and current resource sample |
| updates | Update, System, Networking | Update identity, revision and outcomes, servicing and service events, DNS, current restart flags and capacity |
| shutdown | System, Update | Restart history, bug checks, hardware, storage and driver evidence |
| network | Networking, System | Wireless history, DNS timeouts, driver events and current adapter, gateway and DNS settings |
| hardware | System | Hardware, storage and device warnings, inventory, supported disk and battery readings |
| services | System, Applications | Service termination, timeout, dependency and state events, current service status and nearby application failures |

The native System module reads System and Setup records, selected service, restart and servicing history, the Kernel-PnP configuration channel and independent device snapshots. Configuration events provide context. Device warnings can link to a nearby configuration event when the device instance matches. A busy log can exhaust its query limit. The selected sources do not enumerate every driver history channel. Network configuration cannot establish reachability. Automatic profile collection sends no active probes or external analysis requests. Targeted network checks require separate technician selection.

The slow, crashes and updates profiles request one read-only `performance.collect` operation when System is selected. This invokes the existing bounded performance helper, including its internal checks of recent updates and temporary-file totals. The investigation retains only the selected measurements and their coverage. It discards the helper's username, temporary-file estimate and separate seven-day update list. No cleanup manifest is created for use by the investigation. The separate Performance workflow still requires a fresh preview and explicit confirmation for cleanup. The general **sample** also has illustrative measurements for exploring the workbench. General live scans do not sample performance.

Profiles use the Quick preset of five one-second intervals. The [Performance workspace](performance-0.9.1.md) also offers 30- and 60-second observations. Sustained CPU requires a complete observation with utilization above 85% in at least 80% of its intervals. This describes the measured period only. Memory use, commit, paging, available capacity, disk activity, queue length and process observations have independent meanings. The same thresholds as the Performance workspace apply. Skipped processes, unsupported counters, missing permissions and incomplete sources can affect interpretation. A profile or helper failure retains completed module evidence. Cancelled scans retain already returned modules.

## How to read a finding

1. Normalization uses the provider and event ID together, preferring named event fields. Duplicate queries retain the source names and one event keyed by log, provider, record ID and timestamp. Without a record ID the input position prevents merging unrelated entries. Raw messages and XML remain available within the collector limits.
2. Recurring events group by category, failure type, provider, component, ID and applicable version, module, exception and outcome codes. Missing identities prevent unsafe matches for applications, installers, updates, services and connection attempts. A warning group without a device identity can include different devices.
3. The reported component and profile determine relevance. Repeated relevant failures and failure after success get the highest investigation priority. Other active failures and recognized device signals merit review. Recovered, unclassified and background records are informational. Routine state and restart records remain in the event timeline. Event level alone never establishes a diagnosis.
4. The analysis links matching activity and related event families within five minutes, up to 100 links per run. A DNS timeout and a connectivity-related update code must be within two minutes. Timing suggests a check. The correlation never establishes causation. Windows Error Reporting can describe the same occurrence as an application crash. A Kernel-Power 41 event alone cannot identify a power supply failure.
5. Recovery observations require a matching identity and a later success within the supported interval. Wireless adapter, network and connection stage must match within 30 minutes. Service name and a later explicitly recognized running state must match within 30 minutes. Localized state strings can be missed. The installer interval is 24 hours. Windows Update uses seven days and checks revision compatibility. The selected event window and available records still bound every comparison. A later failure supersedes an earlier success.
6. A finding separates observed evidence, possible explanations, limitations, recommended checks and verification. Service context matches a unique service name or display name and shows up to five dependency states. Current snapshots and samples describe collection time, even when a historical incident window was selected.

## Saving and sharing

Schema 2 adds optional profile, observation, case status and case entry fields. Earlier saved investigations remain readable. An existing case keeps its identifier, technician entries and up to three prior run snapshots. A changed symptom or profile resets the current review checklist and case status. The previous run retains its original details. Existing performance history uses its own schema and storage.

Technicians can record a note, action, outcome, verification or status change. A case starts as new, with explicit states for investigation in progress, verification required and resolved. The resolved transition requires written verification. A missing event, a later success or a changed measurement never resolves a case. Each entry permits up to 2,000 characters. At 200 entries the application rejects further entries instead of deleting older notes. Saved cases remain subject to the existing ten-case and 24 MiB JSON limits.

Reruns distinguish new, recurring and unobserved findings and report shared event keys, overlapping windows, incomplete sources and changed query scopes. Comparable performance readings require the same identified device and evidence mode. Different workloads can explain changes.

Review the Markdown preview before saving or copying. The sharing summary includes three relevant findings at most, selected supporting details, current observations, coverage and comparison limits. Technician entries are hidden in the sharing dialog by default. Clear that option to include up to five recent entries. The summary excludes raw messages, XML, session IDs, configuration dumps and prior raw evidence. Identity, network, path and address redaction is best effort. Common secret assignments are masked. Free text can still contain sensitive material. The full evidence report is deliberately unredacted, including the technician record and earlier runs. Application support bundles use the separate Diagnostics workflow.

## Focused verification

`node --test test/profile-analysis.test.mjs` exercises the eight profiles, provider and identity matching, service recovery, scope overrides, injected measurement data, cancellation, permission errors, malformed readings, case transitions, compatibility and both investigation report formats. The runner in these tests is a fixture. Real device sampling, localized providers, application control, standard-user permissions, installer and portable startup require separate Windows validation.
