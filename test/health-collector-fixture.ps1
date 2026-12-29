# Offline collector contract: all provider calls are mocked, no host data is queried.
param([switch]$DenyBattery,[switch]$DenyBios,[switch]$Bundled)
$ErrorActionPreference='Stop'
function Get-CimInstance {
    param([string]$ClassName,[string]$Namespace,[string]$Filter,[int]$OperationTimeoutSec)
    switch ($ClassName) {
        'Win32_ComputerSystem' { [pscustomobject]@{Manufacturer='Fixture';Model='Notebook';TotalPhysicalMemory=17179869184} }
        'Win32_OperatingSystem' { [pscustomobject]@{Version='10.0.26100';BuildNumber='26100';LastBootUpTime=[datetime]'2026-12-01T12:00:00Z'} }
        'Win32_BIOS' {
            if ($DenyBios) { throw [UnauthorizedAccessException]::new('Fixture access denied') }
            [pscustomobject]@{SMBIOSBIOSVersion='1.2.3'}
        }
        'Win32_Processor' { [pscustomobject]@{Name='Fixture CPU'} }
        'Win32_VideoController' { throw 'Graphics provider unavailable' }
        'Win32_Battery' {
            if ($DenyBattery) { throw [UnauthorizedAccessException]::new('Fixture access denied') }
            [pscustomobject]@{Name='Battery A'}; [pscustomobject]@{Name='Battery B'}
        }
        'BatteryStaticData' {
            [pscustomobject]@{InstanceName='battery-a';DesignedCapacity=60000;Capabilities=0}
            [pscustomobject]@{InstanceName='battery-b';DesignedCapacity=100;Capabilities=0x40000000}
        }
        'BatteryFullChargedCapacity' {
            [pscustomobject]@{InstanceName='battery-b';FullChargedCapacity=90}
            [pscustomobject]@{InstanceName='battery-a';FullChargedCapacity=39000}
        }
        'BatteryCycleCount' {
            [pscustomobject]@{InstanceName='battery-b';CycleCount=0}
            [pscustomobject]@{InstanceName='battery-a';CycleCount=157}
        }
        'Win32_LogicalDisk' { [pscustomobject]@{DeviceID='C:';FileSystem='NTFS';Size=100000000000;FreeSpace=0} }
        default { throw ('Unexpected provider: '+$ClassName) }
    }
}
function Get-ItemPropertyValue { param($LiteralPath,$Name); 123 }
function Get-PhysicalDisk { [CmdletBinding()]param(); [pscustomobject]@{UniqueId='fixture-disk';FriendlyName='Fixture SSD';DeviceId=0;MediaType='SSD';BusType='NVMe';Size=100000000000;HealthStatus='Healthy';OperationalStatus=@('OK')} }
function Get-StorageReliabilityCounter { [CmdletBinding()]param([Parameter(ValueFromPipeline=$true)]$PhysicalDisk); process { throw 'Counters unavailable' } }
$scriptPath=if ($Bundled) { '../release-desktop/win-unpacked/resources/collector/health.ps1' } else { '../scripts/collectors/health.ps1' }
& (Join-Path $PSScriptRoot $scriptPath)
