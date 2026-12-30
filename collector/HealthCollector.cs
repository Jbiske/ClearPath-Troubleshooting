using System.ComponentModel;
using System.Globalization;
using System.Management;
using Microsoft.Win32;
using static EventTrail.Collector.LocalWmi;
using Row = System.Collections.Generic.Dictionary<string, object?>;

namespace EventTrail.Collector;

// The only injected providers are deterministic in-process fixtures. Neither a
// query, a namespace nor a command can be supplied through the CLI or renderer.
internal sealed partial class HealthCollector
{
    private const string Cim = @"root\cimv2";
    private const string Storage = @"root\Microsoft\Windows\Storage";
    private const int MaxRecords = 256;
    private const int MaxServices = 1024;

    internal delegate WmiRead Provider(string scope, string table, string[] fields, int limit);
    private readonly Provider provider;
    private readonly Func<(string? Edition, string Revision)> version;
    private readonly Func<List<Row>> report;

    internal HealthCollector(Provider? provider = null, Func<(string?, string)>? version = null, Func<List<Row>>? report = null)
    {
        this.provider = provider ?? ((scope, table, fields, limit) =>
            LocalWmi.Query(scope, $"SELECT {string.Join(',', fields)} FROM {table}", fields, Issue, limit));
        this.version = version ?? WindowsVersion;
        this.report = report ?? BatteryReport;
    }

    internal static (string? Edition, string Revision) WindowsVersion()
    {
        using var key = Registry.LocalMachine.OpenSubKey(@"SOFTWARE\Microsoft\Windows NT\CurrentVersion", false);
        return (key?.GetValue("EditionID") as string, key?.GetValue("UBR") is int revision ? $".{revision}" : "");
    }

    internal static CollectorError Issue(Exception failure, string source)
    {
        uint code = failure is ManagementException management ? unchecked((uint)management.ErrorCode) : unchecked((uint)failure.HResult);
        var (id, message) = failure switch
        {
            _ when CollectorError.IsPermissionDenied(failure) => ("permission-denied", "Windows denied access to one or more fields in this snapshot."),
            _ when CollectorError.IsTimeout(failure) || code is 0x80043001 or 0x00040004 => ("snapshot-timeout", "A device health query timed out."),
            Win32Exception { NativeErrorCode: 225 or 226 or 577 or 1260 or 4551 } => ("collector-blocked", "Windows security policy blocked this source."),
            _ when code is 0x800700E1 or 0x800700E2 or 0x80070241 or 0x800704EC or 0x800711C7 => ("collector-blocked", "Windows security policy blocked this source."),
            NotSupportedException => ("snapshot-unsupported", "Windows did not provide this measurement on this device."),
            _ when code is 0x8004100C or 0x80041010 or 0x8004100E => ("snapshot-unsupported", "Windows does not support a required provider or class."),
            ManagementException or IOException or Win32Exception => ("snapshot-unavailable", "A device health provider could not be read."),
            _ => ("snapshot-failed", "An unexpected error interrupted this device health source.")
        };
        return new()
        {
            Code = id, Message = message, NativeCode = CollectorError.NativeCodeFor(failure),
            Detail = EventCollector.Limit($"{source}: {failure.Message}", 2000)
        };
    }

    private sealed class Snapshot(string name, int limit)
    {
        public List<Row> Records { get; } = [];
        public List<CollectorError> Issues { get; } = [];
        public bool Capped { get; set; }
        public bool NotApplicable { get; set; }
        public void Missing(string field) => Issues.Add(Issue(new NotSupportedException("Windows supplied no usable reading."), field));

