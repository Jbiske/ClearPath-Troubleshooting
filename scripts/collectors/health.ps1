# Current device snapshots only. The .NET investigation collector owns System and Setup events.
$ErrorActionPreference='Stop'
$ProgressPreference='SilentlyContinue'
$WarningPreference='SilentlyContinue'
[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false)
$coverage=[Collections.Generic.List[object]]::new()
$snapshots=[Collections.Generic.List[object]]::new()

function Add-HealthIssue {
    param([Management.Automation.ErrorRecord]$Failure)
    $exception=$Failure.Exception
    $code='snapshot-unavailable'
    if ($Failure.CategoryInfo.Category -eq 'PermissionDenied' -or $exception -is [UnauthorizedAccessException] -or
        $exception.HResult -in @(0x80070005,0x80070522,0x80041003) -or
        ($exception -is [Microsoft.Management.Infrastructure.CimException] -and $exception.StatusCode -eq 'AccessDenied')) {
        $code='permission-denied'
    } elseif ($Failure.CategoryInfo.Category -eq 'OperationTimeout' -or $exception -is [TimeoutException]) {
        $code='snapshot-timeout'
    }
    $issues.Add([pscustomobject]@{code=$code;nativeCode=$Failure.FullyQualifiedErrorId;detail=$exception.Message})
}

function Read-ClearpathSnapshot {
    param([string]$Name,[scriptblock]$Read)
    $issues=[Collections.Generic.List[object]]::new()
    $rows=[Collections.Generic.List[object]]::new()
    $limit=256
    try {
        & $Read | Select-Object -First ($limit+1) | ForEach-Object { $rows.Add($_) }
    } catch { Add-HealthIssue $_ }
    $capped=$rows.Count -gt $limit
    if ($capped) { $rows.RemoveAt($limit) }

    $entry=[ordered]@{moduleId='system';name=$Name;kind='snapshot';status='read';count=$rows.Count;limit=$limit;capped=$capped}
    if ($issues.Count) {
        $entry.status=if ($rows.Count) { 'partial' } else { 'unavailable' }
        $issue=$issues | Where-Object code -eq 'permission-denied' | Select-Object -First 1
        if (!$issue) { $issue=$issues[0] }
        if ($rows.Count -and $issue.code -eq 'snapshot-unavailable') { $issue.code='snapshot-incomplete' }
        $message=switch ($issue.code) {
            'permission-denied' { 'Windows denied access to one or more fields in this snapshot.' }
            'snapshot-timeout' { 'A device health query exceeded its time limit.' }
            'snapshot-incomplete' { 'Some device health fields were unavailable. Retained values remain available.' }
            default { 'This device health snapshot could not be read.' }
        }
        $entry.error=[pscustomobject]@{code=$issue.code;message=$message;nativeCode=$issue.nativeCode;detail=$issue.detail}
    }
    if ($capped) { $entry.status='partial'; $entry.reason='The snapshot record limit was reached.' }
    $coverage.Add([pscustomobject]$entry)
    $snapshots.Add([pscustomobject]@{moduleId='system';name=$Name;collectedAt=[DateTime]::UtcNow.ToString('o');historical=$false;details=$rows.ToArray()})
}

Read-ClearpathSnapshot -Name 'Device inventory' -Read {
    $computer=$null; $os=$null; $bios=$null; $cpu=@()
    try { $computer=Get-CimInstance Win32_ComputerSystem -OperationTimeoutSec 5 } catch { Add-HealthIssue $_ }
    try { $os=Get-CimInstance Win32_OperatingSystem -OperationTimeoutSec 5 } catch { Add-HealthIssue $_ }
    try { $bios=Get-CimInstance Win32_BIOS -OperationTimeoutSec 5 } catch { Add-HealthIssue $_ }
    try { $cpu=@(Get-CimInstance Win32_Processor -OperationTimeoutSec 5 | ForEach-Object { $_.Name.Trim() }) } catch { Add-HealthIssue $_ }
    $graphics=@(); $graphicsError=$null
    try { $graphics=@(Get-CimInstance Win32_VideoController -OperationTimeoutSec 5 | ForEach-Object { $_.Name }) } catch { Add-HealthIssue $_; $graphicsError=$_.Exception.Message }
    if (!$computer -and !$os -and !$bios -and !$cpu.Count -and !$graphics.Count) {
        if (!$issues.Count) { throw 'The device inventory providers returned no records.' }
        return
    }
    $build=[string]$os.BuildNumber
    if ($build) {
        try { $revision=Get-ItemPropertyValue -LiteralPath 'HKLM:\SOFTWARE\Microsoft\Windows NT\CurrentVersion' -Name UBR; $build+='.'+[string]$revision } catch { Add-HealthIssue $_ }
    }
    $lastBoot=if ($os.LastBootUpTime) { $os.LastBootUpTime.ToUniversalTime().ToString('o') }
    [pscustomobject]@{Manufacturer=$computer.Manufacturer;Model=$computer.Model;Processor=$cpu;MemoryBytes=$computer.TotalPhysicalMemory;OSVersion=$os.Version;OSBuild=$build;BiosVersion=$bios.SMBIOSBIOSVersion;VideoControllers=$graphics;GraphicsError=$graphicsError;LastBootTime=$lastBoot}
}

