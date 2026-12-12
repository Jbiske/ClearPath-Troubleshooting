param([string]$StartUtc,[string]$EndUtc)
$ModuleId='system'
. (Join-Path $PSScriptRoot 'common.ps1')
Read-ClearpathEvents -Name 'System warnings and failures' -Log 'System' -Levels @(1,2,3)
Read-ClearpathEvents -Name 'Setup warnings and failures' -Log 'Setup' -Levels @(1,2,3)
. (Join-Path $PSScriptRoot 'health.ps1')
Complete-ClearpathModule
