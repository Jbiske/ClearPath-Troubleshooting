# December 12 merge audit

Before editing, `git ls-remote origin refs/heads/main` matched the clean local
`main` at `8aa0edc7659d09642cc4f00a584cb52f27738c36` (2026-12-12).
`git ls-files -u` was empty. The conflicts were committed as ordinary text.
Scanning the 76 tracked paths found 43 conflict blocks in 14 files. Neither
parent contained marker lines. Line numbers below refer to the merge commit.

| File | Blocks | Original lines |
| --- | ---: | --- |
| .gitignore | 1 | 7–11 |
| README.md | 4 | 1–19, 86–95, 120–123, 130–136 |
| collector/EventTrail.Collector.csproj | 1 | 1–27 |
| collector/Program.cs | 1 | 1–258 |
| desktop/main.mjs | 2 | 37–41, 124–129 |
| docs/windows-validation.md | 1 | 1–119 |
| lib/modules.mjs | 1 | 2–12 |
| package-lock.json | 2 | 3–7, 13–17 |
| package.json | 3 | 3–7, 19–25, 41–59 |
| public/index.html | 1 | 19–23 |
| public/workspace.css | 21 | 2–41, 73–81, 86–96, 124–130, 142–146, 151–167, 191–201, 207–213, 237–263, 272–288, 293–313, 321–325, 330–334, 343–361, 367–373, 381–389, 397–413, 423–435, 444–464, 469–473, 482–488 |
| scripts/build-collector.mjs | 1 | 1–51 |
| scripts/build-desktop.mjs | 1 | 4–7 |
| scripts/ui-smoke.cjs | 3 | 14–19, 78–82, 310–365 |

## Compare both parents

The merge base is `be27752277e01d79575a78fb7441695f679527a0`.

* Parent 1, `bf7474de962295f6169de7eb3d6b4b535ab259ac` (48 paths changed),
  added device health, system keywords, performance sampling and reports,
  the .NET Framework 4.8 helper, native tests and guarded temp cleanup.
* Parent 2, `daa68f8c5c39f94a6385a364cd8b40dc24841fee` (32 paths changed),
  moved event logs and networking to self-contained .NET 10, removed the old
  PowerShell investigation scripts and added per-source coverage, reporting,
  packaging and collector checks.

Both parents assigned incompatible commands to the same executable name.
The merge also kept a system script referencing a removed shared script.
Those integration issues require reviewing paths that have no marker lines.

Reproduce the inventory and parent comparisons from the repository root.

```sh
git grep -nI -E '^[[:space:]]*(<{7}|={7}|>{7}|[|]{7})' 8aa0edc
git grep -nI -E '^[[:space:]]*(<{7}|={7}|>{7}|[|]{7})' bf7474d daa68f8
git diff --stat be27752 bf7474d
git diff --stat be27752 daa68f8
git diff bf7474d daa68f8
```

## Resolution by area

| Area | Reconciliation |
| --- | --- |
| Git and dependencies | Keep ignores for both build trees, the local SDK and generated artifacts. Both package locks originally differed only in the two root version fields. Use 0.8.1 to distinguish this build from both parent artifacts. Declare each npm script once. |
| Native projects | Keep the investigation CLI at the original path, move the incompatible performance entry point into its own project and share the desktop version. Each project lists its compile inputs. Native test code is opt-in. See [ADR 001](adr-001-collection.md). |
| Collection | Keep all four native investigation modules, the broader System keywords, and the four device snapshots. Replace the broken system wrapper with the standalone health script. Preserve provider details, caps, cancellation and missing-source coverage. |
| Build and launch | Build each helper once per desktop build. Use the same file allowlist in development and packaging. Resolve application paths from the desktop root or Electron resources. Keep the legacy launcher, app ID, user data, theme choice and native caption controls. |
| Renderer and smoke | Keep the existing dark/system appearance, light glass styles and fallback, health and performance views, investigation failures, evidence and sharing paths. Combine the two fixture suites. No new layout or visual redesign. |
| Documentation | Keep both parents' validation history under their original versions. Replace conflicting prerequisites and add the [current evidence and file inventory](stabilization.md). |