        public (ConfigurationSnapshot Snapshot, CoverageEntry Coverage) Finish()
        {
            if (!NotApplicable && Records.Count == 0 && Issues.Count == 0)
                Issues.Add(Issue(new IOException("The query returned no usable records."), name));
            if (Records.Count > limit)
            {
                Records.RemoveRange(limit, Records.Count - limit);
                Capped = true;
            }
            var error = Issues.FirstOrDefault(issue => issue.Code == "permission-denied")
                ?? Issues.FirstOrDefault(issue => issue.Code == "collector-blocked")
                ?? Issues.FirstOrDefault(issue => issue.Code == "snapshot-timeout")
                ?? Issues.FirstOrDefault(issue => issue.Code != "snapshot-unsupported")
                ?? Issues.FirstOrDefault();
            string status = error is null && !Capped ? "read" : Records.Count > 0 ? "partial" : "unavailable";
            string state = status switch
            {
                "read" when NotApplicable => "not-applicable",
                "read" => "collected",
                "partial" => "partial",
                _ => error?.Code ?? "snapshot-unavailable"
            };
            if (error?.Code == "snapshot-unavailable" && status == "partial")
                error = new() { Code = "snapshot-incomplete", Message = "Some device fields were unavailable. Readable values were retained.", Detail = error.Detail, NativeCode = error.NativeCode };
            return (new ConfigurationSnapshot
            {
                ModuleId = "system", Name = name, CollectedAt = EventCollector.Utc(DateTimeOffset.UtcNow),
                Historical = false, State = state, Details = Records.ToArray()
            }, new CoverageEntry
            {
                ModuleId = "system", Name = name, Kind = "snapshot", Status = status,
                Limit = limit, Count = Records.Count, Capped = Capped, Error = error,
                Reason = Capped ? "The snapshot record or dependency limit was reached."
                    : NotApplicable ? "Windows did not report applicable hardware." : error?.Message
            });
        }
    }

    internal void Collect(CollectorResult result)
    {
        // A broken provider cannot consume the budgets of the other snapshots.
        // Only this thread appends to the result, in stable contract order.
        Task<(ConfigurationSnapshot Snapshot, CoverageEntry Coverage)> Start(string name, Action<Snapshot> read, int limit = MaxRecords)
            => Task.Factory.StartNew(() =>
            {
                var data = new Snapshot(name, limit);
                try { read(data); }
                catch (Exception failure) { data.Issues.Add(Issue(failure, name)); }
                return data.Finish();
            }, CancellationToken.None, TaskCreationOptions.LongRunning, TaskScheduler.Default);

        var reads = new[] { Start("Device inventory", Inventory), Start("Battery health", Batteries),
            Start("Storage space", Volumes), Start("Storage health", Disks), Start("Service status", Services, MaxServices) };
        foreach (var read in reads)
        {
            var (snapshot, coverage) = read.GetAwaiter().GetResult();
            result.Snapshots.Add(snapshot);
            result.Coverage.Add(coverage);
        }
    }

    private List<Row> Read(Snapshot data, string table, string[] fields, string scope = Cim, int limit = MaxRecords)
    {
        try
        {
            var result = provider(scope, table, fields, limit);
            data.Capped |= result.Capped;
            data.Issues.AddRange(result.Errors);
            foreach (var row in result.Rows) data.Issues.AddRange(row.Errors);
            return result.Rows.Select(row => row.Values).ToList();
        }
        catch (Exception failure)
        {
            data.Issues.Add(Issue(failure, table));
            return [];
        }
    }

    private static string? Text(Row? row, string field)
    {
        var text = Convert.ToString(row?.GetValueOrDefault(field), CultureInfo.InvariantCulture)?.Trim();
        return string.IsNullOrWhiteSpace(text) ? null : text;
    }

