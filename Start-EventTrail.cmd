@echo off
cd /d "%~dp0"
if exist "release-desktop\win-unpacked\EventTrail.exe" (
  start "" "release-desktop\win-unpacked\EventTrail.exe"
  exit /b 0
)
if exist "node_modules\electron\dist\electron.exe" (
  call npm.cmd start
  if errorlevel 1 (
    echo Development startup failed. Check the build output above.
    echo Development requires Node.js and the .NET 10 SDK.
    pause
    exit /b 1
  )
  exit /b 0
)
echo Install Node.js and the .NET 10 SDK, then run npm ci and npm run build,
echo or run the portable executable from the release-desktop folder.
pause
exit /b 1
