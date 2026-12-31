# Review and implementation plan · 0.9.1

The clean checkout and remote main were both `2dcc4898387f7bb53cc6bdc327319c05b4146b3f`. The untouched source gate checked 111 text files, 61 JavaScript and six JSON. Baseline Windows tests passed 149/149 and the isolated renderer passed 135/135. The [GitHub push workflow](https://github.com/Jbiske/ClearPath-Troubleshooting/actions/runs/52786166025) subsequently completed successfully for 0.9.0. The unpushed candidate has no hosted result.

The [previous release record](workbench-0.9.md), [validation data](validation-0.9.json), [ADR 001](adr-001-collection.md), [ADR 002](adr-002-workbench.md), [source inventory](native-health.md), [analysis rules](analysis.md), [operations guide](operations.md) and [Windows history](windows-validation.md) describe the baseline checked against code, scripts, renderer and native tests.

1. The old investigation supported whole-case reruns and manual checklist state. Add an allowlisted, versioned check record with an explicit target, per-source coverage, result, assessment and time. Preserve the initial findings and store separate attempts. Reuse both collection processes, cancellation and sandbox boundaries.
2. Four one-second samples and a single memory value cannot distinguish a spike from sustained usage. Add bounded presets, pressure and process context, a technician observation, and counterevidence. Avoid background monitoring.
3. Previously there was no active path test or targeted installed-app metadata. Keep ordinary collection offline. Require a visible single target and an explicit confirmation before any network test. Treat inconclusive probes and unknown provider records as such.
4. Strengthen provider and channel matching, scope identity, offline code references and localized transitions. Limit new data to existing sources and documented targeted checks.
5. Log files were checked by name before opening them. Improve file identity checks, private temporary writes, failure handling and operation linkage. Same-user interference remains possible.
6. Preserve the workbench. Add a focused guided area, activity timeline and verification record. Use the existing screenshots and written Concept 5 criteria because this attachment also contains text only.
7. Run deterministic scenario tests and isolated live checks, review dependencies and hosted results, package twice and document remaining VM and signing work. No user-data cleanup or changes to Windows protection settings are required.
