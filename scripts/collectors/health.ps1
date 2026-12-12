# Loaded by system.ps1 after common.ps1. Each source fails independently.
Read-ClearpathSnapshot -Name 'Device inventory' -Read {
    $computer=Get-CimInstance Win32_ComputerSystem -OperationTimeoutSec 5
    $os=Get-CimInstance Win32_OperatingSystem -OperationTimeoutSec 5
    $bios=Get-CimInstance Win32_BIOS -OperationTimeoutSec 5
    $cpu=@(Get-CimInstance Win32_Processor -OperationTimeoutSec 5 | ForEach-Object { $_.Name.Trim() })
    $graphics=@(); $graphicsError=$null
    try { $graphics=@(Get-CimInstance Win32_VideoController -OperationTimeoutSec 5 | ForEach-Object { $_.Name }) } catch { $graphicsError=$_.Exception.Message }
    $build=[string]$os.BuildNumber
    try { $revision=Get-ItemPropertyValue -LiteralPath 'HKLM:\SOFTWARE\Microsoft\Windows NT\CurrentVersion' -Name UBR; $build+='.'+[string]$revision } catch {}
    [pscustomobject]@{Manufacturer=$computer.Manufacturer;Model=$computer.Model;Processor=$cpu;MemoryBytes=$computer.TotalPhysicalMemory;OSVersion=$os.Version;OSBuild=$build;BiosVersion=$bios.SMBIOSBIOSVersion;VideoControllers=$graphics;GraphicsError=$graphicsError;LastBootTime=$os.LastBootUpTime.ToUniversalTime().ToString('o')}
}

Read-ClearpathSnapshot -Name 'Battery health' -Read {
    $present=@(Get-CimInstance Win32_Battery -OperationTimeoutSec 5)
    if ($present.Count -eq 0) { [pscustomobject]@{Id='no-battery';State='not-present';Name='Battery';Note='Windows did not report a battery.'}; return }
    # Match capacity and cycle records by InstanceName, never by array position.
    $batteryErrors=[Collections.Generic.List[string]]::new()
    $static=@(); $full=@(); $cycles=@()
    try { $static=@(Get-CimInstance -Namespace root/wmi -ClassName BatteryStaticData -OperationTimeoutSec 5) } catch { $batteryErrors.Add('Design capacity: '+$_.Exception.Message) }
    try { $full=@(Get-CimInstance -Namespace root/wmi -ClassName BatteryFullChargedCapacity -OperationTimeoutSec 5) } catch { $batteryErrors.Add('Full-charge capacity: '+$_.Exception.Message) }
    try { $cycles=@(Get-CimInstance -Namespace root/wmi -ClassName BatteryCycleCount -OperationTimeoutSec 5) } catch { $batteryErrors.Add('Cycle count: '+$_.Exception.Message) }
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
        } catch { $batteryErrors.Add('Battery report fallback: '+$_.Exception.Message) }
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
        try { $counter=$disk | Get-StorageReliabilityCounter -ErrorAction Stop } catch { $counterError=$_.Exception.Message }
        [pscustomobject]@{Id=if ($disk.UniqueId) { [string]$disk.UniqueId } else { 'device-'+$disk.DeviceId };Name=$disk.FriendlyName;MediaType=[string]$disk.MediaType;BusType=[string]$disk.BusType;SizeBytes=$disk.Size;HealthStatus=[string]$disk.HealthStatus;OperationalStatus=@($disk.OperationalStatus | ForEach-Object { [string]$_ });Wear=$counter.Wear;Temperature=$counter.Temperature;PowerOnHours=$counter.PowerOnHours;ReadErrorsUncorrected=$counter.ReadErrorsUncorrected;WriteErrorsUncorrected=$counter.WriteErrorsUncorrected;CounterError=$counterError}
    }
}