Read-ClearpathSnapshot -Name 'Battery health' -Read {
    $present=@(Get-CimInstance Win32_Battery -OperationTimeoutSec 5)
    if ($present.Count -eq 0) { [pscustomobject]@{Id='no-battery';State='not-present';Name='Battery';Note='Windows did not report a battery.'}; return }
    # Match capacity and cycle records by InstanceName, never by array position.
    $batteryErrors=[Collections.Generic.List[string]]::new()
    $static=@(); $full=@(); $cycles=@()
    try { $static=@(Get-CimInstance -Namespace root/wmi -ClassName BatteryStaticData -OperationTimeoutSec 5) } catch { Add-HealthIssue $_; $batteryErrors.Add('Design capacity: '+$_.Exception.Message) }
    try { $full=@(Get-CimInstance -Namespace root/wmi -ClassName BatteryFullChargedCapacity -OperationTimeoutSec 5) } catch { Add-HealthIssue $_; $batteryErrors.Add('Full-charge capacity: '+$_.Exception.Message) }
    try { $cycles=@(Get-CimInstance -Namespace root/wmi -ClassName BatteryCycleCount -OperationTimeoutSec 5) } catch { Add-HealthIssue $_; $batteryErrors.Add('Cycle count: '+$_.Exception.Message) }
    $needsReport=!$static.Count -or @($static | Where-Object { !$_.DesignedCapacity -or $_.DesignedCapacity -eq [uint32]::MaxValue }).Count -gt 0
    foreach ($item in $static) { if (@($full | Where-Object { $_.InstanceName -eq $item.InstanceName -and $_.FullChargedCapacity -gt 0 -and $_.FullChargedCapacity -lt [uint32]::MaxValue }).Count -ne 1) { $needsReport=$true } }
    if ($needsReport) {
        # A generated diagnostic report is a fallback for incomplete firmware WMI providers.
        # Only a fresh, uniquely named temporary file is created and removed.
        $reportPath=Join-Path ([IO.Path]::GetTempPath()) ('eventtrail-battery-'+[guid]::NewGuid().ToString('N')+'.xml')
        try {
            $powercfg=Join-Path $env:SystemRoot 'System32\powercfg.exe'
            $process=[Diagnostics.Process]::new()
            try {
                $process.StartInfo.FileName=$powercfg
                $process.StartInfo.Arguments='/batteryreport /xml /duration 7 /output "'+$reportPath+'"'
                $process.StartInfo.UseShellExecute=$false
                $process.StartInfo.CreateNoWindow=$true
                $process.StartInfo.WindowStyle=[Diagnostics.ProcessWindowStyle]::Hidden
                $process.StartInfo.RedirectStandardOutput=$true
                $process.StartInfo.RedirectStandardError=$true
                [void]$process.Start()
                if (!$process.WaitForExit(10000)) { $process.Kill(); throw 'Windows battery report exceeded its 10-second limit.' }
                if ($process.ExitCode -ne 0) { throw 'Windows could not generate a battery report.' }
            } finally { $process.Dispose() }
            if ((Get-Item -LiteralPath $reportPath).Length -gt 8MB) { throw 'Windows battery report exceeded its size limit.' }
            $settings=[Xml.XmlReaderSettings]::new(); $settings.DtdProcessing=[Xml.DtdProcessing]::Prohibit; $settings.XmlResolver=$null
            $reader=[Xml.XmlReader]::Create($reportPath,$settings)
            try { $document=[Xml.XmlDocument]::new(); $document.XmlResolver=$null; $document.Load($reader) } finally { $reader.Dispose() }
            $reportBatteries=@($document.SelectNodes('/*[local-name()="BatteryReport"]/*[local-name()="Batteries"]/*[local-name()="Battery"]'))
            if (!$reportBatteries.Count) { throw 'The battery report contained no battery records.' }
            $converted=@(foreach ($battery in $reportBatteries) {
                $design=$null; $charged=$null; $count=$null; $parsed=0L
                if ([long]::TryParse([string]$battery.DesignCapacity,[ref]$parsed) -and $parsed -gt 0 -and $parsed -lt [uint32]::MaxValue) { $design=$parsed }
                if ([long]::TryParse([string]$battery.FullChargeCapacity,[ref]$parsed) -and $parsed -gt 0 -and $parsed -lt [uint32]::MaxValue) { $charged=$parsed }
                if ([long]::TryParse([string]$battery.CycleCount,[ref]$parsed) -and $parsed -gt 0 -and $parsed -lt [uint32]::MaxValue) { $count=$parsed }
                $hash=[Security.Cryptography.SHA256]::Create()
                try { $identity=[BitConverter]::ToString($hash.ComputeHash([Text.Encoding]::UTF8.GetBytes(([string]$battery.Id+'|'+[string]$battery.SerialNumber)))).Replace('-','') } finally { $hash.Dispose() }
                [pscustomobject]@{Id=('report-'+$identity);State='present';Name=if ($battery.Id) { [string]$battery.Id } else { 'Battery' };DesignedCapacity=$design;FullChargedCapacity=$charged;CycleCount=$count;CapacityUnit='mWh';Source='Windows battery report';Errors=@($batteryErrors.ToArray());Note='Windows battery report fallback used because firmware WMI readings were incomplete.'}
            })
            $converted
            return
        } catch { Add-HealthIssue $_; $batteryErrors.Add('Battery report fallback: '+$_.Exception.Message) }
        finally { if ([IO.File]::Exists($reportPath)) { [IO.File]::Delete($reportPath) } }
    }
    if (!$static.Count) {
        if ($full.Count) {
            foreach ($battery in $full) {
                $matchingCycles=@($cycles | Where-Object { $_.InstanceName -eq $battery.InstanceName })
                [pscustomobject]@{Id=$battery.InstanceName;State='present';Name='Battery';DesignedCapacity=$null;FullChargedCapacity=if ($battery.FullChargedCapacity -gt 0 -and $battery.FullChargedCapacity -lt [uint32]::MaxValue) { $battery.FullChargedCapacity } else { $null };CycleCount=if ($matchingCycles.Count -eq 1 -and $matchingCycles[0].CycleCount -gt 0 -and $matchingCycles[0].CycleCount -lt [uint32]::MaxValue) { $matchingCycles[0].CycleCount } else { $null };CapacityUnit='unknown';Errors=@($batteryErrors.ToArray());Note='A battery is present, but design capacity could not be read.'}
            }
        } else { [pscustomobject]@{Id='battery-unavailable';State='present';Name='Battery';DesignedCapacity=$null;FullChargedCapacity=$null;CycleCount=$null;Errors=@($batteryErrors.ToArray());Note='A battery is present, but its capacity readings are unavailable.'} }
        return
    }
    foreach ($battery in $static) {
        $matchingFull=@($full | Where-Object { $_.InstanceName -eq $battery.InstanceName })
        $matchingCycles=@($cycles | Where-Object { $_.InstanceName -eq $battery.InstanceName })
        $design=$battery.DesignedCapacity; $charged=$null; $count=$null
        if ($matchingFull.Count -eq 1) { $charged=$matchingFull[0].FullChargedCapacity }
        if ($matchingCycles.Count -eq 1 -and $matchingCycles[0].CycleCount -gt 0 -and $matchingCycles[0].CycleCount -lt [uint32]::MaxValue) { $count=$matchingCycles[0].CycleCount }
        if ($design -le 0 -or $design -eq [uint32]::MaxValue) { $design=$null }
        if ($charged -le 0 -or $charged -eq [uint32]::MaxValue) { $charged=$null }
        [pscustomobject]@{Id=$battery.InstanceName;State='present';Name=('Battery '+([array]::IndexOf($static,$battery)+1));DesignedCapacity=$design;FullChargedCapacity=$charged;CycleCount=$count;CapacityUnit=if ($battery.Capabilities -band 0x40000000) { 'relative' } else { 'mWh' };Errors=@($batteryErrors.ToArray());Note='Capacity and cycle data are reported by the battery firmware. A zero cycle count is treated as unavailable.'}
    }
}

