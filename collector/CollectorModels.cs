using System.ComponentModel;
using System.Globalization;
using System.Management;

namespace EventTrail.Collector;

public sealed class CollectorResult
{
    internal const int Version = 1;
    public int ProtocolVersion => Version;
    public string ModuleId { get; set; } = "";
    public DeviceInfo Device { get; set; } = new();
    public List<CollectedEvent> Events { get; set; } = [];
    public List<CoverageEntry> Coverage { get; set; } = [];
    public List<ConfigurationSnapshot> Snapshots { get; set; } = [];
}

public sealed class DeviceInfo
{
    public string Name { get; set; } = "This device";
    public string Os { get; set; } = "Windows";
}

public sealed class CollectedEvent
{
    public int Id { get; set; }
    public string Provider { get; set; } = "";
    public string Log { get; set; } = "";
    public int Level { get; set; }
    public long RecordId { get; set; }
    public string Time { get; set; } = "";
    public string ModuleId { get; set; } = "";
    public string SourceName { get; set; } = "";
    public string ActivityId { get; set; } = "";
    public Dictionary<string, string> Data { get; set; } = new(StringComparer.OrdinalIgnoreCase);
    public List<string> Properties { get; set; } = [];
    public string Message { get; set; } = "";
    public string Xml { get; set; } = "";
    public List<string> TruncatedFields { get; set; } = [];
    public string? RenderError { get; set; }
    public List<string> ReadErrors { get; set; } = [];
}

public sealed class CoverageEntry
{
    public string ModuleId { get; set; } = "";
    public string Name { get; set; } = "";
    public string? Log { get; set; }
    public string Status { get; set; } = "read";
    public int Count { get; set; }
    public int? Limit { get; set; }
    public bool Capped { get; set; }
    public string? Kind { get; set; }
    public CollectorError? Error { get; set; }
    public object? Filter { get; set; }
    public string? Reason { get; set; }
}

public sealed class CollectorError
{
    public string Code { get; set; } = "";
    public string Message { get; set; } = "";
    public string? Detail { get; set; }
    public string? NativeCode { get; set; }

    // Match the full HRESULT. Codes from other facilities can have the same low word.
    internal static bool IsPermissionDenied(Exception error) => error is UnauthorizedAccessException
        or Win32Exception { NativeErrorCode: 5 or 1314 }
        or ManagementException { ErrorCode: ManagementStatus.AccessDenied }
        || unchecked((uint)error.HResult) is 0x80070005 or 0x80070522 or 0x80041003;

    internal static bool IsTimeout(Exception error) => error is TimeoutException
        or Win32Exception { NativeErrorCode: 258 or 1460 }
        || unchecked((uint)error.HResult) is 0x80070102 or 0x800705B4;

    internal static string NativeCodeFor(Exception error) => error switch
    {
        ManagementException management => $"0x{unchecked((uint)management.ErrorCode):X8}",
        Win32Exception win32 => win32.NativeErrorCode.ToString(CultureInfo.InvariantCulture),
        _ => $"0x{unchecked((uint)error.HResult):X8}"
    };
}

public sealed class ConfigurationSnapshot
{
    public string ModuleId { get; set; } = "";
    public string Name { get; set; } = "";
    public string? State { get; set; }
    public string CollectedAt { get; set; } = "";
    public object? Details { get; set; }
    public bool Historical { get; set; }
}
