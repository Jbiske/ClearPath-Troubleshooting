@echo off
cd /d "%~dp0"
if exist "Start-EventTrail.cmd" (
  call "Start-EventTrail.cmd"
  exit /b
)
if exist "release-desktop\win-unpacked\Clearpath.exe" (
  start "" "release-desktop\win-unpacked\Clearpath.exe"
  exit /b 0
)
if exist "node_modules\electron\package.json" (
  call npm.cmd start
  exit /b
)
echo Build EventTrail with npm ci followed by npm run build,
echo or run the portable executable from the release-desktop folder.
  pause
  exit /b 1