    private void Inventory(Snapshot data)
    {
        var computer = Read(data, "Win32_ComputerSystem", ["Manufacturer", "Model", "TotalPhysicalMemory"]).FirstOrDefault();
        var os = Read(data, "Win32_OperatingSystem", ["Caption", "Version", "BuildNumber", "LastBootUpTime"]).FirstOrDefault();
        var bios = Read(data, "Win32_BIOS", ["SMBIOSBIOSVersion"]).FirstOrDefault();
        var cpu = Read(data, "Win32_Processor", ["Name"]).Select(row => Text(row, "Name")).OfType<string>().ToArray();
        int before = data.Issues.Count;
        var graphics = Read(data, "Win32_VideoController", ["Name"]).Select(row => Text(row, "Name")).OfType<string>().ToArray();
        string? graphicsError = data.Issues.Skip(before).FirstOrDefault()?.Detail;
        if (computer is null && os is null && bios is null && cpu.Length + graphics.Length == 0) return;
        string? build = Text(os, "BuildNumber"), edition = Text(os, "Caption"), lastBoot = null;
        try
        {
            var info = version();
            edition ??= info.Edition;
            if (build != null) build += info.Revision;
            if (info.Revision.Length == 0) data.Missing("Windows build revision");
        }
        catch (Exception failure) { data.Issues.Add(Issue(failure, "Windows build revision")); }
        if (Text(os, "LastBootUpTime") is string boot)
        {
            try { lastBoot = ManagementDateTimeConverter.ToDateTime(boot).ToUniversalTime().ToString("O", CultureInfo.InvariantCulture); }
            catch (Exception failure) { data.Issues.Add(Issue(failure, "LastBootUpTime")); }
        }
        var row = new Row
        {
            ["Manufacturer"] = Text(computer, "Manufacturer"), ["Model"] = Text(computer, "Model"),
            ["Processor"] = cpu, ["MemoryBytes"] = computer?.GetValueOrDefault("TotalPhysicalMemory"),
            ["OSVersion"] = Text(os, "Version"), ["OSEdition"] = edition, ["OSBuild"] = build,
            ["BiosVersion"] = Text(bios, "SMBIOSBIOSVersion"), ["VideoControllers"] = graphics,
            ["GraphicsError"] = graphicsError, ["LastBootTime"] = lastBoot
        };
        data.Records.Add(row);
        foreach (var field in row)
            if (field.Key != "GraphicsError" && field.Value is null or Array { Length: 0 }) data.Missing(field.Key);
    }

    private void Volumes(Snapshot data)
    {
        var volumes = Read(data, "Win32_LogicalDisk WHERE DriveType=3", ["DeviceID", "FileSystem", "Size", "FreeSpace"]);
        if (volumes.Count == 0 && data.Issues.Count == 0) data.NotApplicable = true;
        foreach (var volume in volumes)
        {
            var row = new Row
            {
                ["Drive"] = Text(volume, "DeviceID"), ["FileSystem"] = Text(volume, "FileSystem"),
                ["SizeBytes"] = volume.GetValueOrDefault("Size"), ["FreeBytes"] = volume.GetValueOrDefault("FreeSpace")
            };
            data.Records.Add(row);
            if (row.Values.Contains(null)) data.Missing("Fixed volume fields");
        }
    }

    private static string? DiskEnum(object? value, string[] names)
    {
        if (value is null) return null;
        int index = Convert.ToInt32(value, CultureInfo.InvariantCulture);
        return index >= 0 && index < names.Length ? names[index] : $"Unknown ({index})";
    }

