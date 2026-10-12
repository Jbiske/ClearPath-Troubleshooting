$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)
$script:Events = [Collections.Generic.List[object]]::new()
$script:Coverage = [Collections.Generic.List[object]]::new()
$script:Snapshots = [Collections.Generic.List[object]]::new()
function Limit-ClearpathField([string]$Value,[int]$Limit,[string]$Name,$Truncated) {
    if ($Value.Length -gt $Limit) { $Truncated.Add($Name); return $Value.Substring(0,$Limit) }
    return $Value
}
function Read-ClearpathEvents {
    param([string]$Name,[string]$Log,[string[]]$Providers,[int[]]$Ids,[int[]]$Levels,[int]$Limit=200)
    $filter=@{LogName=$Log;StartTime=[DateTime]::Parse($StartUtc).ToUniversalTime();EndTime=[DateTime]::Parse($EndUtc).ToUniversalTime()}
    if ($Providers) { $filter.ProviderName=$Providers }
    if ($Ids) { $filter.Id=$Ids }
    if ($Levels) { $filter.Level=$Levels }
    try {
        $items=@(Get-WinEvent -FilterHashtable $filter -MaxEvents $Limit -ErrorAction Stop)
        foreach ($item in $items) {
            $truncated=[Collections.Generic.List[string]]::new()
            $message=''; $renderError=$null
            try { $message=[string]$item.Message } catch { $renderError=$_.Exception.Message }
            $rawXml=$item.ToXml()
            [xml]$xml=$rawXml
            $data=@{}; $dataIndex=0
            foreach ($field in @($xml.Event.EventData.Data)) {
                if ($null -eq $field) { continue }
                $fieldName=if ($field -is [Xml.XmlElement] -and $field.HasAttribute('Name')) { $field.GetAttribute('Name') } else { "param$($dataIndex+1)" }
                $fieldValue=if ($field -is [Xml.XmlElement]) { $field.InnerText } else { [string]$field }
                $data[$fieldName]=Limit-ClearpathField $fieldValue 16384 "data.$fieldName" $truncated
                $dataIndex++
            }
            if ($xml.Event.UserData) {
                foreach ($field in $xml.Event.UserData.SelectNodes('.//*[not(*)]')) {
                    $data[$field.LocalName]=Limit-ClearpathField $field.InnerText 16384 "data.$($field.LocalName)" $truncated
                }
            }
            $properties=@($item.Properties | ForEach-Object { Limit-ClearpathField ([string]$_.Value) 16384 'properties' $truncated })
            $script:Events.Add([pscustomobject]@{
                id=[int]$item.Id;provider=[string]$item.ProviderName;log=[string]$item.LogName;level=[int]$item.Level
                recordId=[long]$item.RecordId;time=$item.TimeCreated.ToUniversalTime().ToString('o');moduleId=$ModuleId;sourceName=$Name
                activityId=[string]$xml.Event.System.Correlation.ActivityID;data=$data;properties=@($properties)
                message=(Limit-ClearpathField $message 32768 'message' $truncated)
                xml=(Limit-ClearpathField $rawXml 65536 'xml' $truncated)
                truncatedFields=@($truncated);renderError=$renderError
            })
        }
        $script:Coverage.Add([pscustomobject]@{moduleId=$ModuleId;name=$Name;log=$Log;status='read';count=$items.Count;limit=$Limit;capped=($items.Count -eq $Limit);filter=[pscustomobject]@{providers=@($Providers);ids=@($Ids);levels=@($Levels)}})
    } catch {
        if ($_.FullyQualifiedErrorId -like 'NoMatchingEventsFound*') {
            $script:Coverage.Add([pscustomobject]@{moduleId=$ModuleId;name=$Name;log=$Log;status='read';count=0;limit=$Limit;capped=$false;filter=[pscustomobject]@{providers=@($Providers);ids=@($Ids);levels=@($Levels)}})
        } else {
            $permission=$_.Exception -is [UnauthorizedAccessException] -or $_.Exception.Message -match 'access.*denied|unauthorized'
            $errorInfo=[pscustomobject]@{code=if ($permission) { 'permission-denied' } else { 'source-unavailable' };message=if ($permission) { 'Permission denied. Use an account authorized to read this log.' } else { 'The log or provider was unavailable or could not be read.' };detail=$_.Exception.Message;nativeCode=$_.FullyQualifiedErrorId}
            $script:Coverage.Add([pscustomobject]@{moduleId=$ModuleId;name=$Name;log=$Log;status='unavailable';count=0;limit=$Limit;capped=$false;error=$errorInfo})
        }
    }
}
function Read-ClearpathSnapshot {
    param([string]$Name,[scriptblock]$Read)
    try {
        $value=@(& $Read)
        $script:Snapshots.Add([pscustomobject]@{moduleId=$ModuleId;name=$Name;collectedAt=(Get-Date).ToUniversalTime().ToString('o');details=@($value);historical=$false})
        $script:Coverage.Add([pscustomobject]@{moduleId=$ModuleId;name=$Name;status='read';count=$value.Count;kind='snapshot';capped=$false})
    } catch {
        $script:Coverage.Add([pscustomobject]@{moduleId=$ModuleId;name=$Name;status='unavailable';count=0;kind='snapshot';capped=$false;error=[pscustomobject]@{code='snapshot-unavailable';message='The local configuration snapshot could not be read.';detail=$_.Exception.Message;nativeCode=$_.FullyQualifiedErrorId}})
    }
}
function Complete-ClearpathModule {
    $os='Windows'
    try { $os=(Get-CimInstance Win32_OperatingSystem -OperationTimeoutSec 5).Caption } catch {}
    [pscustomobject]@{moduleId=$ModuleId;device=[pscustomobject]@{name=$env:COMPUTERNAME;os=$os};events=@($script:Events.ToArray());coverage=@($script:Coverage.ToArray());snapshots=@($script:Snapshots.ToArray())} | ConvertTo-Json -Depth 12 -Compress
}
