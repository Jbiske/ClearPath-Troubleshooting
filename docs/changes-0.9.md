# EventTrail 0.9.0 changed files

Compared against main at `0fe78a2`. The list includes new source files, the historical health fixture, documentation and renderer captures. The generated packages and QA scratch files are ignored by Git. See the [release evidence](workbench-0.9.md) for EXE paths, hashes and acceptance status.

## Modified (49)

- `.github/workflows/stabilization.yml`
- `collector/app.manifest`
- `collector/CollectorModels.cs`
- `collector/EventCollector.cs`
- `collector/EventTrail.Collector.csproj`
- `collector/NetworkCollector.cs`
- `collector/Program.cs`
- `desktop/main.mjs`
- `desktop/preload.cjs`
- `desktop/window-style.mjs`
- `docs/adr-001-collection.md`
- `docs/stabilization.md`
- `docs/windows-validation.md`
- `lib/analysis.mjs`
- `lib/collect-investigation.mjs`
- `lib/collector-contract.mjs`
- `lib/collector-runner.mjs`
- `lib/comparison.mjs`
- `lib/correlate.mjs`
- `lib/demo.mjs`
- `lib/desktop-policy.mjs`
- `lib/explanations.mjs`
- `lib/investigation.mjs`
- `lib/modules.mjs`
- `lib/native-runner.mjs`
- `lib/normalize.mjs`
- `lib/performance-analysis.mjs`
- `lib/performance-service.mjs`
- `package-lock.json`
- `package.json`
- `public/app.js`
- `public/health.css`
- `public/health.js`
- `public/icons.js`
- `public/index.html`
- `public/performance.css`
- `public/performance.js`
- `public/report.js`
- `README.md`
- `scripts/build-collector.mjs`
- `scripts/check-collector.mjs`
- `scripts/run-ui-smoke.mjs`
- `scripts/smoke-bundle.mjs`
- `scripts/ui-smoke.cjs`
- `Start-EventTrail.cmd`
- `test/health-collector-fixture.ps1`
- `test/health.test.mjs`
- `test/native-runner.test.mjs`
- `test/stabilization.test.mjs`

## Added (40)

- `collector/BatteryCollector.cs`
- `collector/HealthCollector.cs`
- `collector/HealthFixtures.cs`
- `collector/LocalWmi.cs`
- `docs/adr-002-workbench.md`
- `docs/analysis.md`
- `docs/changes-0.9.md`
- `docs/native-health.md`
- `docs/operations.md`
- `docs/screenshots/cleanup.png`
- `docs/screenshots/compact.png`
- `docs/screenshots/device-health.png`
- `docs/screenshots/diagnostics.png`
- `docs/screenshots/event-logs.png`
- `docs/screenshots/investigate.png`
- `docs/screenshots/light-start.png`
- `docs/screenshots/overview.png`
- `docs/screenshots/performance.png`
- `docs/screenshots/saved-cases.png`
- `docs/screenshots/settings.png`
- `docs/screenshots/specific.png`
- `docs/validation-0.9.json`
- `docs/workbench-0.9.md`
- `docs/workbench-plan.md`
- `lib/diagnostics.mjs`
- `lib/finding-guidance.mjs`
- `lib/logging.mjs`
- `lib/profile-observations.mjs`
- `lib/profiles.mjs`
- `public/diagnostics.css`
- `public/diagnostics.js`
- `public/event-log.js`
- `public/workbench.css`
- `public/workbench.js`
- `scripts/operations-smoke.cjs`
- `scripts/start-desktop.mjs`
- `test/fixtures/health.ps1`
- `test/health-parity.mjs`
- `test/operations.test.mjs`
- `test/profile-analysis.test.mjs`

## Removed from the original path (5)

- `public/investigation.css`
- `public/style.css`
- `public/theme.css`
- `public/workspace.css`
- `scripts/collectors/health.ps1`

The former `scripts/collectors/health.ps1` survives only as `test/fixtures/health.ps1` for parity checks. The four retired UI stylesheets are replaced by a shared workbench entry point and scoped workspace styles.
