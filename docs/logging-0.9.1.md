# Operational logging in 0.9.1

## Scope and threat model

Operational logs are troubleshooting records for the current Windows user. They help identify which operation or provider failed and whether another source still completed. Keep the log directory under the application's per-user profile with normal Windows permissions. Treat local files as untrusted input when displaying or exporting them.

The design limits accidental disclosure and reduces the risk of following unexpected file links or appending to a replaced file. A process with the same account privileges can still read, edit, fabricate or erase records, replace an ancestor directory or race filesystem checks. Logs provide no tamper evidence, forensic chain of custody, secrecy from the current user or guarantee of durable storage.

## Recorded information

- A fixed vocabulary preserves ET identifiers, UTC timestamps, operation and investigation UUIDs, stable components, known sources and module names, controlled outcomes, versions, timings, exit codes and bounded native codes. `guided-check` and `performance-symptom` are recognized operations. The guided check catalogue supplies fixed module and source names.
- The same projection is applied on write and read. Message text comes from the ET identifier. Arbitrary exception text, stacks, commands, device names, probe destinations, application names, symptom answers, raw IPC input and evidence objects are excluded.
- Standard error is classified using its first 4,096 characters where provided. The retained label indicates access denial, policy restriction, runtime failure, protocol mismatch, timeout, missing file or unclassified output. The active check transport sends typed outcomes and available numeric codes without forwarding raw error text. Distinguish a collector launch denial from a source denied during execution. A generic failure or unknown numeric code is insufficient to infer an access restriction.
- Use the operation ID locally to follow a request through its provider events, or the investigation ID to compare related operations. Support previews omit those UUIDs. A reviewed support export includes projected log entries and diagnostic status. It is limited to 256 KiB and uses a single-use approval expiring after five minutes. Review times, versions and provider information before sharing. Redaction sacrifices cross-operation correlation in the exported file.

## Filesystem behavior

The logger enumerates its dated JSONL segment names in its own directory. It rejects a symbolic link or junction at the directory itself, skips unrelated names and refuses nonregular, symbolic or multiply linked segments. Before a read or append, it compares bigint device and file IDs, size and link count from the enumeration, the opened handle and the current path. It also rechecks the directory identity. Existing writes open with append semantics and no create flag. New segments and the temporary storage probe use exclusive creation. File reads and writes use the verified handle. A segment missing during an append causes that write to fail. The next record can create a new segment after a fresh enumeration.

Retention cleanup rechecks directory and file identity immediately before unlinking a named segment. These checks cannot atomically bind every Windows path component to the operation. A same-account process can race a final unlink or add a hard link after verification. Some filesystems expose weaker identity information than local NTFS. The application does not change ACLs, enable developer mode or relax Windows policies.

## Failure behavior and limits

- Keep the current UTC date and six preceding dates on ordinary operation. Expiration runs during directory access. Rotate at 2 MiB per segment and remove oldest segments before an append would exceed 25 MiB in total. The limits govern ordinary application writes. External files or tampering can block rotation, and files persist while the app is closed.
- Serialize writes and queries. At 256 pending writes, additional records are dropped and counted. A failed append marks logging unwritable and increments the dropped count. A subsequent successful append restores the writable indication. A diagnostic result remains independent of logger success.
- Ignore invalid JSON, invalid record shapes and lines longer than 2,048 characters on read. An unterminated final line causes the next record to start a fresh segment. Oversized segments are skipped during bounded reads. Missing or corrupted records can leave gaps. Filesystem errors can make an entire query unavailable. Preserve existing files while investigating these conditions.
- A normal shutdown queues a closing event and attempts to flush. The desktop bounds its wait to one second. A stalled volume, a full queue, a process crash or a forced exit can lose pending events. A successful flush means the accepted work finished, without a guarantee against power loss.

## Verification

`node --test test/logging-files.test.mjs test/operations.test.mjs` covers ten focused filesystem and vocabulary tests plus twelve operational tests. Windows development checks used temporary directories, a real NTFS junction, hard links, controlled file replacement and injected storage errors. The volume test enqueues 260 records, verifies 256 accepted and four dropped, checks reduced rotation budgets and drains the shutdown event. The support preview, explicit consumption, cancellation and date limits also have regression coverage.

In a disposable Windows VM, verify restricted profile ACLs, a slow or redirected profile, the packaged application's shutdown deadline under load, a file symlink where creation is already permitted, and user-mediated save and cancellation of a support bundle. No real disk exhaustion or change to security policy is required.