Read-ClearpathSnapshot -Name 'Storage space' -Read {
    Get-CimInstance Win32_LogicalDisk -Filter 'DriveType=3' -OperationTimeoutSec 5 | ForEach-Object {
        [pscustomobject]@{Drive=$_.DeviceID;FileSystem=$_.FileSystem;SizeBytes=$_.Size;FreeBytes=$_.FreeSpace}
    }
}

Read-ClearpathSnapshot -Name 'Storage health' -Read {
    $disks=@(Get-PhysicalDisk -ErrorAction Stop)
    foreach ($disk in $disks) {
        $counter=$null; $counterError=$null
        try { $counter=$disk | Get-StorageReliabilityCounter -ErrorAction Stop } catch { Add-HealthIssue $_; $counterError=$_.Exception.Message }
        [pscustomobject]@{Id=if ($disk.UniqueId) { [string]$disk.UniqueId } else { 'device-'+$disk.DeviceId };Name=$disk.FriendlyName;MediaType=[string]$disk.MediaType;BusType=[string]$disk.BusType;SizeBytes=$disk.Size;HealthStatus=[string]$disk.HealthStatus;OperationalStatus=@($disk.OperationalStatus | ForEach-Object { [string]$_ });Wear=$counter.Wear;Temperature=$counter.Temperature;PowerOnHours=$counter.PowerOnHours;ReadErrorsUncorrected=$counter.ReadErrorsUncorrected;WriteErrorsUncorrected=$counter.WriteErrorsUncorrected;CounterError=$counterError}
    }
}

[pscustomobject]@{
    protocolVersion=1
    moduleId='system'
    device=[pscustomobject]@{name=$env:COMPUTERNAME;os='Windows'}
    events=@()
    coverage=$coverage.ToArray()
    snapshots=$snapshots.ToArray()
} | ConvertTo-Json -Depth 12 -Compress
