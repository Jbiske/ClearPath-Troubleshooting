param([string]$StartUtc,[string]$EndUtc)
$ModuleId='applications'
. (Join-Path $PSScriptRoot 'common.ps1')
Read-ClearpathEvents -Name 'Application warnings and failures' -Log 'Application' -Levels @(1,2,3)
Read-ClearpathEvents -Name 'Application crash reporting' -Log 'Application' -Providers @('Windows Error Reporting') -Ids @(1001)
Read-ClearpathEvents -Name 'Installer outcomes' -Log 'Application' -Providers @('MsiInstaller') -Ids @(1033,11707,11708)
Complete-ClearpathModule
