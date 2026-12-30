@echo off
setlocal
set "ELECTRON_RUN_AS_NODE="
cd /d "%~dp0"
if exist "release-desktop\win-unpacked\EventTrail.exe" (
  start "" "release-desktop\win-unpacked\EventTrail.exe"
  if errorlevel 1 (
    echo EventTrail could not start. Review the Windows error above.
    pause
    exit /b 1
  )
  exit /b 0
)
if exist "node_modules\electron\package.json" (
  call npm.cmd start
  if errorlevel 1 (
    echo Development startup failed. Check the build output above.
    echo Development requires Node.js and the SDK pinned in global.json.
    pause
    exit /b 1
  )
  exit /b 0
)
echo Install Node.js and the SDK pinned in global.json, then run npm ci and npm run build,
echo or run the portable executable from the release-desktop folder.
pause
exit /b 1
