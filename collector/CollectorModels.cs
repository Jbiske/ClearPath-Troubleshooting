namespace EventTrail.Collector;

public sealed class CollectorResult
{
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
}

public sealed class ConfigurationSnapshot
{
    public string ModuleId { get; set; } = "";
    public string Name { get; set; } = "";
    public string CollectedAt { get; set; } = "";
    public object? Details { get; set; }
    public bool Historical { get; set; }
}
