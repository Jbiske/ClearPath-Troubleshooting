param([string]$StartUtc,[string]$EndUtc)
$ModuleId='networking'
. (Join-Path $PSScriptRoot 'common.ps1')
Read-ClearpathEvents -Name 'Wireless connection outcomes' -Log 'Microsoft-Windows-WLAN-AutoConfig/Operational' -Ids @(8001,8002,8003,11001,11002)
Read-ClearpathEvents -Name 'DNS lookup timeouts' -Log 'System' -Providers @('Microsoft-Windows-DNS-Client') -Ids @(1014)
Read-ClearpathEvents -Name 'Network driver warnings' -Log 'System' -Providers @('Microsoft-Windows-TCPIP','Microsoft-Windows-NDIS','Netwtw*') -Levels @(1,2,3)
Read-ClearpathSnapshot -Name 'Current network adapters' -Read { Get-NetAdapter -ErrorAction Stop | Select-Object Name,InterfaceDescription,InterfaceGuid,ifIndex,Status,LinkSpeed,DriverVersion }
Read-ClearpathSnapshot -Name 'Current IP configuration' -Read { Get-NetIPConfiguration -ErrorAction Stop | Select-Object InterfaceAlias,InterfaceIndex,@{n='IPv4Addresses';e={@($_.IPv4Address.IPAddress)}},@{n='IPv4Gateway';e={@($_.IPv4DefaultGateway.NextHop)}},@{n='DnsServers';e={@($_.DNSServer.ServerAddresses)}} }
Read-ClearpathSnapshot -Name 'Current network profiles' -Read { Get-NetConnectionProfile -ErrorAction Stop | Select-Object Name,InterfaceAlias,InterfaceIndex,NetworkCategory,IPv4Connectivity,IPv6Connectivity }
Complete-ClearpathModule
