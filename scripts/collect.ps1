param([ValidateSet(1,24,72,168)][int]$Hours = 24)
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)
$sources = @('Application', 'System', 'Setup', 'Microsoft-Windows-WindowsUpdateClient/Operational', 'Microsoft-Windows-DeviceSetupManager/Admin')
$start = (Get-Date).AddHours(-$Hours)
$events = @()
$coverage = @()
foreach ($source in $sources) {
    try {
        $items = @(Get-WinEvent -FilterHashtable @{LogName=$source; StartTime=$start; Level=1,2,3} -MaxEvents 250 -ErrorAction Stop)
        foreach ($item in $items) {
            $message = ''
            try { $message = [string]$item.Message } catch { $message = 'Windows could not render the message for this event.' }
            if ($message.Length -gt 12000) { $message = $message.Substring(0,12000) }
            $events += [pscustomobject]@{
                id=[int]$item.Id; provider=[string]$item.ProviderName; log=$source
                level=[int]$item.Level; recordId=[long]$item.RecordId
                time=$item.TimeCreated.ToUniversalTime().ToString('o'); message=$message
            }
        }
        $coverage += [pscustomobject]@{name=$source; status='read'; count=$items.Count; capped=($items.Count -eq 250)}
    } catch {
        if ($_.FullyQualifiedErrorId -like 'NoMatchingEventsFound*') {
            $coverage += [pscustomobject]@{name=$source; status='read'; count=0; capped=$false}
        } else {
            $reason = if ($_.Exception -is [System.UnauthorizedAccessException] -or $_.Exception.Message -match 'access.*denied|unauthorized') { 'Permission required' } else { 'Unavailable or could not be read' }
            $coverage += [pscustomobject]@{name=$source; status='unavailable'; count=0; capped=$false; reason=$reason}
        }
    }
}
$osName = 'Windows'
try { $osName = (Get-CimInstance Win32_OperatingSystem -OperationTimeoutSec 5).Caption } catch {}
[pscustomobject]@{
    device=[pscustomobject]@{name=$env:COMPUTERNAME; os=$osName}
    collectedAt=(Get-Date).ToUniversalTime().ToString('o'); hours=$Hours
    events=@($events); sources=@($coverage)
} | ConvertTo-Json -Depth 6 -Compress
