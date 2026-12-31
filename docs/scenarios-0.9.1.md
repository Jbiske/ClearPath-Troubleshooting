# EventTrail 0.9.1 diagnostic validation matrix

## Reproduce the controlled scenarios

On Windows 10.0.26300 with Node 24.16.0 the following focused run passed **80 of 80 tests** with no failures, skips or cancellations. Run it from the repository root. This count overlaps the full suite.

```powershell
node --test test/accuracy.test.mjs test/collection.test.mjs test/health.test.mjs test/network-checks.test.mjs test/native-runner.test.mjs test/operations.test.mjs test/performance-trends.test.mjs
```

Every row uses **controlled fixtures**. Observed values are the results asserted by the linked tests. Rows 10 and 13 use a frozen Windows PowerShell provider fixture. Rows 11 and 15 use real temporary files. No row measures live PC load, fails a service, changes policy, fills a drive, contacts a destination or observes a real crash. The [provider review](accuracy-0.9.1.md) records a separate inspection of Windows templates.

## Evidence and interpretation

| # | Scenario | Expected evidence | Observed evidence | Expected interpretation | Observed interpretation |
|---|---|---|---|---|---|
| 1 | Sustained memory pressure | Five intervals of high physical memory and commit with paging | First interval showed 93.75% memory use and 95% commit. Removing a paging value left four valid readings | Investigate simultaneous pressure. Lower concern for high memory alone | `investigate` initially, `attention` with half commit and no paging. Invalid commit made the trend incomplete |
| 2 | High CPU | Brief peak then repeated high samples | A 99% peak averaged 31.8% across five readings. Second series had four 90% and one 85% readings | Distinguish a peak from sustained use | Brief elevation for the first series. Sustained for four readings above 85% |
| 3 | Low free space | Disposable model volume with zero free bytes, missing and impossible values | 0 of 100 bytes free, then null and 101 of 100 | Flag the full volume. Reject invalid percentages | 0% free with `attention`. Missing and impossible values produced null |
| 4 | Application crash | Two failures, one compatible report and a nearby install | Sample.exe versions 1.0 and 2.0. One APPCRASH and one installer link | Group repeated signature without double counting | Two failures in one group. Access violation explained. WER stayed context |
| 5 | Application hang | Repeated hangs of one type plus a different type and nearby reports | Two Cross-process and one Other hang, two hang reports and one crash report | Distinguish patterns and separate crash signatures | Counts 2 and 1. Compatible hang reports linked. Crash report had no hang link |
| 6 | Dedicated service failure | FixtureSvc termination and state records | Localized text with numeric 4, text alone, wrong service, conflicting state and running snapshot | Accept only supported later running transitions for the same service | Named state 4 showed recovery. Unsupported text, conflicting state, unrelated name and snapshot alone did not |
| 7 | DNS failure | Resolver failure and no-address responses before TCP | Both outcomes stopped at DNS with no selected address | Record DNS evidence independently of TCP | `read` for DNS-stage failures. Separate access denial returned `unavailable` with native code 10013 |
| 8 | Unreachable TCP target | Connected, refused, failed and timed-out responses after DNS | Each socket outcome retained its identity. Timeout retained the resolved addresses | Separate refusal from timeout and resolver failure | Timeout gave `partial` and `source-timeout`. Other outcomes remained distinct |
| 9 | Missing provider | Unsupported provider alongside working, denied and timed-out sources | Injected `snapshot-unsupported` and independent preflight results | Identify unsupported coverage and keep successful reads | Unsupported, Read, Denied and Timed out remained visible. No complete-success timestamp |
| 10 | Restricted source | Denied battery and BIOS queries with readable volume and OS data | Battery unavailable, BIOS null, OS build 26100.123 and 0% free retained | Preserve other readings and report permission errors | Battery and inventory had `permission-denied`. No absent-battery claim |
| 11 | Missing collector | Remove temporary performance helper, then both temporary helpers | Ten skipped sources after first removal. Provider count unchanged | Identify missing binaries and continue available checks | `ET-COLLECTOR-MISSING`. Other reads succeeded until both helpers were absent |
| 12 | Incompatible collector | Event and health results with protocol version 0 | All affected sources returned `protocol-mismatch` | Reject incompatible output | System module and session failed with full coverage entries |
| 13 | Partial hardware | Mixed readable and unavailable fields | Healthy drive label with null wear and counter error. Second battery cycle count null | Keep supported fields and identify incomplete reads | Inventory and storage health partial. Drive label and unknown wear retained |
| 14 | Cancelled investigation | Abort during second of three modules | Two runner calls. One earlier event remained. Third module never ran | Keep completed evidence and expose cancellation | Session and third module cancelled. Summary included the limitation |
| 15 | Damaged or missing history | Missing file, malformed JSON, incomplete scan and oversized input | `ENOENT`, parse error, validation error and `EFBIG` respectively | Distinguish missing storage from unreadable evidence and preserve bytes | Both malformed files remained unchanged through read and validation |
| 16 | Rerun after an action | Retained technician action and two versions | Earlier scan held 1.0. New scan recorded 2.0 and one new event. Action persisted | Compare the same device, keep prior evidence and require explicit resolution | Version comparison shown only for matching device identity. Case remained `new` |