    private void Disks(Snapshot data)
    {
        var disks = Read(data, "MSFT_PhysicalDisk", ["UniqueId", "DeviceId", "FriendlyName", "MediaType", "BusType", "Size", "HealthStatus", "OperationalStatus"], Storage);
        if (disks.Count == 0) { data.NotApplicable = data.Issues.Count == 0; return; }
        int before = data.Issues.Count;
        string[] readings = ["Wear", "Temperature", "PowerOnHours", "ReadErrorsUncorrected", "WriteErrorsUncorrected"];
        var counters = Read(data, "MSFT_StorageReliabilityCounter", ["DeviceId", ..readings], Storage);
        string? failure = data.Issues.Skip(before).FirstOrDefault()?.Detail;
        foreach (var disk in disks)
        {
            var id = Text(disk, "DeviceId");
            var counter = Unique(counters, "DeviceId", id);
            if (Unique(disks, "DeviceId", id) is null) counter = null;
            var operations = disk.GetValueOrDefault("OperationalStatus") as Array;
            var row = new Row
            {
                ["Id"] = Text(disk, "UniqueId") ?? (id is null ? null : "device-" + id),
                ["Name"] = Text(disk, "FriendlyName"), ["SizeBytes"] = disk.GetValueOrDefault("Size"),
                ["MediaType"] = DiskEnum(disk.GetValueOrDefault("MediaType"), ["Unspecified", "Unknown", "Unknown", "HDD", "SSD", "SCM"]),
                ["BusType"] = DiskEnum(disk.GetValueOrDefault("BusType"), ["Unknown", "SCSI", "ATAPI", "ATA", "1394", "SSA", "Fibre Channel", "USB", "RAID", "iSCSI", "SAS", "SATA", "SD", "MMC", "Virtual", "File Backed Virtual", "Storage Spaces", "NVMe", "SCM", "UFS"]),
                ["HealthStatus"] = DiskEnum(disk.GetValueOrDefault("HealthStatus"), ["Healthy", "Warning", "Unhealthy", "Unknown", "Unknown", "Unknown"]),
                ["OperationalStatus"] = operations?.Cast<object>().Select(value => DiskEnum(value,
                    ["Unknown", "Other", "OK", "Degraded", "Stressed", "Predictive Failure", "Error", "Non-Recoverable Error", "Starting", "Stopping", "Stopped", "In Service", "No Contact", "Lost Communication", "Aborted", "Dormant", "Supporting Entity in Error", "Completed", "Power Mode", "Relocating"])).ToArray() ?? []
            };
            if (row.Values.Contains(null) || operations is not { Length: > 0 }) data.Missing("Physical disk fields");
            foreach (string field in readings) row[field] = counter?.GetValueOrDefault(field);
            bool incomplete = readings.Any(field => row[field] is null);
            row["CounterError"] = failure ?? (incomplete ? "No unique, complete set of reliability counters was reported for this disk." : null);
            if (incomplete && failure is null) data.Missing("Storage reliability counters");
            data.Records.Add(row);
        }
    }

    private static Row? Unique(List<Row> rows, string field, string? id)
    {
        if (id is null) return null;
        var matches = rows.Where(row => string.Equals(Text(row, field), id, StringComparison.OrdinalIgnoreCase)).Take(2).ToArray();
        return matches.Length == 1 ? matches[0] : null;
    }

    // A WMI reference is an object path. Read the quoted Name key locally,
    // without binding to the referenced object or following a server path.
    private static string? ServiceKey(string? path)
    {
        if (path is null) return null;
        const string marker = ".Name=\"";
        int start = path.IndexOf(marker, StringComparison.OrdinalIgnoreCase);
        return start >= 0 && path.EndsWith('"') && path.Length > start + marker.Length + 1
            ? path[(start + marker.Length)..^1].Replace("\\\"", "\"").Replace("\\\\", "\\") : null;
    }

    private void Services(Snapshot data)
    {
        var services = Read(data, "Win32_Service", ["Name", "DisplayName", "State", "StartMode"], limit: MaxServices);
        if (services.Count == 0) return;
        var dependencies = new Dictionary<string, HashSet<string>>(StringComparer.OrdinalIgnoreCase);
        int before = data.Issues.Count;
        var links = Read(data, "Win32_DependentService", ["Dependent", "Antecedent"], limit: 4096);
        foreach (var link in links)
        {
            string? service = ServiceKey(Text(link, "Dependent")), dependency = ServiceKey(Text(link, "Antecedent"));
            if (service is null || dependency is null) { data.Missing("Service dependency name"); continue; }
            if (!dependencies.TryGetValue(service, out var names)) dependencies[service] = names = new(StringComparer.OrdinalIgnoreCase);
            names.Add(dependency);
        }
        bool complete = !data.Capped && data.Issues.Count == before;
        foreach (var service in services)
        {
            string? name = Text(service, "Name");
            if (name is null || Text(service, "State") is null || Text(service, "StartMode") is null) data.Missing("Service configuration");
            data.Records.Add(new Row
            {
                ["Name"] = name, ["DisplayName"] = Text(service, "DisplayName"),
                ["State"] = Text(service, "State"), ["StartMode"] = Text(service, "StartMode"),
                ["Dependencies"] = dependencies.GetValueOrDefault(name ?? "")?.Order(StringComparer.OrdinalIgnoreCase).ToArray() ?? [],
                ["DependenciesComplete"] = complete
            });
        }
    }
}
