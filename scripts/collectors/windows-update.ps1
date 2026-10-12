param([string]$StartUtc,[string]$EndUtc)
$ModuleId='windows-update'
. (Join-Path $PSScriptRoot 'common.ps1')
Read-ClearpathEvents -Name 'Windows Update system outcomes' -Log 'System' -Providers @('Microsoft-Windows-WindowsUpdateClient') -Ids @(19,20,21,25,31)
Read-ClearpathEvents -Name 'Windows Update operational failures' -Log 'Microsoft-Windows-WindowsUpdateClient/Operational' -Levels @(1,2,3)
Read-ClearpathEvents -Name 'Windows Update operational outcomes' -Log 'Microsoft-Windows-WindowsUpdateClient/Operational' -Providers @('Microsoft-Windows-WindowsUpdateClient') -Ids @(19,20)
Complete-ClearpathModule
