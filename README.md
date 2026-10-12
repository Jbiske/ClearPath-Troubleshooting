# Clearpath Desktop

A standalone Windows troubleshooting prototype with a dark purple dashboard, plain-English findings, original evidence, manual checklists, saved scans, and report export.

## Open the app

After building, choose either:

- **`release-desktop/Clearpath-0.3.0-Portable.exe`** — double-click to run without installation. You can copy this file to another Windows x64 PC.
- **`release-desktop/Clearpath-0.3.0-Setup.exe`** — install for your Windows user, with desktop and Start menu shortcuts.

The executables bundle their runtime. No browser, Node.js installation, internet connection, localhost server, or terminal is needed to use the packaged app. Closing the app also cancels an in-progress collector. The prototype executables are unsigned.

`Start-Clearpath.cmd` opens the unpacked desktop build when available, otherwise the development app. It never opens a browser.

The initial screen contains **clearly labeled sample data**. Click **Scan this PC** for this device’s actual logs. The scan only reads logs; troubleshooting steps are manual. Microsoft reference links open in your default browser only when you click them.

## Develop and build

With Node.js 20 or newer installed:

```powershell
npm ci
npm start
```

Build both Windows x64 executables:

```powershell
npm run build
```

Run unit checks:

```powershell
npm test
```

For icon changes, regenerate it with `powershell -NoProfile -File scripts/create-icon.ps1` before building. Build artifacts live under `release-desktop/`. The PowerShell collector is bundled outside the application archive, so it also works in packaged builds.

## Local data and desktop architecture

Electron provides the desktop window and renders the interface from local files. There is no HTTP server or API port. A sandboxed, isolated UI uses a narrow preload bridge for scans, saved reports, native export dialogs, and approved Microsoft reference links. Node.js and filesystem access are disabled in the UI. IPC callers, time windows, reference domains, saved-scan sizes, and export payloads are validated in the desktop process.

Scans are held in memory unless you explicitly save or export them. Saved scans are written atomically to `saved-scans.json` in Electron’s Clearpath user-data directory, normally `%APPDATA%/Clearpath/`. At most 10 scans are kept. **Saved scans → Clear saved scans** clears this history. Reports can include device names, file paths, and other personal information from Windows logs. Exports use a Windows Save As dialog. There is no cloud upload, AI service, telemetry, or automatic repair.

Saved scans from the browser prototype are not automatically imported. A checked step or reviewed finding is a user note, not confirmation of a repair; these notes last for the current scan session and are included in exports.

## Diagnostic scope

- Reads Critical, Error, and Warning events from Application, System, Setup, Windows Update operational, and Device Setup Manager admin channels.
- Time windows: 1 hour, 24 hours, 3 days, or 7 days; maximum 250 events per channel; collector timeout 90 seconds.
- Groups events with identical channel, provider, ID, and message, keeping different app failures separate.
- Known explanations cover app crashes/hangs, MSI installation failures, unexpected shutdowns, Windows Update failures, service failures, and a common DCOM warning.
- Unknown events retain original evidence and are labeled as needing investigation.
- Unavailable sources and collection caps are reported. No findings does **not** certify a healthy device. Successful retries are not collected, so findings may already be resolved.
- Reads selected event logs, not every log, cache, installer text file, or crash dump. The Security log and browser history are outside this prototype’s scope.
- Some channels require additional permissions. The app does not elevate itself or bypass PowerShell execution policy.

## Explanation references

- [Microsoft: application crash events](https://learn.microsoft.com/en-us/troubleshoot/windows-server/performance/troubleshoot-application-service-crashing-behavior)
- [Microsoft: Kernel-Power event 41](https://learn.microsoft.com/en-us/troubleshoot/windows-client/performance/event-id-41-restart)
- [Microsoft: Windows Installer error codes](https://learn.microsoft.com/en-us/windows/win32/msi/error-codes)
- [Microsoft: Windows Update troubleshooting](https://support.microsoft.com/en-us/windows/troubleshoot-problems-updating-windows-188c2b0f-10a7-d72f-65b8-32d177eb136c)
- [Microsoft: expected DCOM 10016 events](https://learn.microsoft.com/en-us/troubleshoot/windows-client/application-management/event-10016-logged-when-accessing-dcom)
- [Microsoft: Get-WinEvent filtering](https://learn.microsoft.com/en-us/powershell/module/microsoft.powershell.diagnostics/get-winevent?view=powershell-5.1)
- [Electron: context isolation](https://www.electronjs.org/docs/latest/tutorial/context-isolation)
- [Electron: security guidance](https://www.electronjs.org/docs/latest/tutorial/security)