## Error review and remaining checks

No false positives or false negatives were observed **within the asserted cases**. The fixtures cannot estimate real-world error rates. The table describes remaining risks. Use approved disposable Windows VMs for live scenarios and preserve existing protections.

| # | False positive risk | False negative risk | Missing information and limitation | Recommended check |
|---|---|---|---|---|
| 1 | Caching can raise utilization | Short samples can miss leaks | No real workload or symptom timing | Collect a longer sample during the symptom and compare commit and paging |
| 2 | A scheduled task can dominate briefly | Bursts between intervals go unseen | Simulated CPU and process identity | Repeat under a controlled disposable workload |
| 3 | Wrong volume may be full | Omitted mount may lack capacity | No filesystem allocation | Compare actual free bytes to requirements on a disposable volume |
| 4 | Same-name binaries can differ | Missing WER can hide patterns | No executable or dump examined | Match registration, version, module, exception, report ID and time |
| 5 | Busy applications may seem frozen | A hang may lack a report | No timed interaction | Compare hang type with resources during the workflow |
| 6 | Running state may not restore a feature | Localized text may remain unknown | No live service or translated manifest | Inspect dependencies and exercise a dedicated VM test service |
| 7 | Policy responses can resemble DNS faults | Cache hits can mask issues | No resolver or traffic | Confirm the intended name and approved resolver |
| 8 | Filtering can resemble an offline host | One address can mask another route | Simulated socket responses | Check one authorized host and port with an isolated listener |
| 9 | Unsupported may look disabled | Missing evidence may hide failure | No provider unregistered | Compare preflight with the VM's provider inventory |
| 10 | Denied access may resemble absent hardware | Restricted fields can hide issues | Injected exceptions | Review native errors under a standard account |
| 11 | An access block can resemble absence | Other helpers can mask packaging defects | No installed helper removed | Compare preflight and verified package contents on a VM |
| 12 | Version mismatch may look like bad data | Compatible output may still be incomplete | Simulated stdout | Check packaged helper metadata and self-test |
| 13 | Provider status can overstate health | Wear may be unreadable on failing hardware | Frozen provider data | Match identifiers and obtain supported vendor readings |
| 14 | Cancellation may look like no results | Discarded modules can hide events | Simulated runner and abort | Verify child termination and rerun incomplete checks |
| 15 | First-run absence is expected | Valid structure can contain incorrect data | Reader and parser only | Preserve the original and test reopen and save in a disposable app profile |
| 16 | Overlap can repeat old events | Caps may hide recurrence | Synthetic versions and timing | Compare new keys and coverage, repeat the workflow and record the outcome |

## Automated evidence index

| # | Test file | Exact test name |
|---|---|---|
| 1 | [performance-trends](../test/performance-trends.test.mjs) | memory pressure requires context and invalid commit or absent paging stays unknown |
| 2 | [performance-trends](../test/performance-trends.test.mjs) | a CPU peak differs from sustained normalized CPU demand with a leading process |
| 3 | [health](../test/health.test.mjs) | storage warning thresholds and incomplete volume readings never produce healthy defaults |
| 4 | [accuracy](../test/accuracy.test.mjs) | crash signatures compare versions and compatible WER metadata without doubling the incident count |
| 5 | [accuracy](../test/accuracy.test.mjs) | hang patterns separate hang types and retain related reports as context |
| 6 | [accuracy](../test/accuracy.test.mjs) | localized service transitions prefer explicit state codes and retain unknown language variants |
| 7 | [network-checks](../test/network-checks.test.mjs) | DNS and TCP observations distinguish resolver, connection, refusal and incomplete coverage |
| 8 | [network-checks](../test/network-checks.test.mjs) | DNS and TCP observations distinguish resolver, connection, refusal and incomplete coverage |
| 9 | [operations](../test/operations.test.mjs) | denied sources, unsupported providers and module timeouts preserve independent coverage |
| 10 | [health](../test/health.test.mjs) | denied battery query is distinguished from an absent battery and other providers continue |
| 11 | [operations](../test/operations.test.mjs) | a missing helper keeps its full source inventory while unrelated checks continue |
| 12 | [native-runner](../test/native-runner.test.mjs) | mismatched protocol versions fail closed for each system source |
| 13 | [health](../test/health.test.mjs) | frozen 0.8.1 fixture joins battery identities, retains partial readings, and includes Windows revision |
| 14 | [collection](../test/collection.test.mjs) | cancellation stops scheduling modules and retains prior module evidence |
| 15 | [accuracy](../test/accuracy.test.mjs) | corrupt or unavailable fixture history fails validation and preserves its original bytes |
| 16 | [accuracy](../test/accuracy.test.mjs) | versions after a technician action retain the earlier run and require matching device identity |
