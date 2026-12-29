using System.ComponentModel;
using System.Globalization;
using System.Management;
using System.Net;
using System.Net.NetworkInformation;
using System.Net.Sockets;

namespace EventTrail.Collector;

/// <summary>Reads current local configuration. It does not test connectivity or change settings.</summary>
internal static class NetworkCollector
{
    private const int MaxRecords = 256;
    private static readonly TimeSpan QueryTimeout = TimeSpan.FromSeconds(5);
    private const string StandardCim = @"root\StandardCimv2";

    public static void Collect(string moduleId, CollectorResult result)
    {
        AddSnapshot(moduleId, result, "Current network adapters", ReadAdapters);
        AddSnapshot(moduleId, result, "Current IP configuration", ReadIpConfiguration);
        AddSnapshot(moduleId, result, "Current network profiles", ReadProfiles);
    }

    private sealed class SnapshotRead
    {
        public List<Dictionary<string, object?>> Records { get; } = [];
        public List<CollectorError> Errors { get; } = [];
        public List<string> Reasons { get; } = [];
        public bool Capped { get; set; }
    }

    private sealed class RawRow
    {
        public Dictionary<string, object?> Values { get; } = new(StringComparer.OrdinalIgnoreCase);
        public List<CollectorError> Errors { get; } = [];
    }

    private sealed class WmiRead
    {
        public List<RawRow> Rows { get; } = [];
        public List<CollectorError> Errors { get; } = [];
        public bool Capped { get; set; }

        public WmiRead Copy()
        {
            lock (this)
            {
                var copy = new WmiRead { Capped = Capped };
                copy.Rows.AddRange(Rows);
                copy.Errors.AddRange(Errors);
                return copy;
            }
        }
    }

    private static void AddSnapshot(string moduleId, CollectorResult result, string name, Func<SnapshotRead> read)
    {
        SnapshotRead data;
        try { data = read(); }
        catch (Exception error)
        {
            data = new SnapshotRead();
            data.Errors.Add(ToError(error, name));
        }

        int incomplete = data.Records.Count(record => record.TryGetValue("Limitations", out var value) && value is List<string> limits && limits.Count > 0);
        if (incomplete > 0) data.Reasons.Add($"{incomplete} record(s) have missing or unreadable fields; see each record's Limitations and ReadErrors.");
        if (data.Capped) data.Reasons.Add($"The {MaxRecords}-record snapshot limit was reached; additional records were not collected.");
        bool partial = incomplete > 0 || data.Errors.Count > 0 || data.Capped;
        CollectorError? coverageError = null;
        if (data.Errors.Count > 0)
        {
            CollectorError first = data.Errors[0];
            coverageError = new CollectorError
            {
                Code = first.Code,
                Message = first.Message,
                NativeCode = first.NativeCode,
                Detail = string.Join("\n", data.Errors.Select(error => $"{error.NativeCode ?? error.Code}: {error.Detail ?? error.Message}"))
            };
        }
        else if (incomplete > 0)
        {
            coverageError = new CollectorError { Code = "snapshot-incomplete", Message = "Some configuration fields were not supplied or could not be interpreted. Check the per-record limitations." };
        }

        // Empty details on an unavailable source are accompanied by unavailable coverage,
        // rather than being presented as a successful query with no configured networks.
        result.Snapshots.Add(new ConfigurationSnapshot
        {
            ModuleId = moduleId,
            Name = name,
            CollectedAt = DateTime.UtcNow.ToString("O", CultureInfo.InvariantCulture),
            Historical = false,
            Details = data.Records.ToArray()
        });
        result.Coverage.Add(new CoverageEntry
        {
            ModuleId = moduleId,
            Name = name,
            Kind = "snapshot",
            Status = partial ? data.Records.Count > 0 ? "partial" : "unavailable" : "read",
            Count = data.Records.Count,
            Limit = MaxRecords,
            Capped = data.Capped,
            Error = coverageError,
            Reason = data.Reasons.Count > 0 ? string.Join(" ", data.Reasons) : null
        });
    }

    private static SnapshotRead ReadAdapters()
    {
        // Property aliases and the Status derivation match the installed Microsoft
        // NetAdapter.Types.ps1xml. LinkSpeed represents TransmitLinkSpeed, in bits/s.
        string[] properties = ["Name", "InterfaceDescription", "InterfaceGuid", "InterfaceIndex", "InterfaceOperationalStatus", "InterfaceAdminStatus", "OperationalStatusDownDefaultPortNotAuthenticated", "OperationalStatusDownMediaDisconnected", "OperationalStatusDownLowPowerState", "TransmitLinkSpeed", "ReceiveLinkSpeed", "DriverVersionString"];
        WmiRead primary = Query(StandardCim, "SELECT * FROM MSFT_NetAdapter WHERE Hidden = FALSE", properties);
        var output = new SnapshotRead { Capped = primary.Capped };
        output.Errors.AddRange(primary.Errors);
        foreach (RawRow row in primary.Rows)
        {
            var limits = new List<string>();
            uint? operational = Number(row, "InterfaceOperationalStatus", limits);
            uint? administrative = Number(row, "InterfaceAdminStatus", limits);
            ulong? transmit = LongNumber(row, "TransmitLinkSpeed", limits);
            var record = new Dictionary<string, object?>
            {
                ["Name"] = Text(row, "Name", limits),
                ["InterfaceDescription"] = Text(row, "InterfaceDescription", limits),
                ["InterfaceGuid"] = Text(row, "InterfaceGuid", limits),
                ["ifIndex"] = Number(row, "InterfaceIndex", limits),
                ["Status"] = AdapterStatus(operational, administrative, Boolean(row, "OperationalStatusDownDefaultPortNotAuthenticated"), Boolean(row, "OperationalStatusDownMediaDisconnected"), Boolean(row, "OperationalStatusDownLowPowerState")),
                ["LinkSpeed"] = FormatLinkSpeed(transmit),
                ["DriverVersion"] = Text(row, "DriverVersionString", limits),
                ["TransmitLinkSpeed"] = transmit,
                ["ReceiveLinkSpeed"] = LongNumber(row, "ReceiveLinkSpeed", limits),
                ["InterfaceOperationalStatus"] = operational,
                ["InterfaceAdminStatus"] = administrative,
                ["Source"] = @"root\StandardCimv2:MSFT_NetAdapter"
            };
            if (record["Status"] is null) limits.Add("Status could not be interpreted from the reported InterfaceOperationalStatus; the original value is retained.");
            FinishRecord(output, record, limits, row.Errors);
        }

        if (primary.Rows.Count == 0 && primary.Errors.Count > 0)
        {
            output.Reasons.Add("MSFT_NetAdapter was unavailable. Win32_NetworkAdapter is used as a fallback; its connection-state and adapter scope can differ. Network profile identity is never inferred from adapter names.");
            ReadWin32Adapters(output);
        }
        return output;
    }

    private static void ReadWin32Adapters(SnapshotRead output)
    {
        WmiRead adapters = Query(@"root\cimv2", "SELECT * FROM Win32_NetworkAdapter WHERE NetConnectionID IS NOT NULL", ["NetConnectionID", "Name", "GUID", "InterfaceIndex", "NetConnectionStatus", "Speed", "PNPDeviceID"]);
        output.Errors.AddRange(adapters.Errors);
        output.Capped |= adapters.Capped;
        if (adapters.Rows.Count == 0) return;

        WmiRead drivers = Query(@"root\cimv2", "SELECT DeviceID, DriverVersion FROM Win32_PnPSignedDriver WHERE DeviceClass = 'NET'", ["DeviceID", "DriverVersion"]);
        output.Errors.AddRange(drivers.Errors);
        output.Capped |= drivers.Capped;
        var versions = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        foreach (RawRow driver in drivers.Rows)
        {
            output.Errors.AddRange(driver.Errors);
            string? id = RawText(driver, "DeviceID");
            string? version = RawText(driver, "DriverVersion");
            if (id is not null && version is not null) versions.TryAdd(id, version);
        }
        foreach (RawRow row in adapters.Rows)
        {
            var limits = new List<string>();
            string? pnp = RawText(row, "PNPDeviceID");
            string? driverVersion = pnp is not null && versions.TryGetValue(pnp, out string? matched) ? matched : null;
            if (driverVersion is null) limits.Add("DriverVersion was not available from an exact PNPDeviceID match in Win32_PnPSignedDriver.");
            uint? status = Number(row, "NetConnectionStatus", limits);
            var record = new Dictionary<string, object?>
            {
                ["Name"] = Text(row, "NetConnectionID", limits),
                ["InterfaceDescription"] = Text(row, "Name", limits),
                ["InterfaceGuid"] = Text(row, "GUID", limits),
                ["ifIndex"] = Number(row, "InterfaceIndex", limits),
                ["Status"] = Win32AdapterStatus(status),
                ["LinkSpeed"] = FormatLinkSpeed(LongNumber(row, "Speed", limits)),
                ["DriverVersion"] = driverVersion,
                ["NetConnectionStatus"] = status,
                ["Source"] = @"root\cimv2:Win32_NetworkAdapter"
            };
            if (record["Status"] is null) limits.Add("Status could not be interpreted from NetConnectionStatus; the original value is retained.");
            FinishRecord(output, record, limits, row.Errors);
        }
    }

    private static SnapshotRead ReadIpConfiguration()
    {
        var output = new SnapshotRead();
        output.Reasons.Add("Includes non-loopback IP interfaces exposed by Windows, including inactive or virtual interfaces. Addresses and DNS are configuration only; no connection or DNS test was performed.");
        NetworkInterface[] interfaces = NetworkInterface.GetAllNetworkInterfaces();
        foreach (NetworkInterface adapter in interfaces)
        {
            if (adapter.NetworkInterfaceType == NetworkInterfaceType.Loopback) continue;
            if (output.Records.Count == MaxRecords) { output.Capped = true; break; }
            var limits = new List<string>();
            var errors = new List<CollectorError>();
            var record = new Dictionary<string, object?>
            {
                ["InterfaceAlias"] = ReadValue(() => adapter.Name, "InterfaceAlias", limits, errors),
                ["InterfaceGuid"] = ReadValue(() => adapter.Id, "InterfaceGuid", limits, errors),
                ["InterfaceIndex"] = null,
                ["IPv4Addresses"] = null,
                ["IPv4Gateway"] = null,
                ["DnsServers"] = null,
                ["Source"] = "System.Net.NetworkInformation.NetworkInterface"
            };
            IPInterfaceProperties? ip = null;
            try { ip = adapter.GetIPProperties(); }
            catch (Exception error)
            {
                errors.Add(ToError(error, "GetIPProperties"));
                limits.Add("IP properties could not be read; InterfaceIndex, IPv4Addresses, IPv4Gateway, and DnsServers are unavailable.");
            }
            if (ip is not null)
            {
                uint? index = null;
                try
                {
                    if (adapter.Supports(NetworkInterfaceComponent.IPv4)) index = checked((uint)ip.GetIPv4Properties().Index);
                    else if (adapter.Supports(NetworkInterfaceComponent.IPv6)) index = checked((uint)ip.GetIPv6Properties().Index);
                }
                catch (Exception error)
                {
                    errors.Add(ToError(error, "InterfaceIndex"));
                    limits.Add("InterfaceIndex could not be read from the IP interface properties.");
                }
                record["InterfaceIndex"] = index;
                if (index is null && !limits.Any(limit => limit.StartsWith("InterfaceIndex", StringComparison.Ordinal))) limits.Add("InterfaceIndex was not available for either IP protocol.");
                record["IPv4Addresses"] = ReadValue(() => AddressStrings(ip.UnicastAddresses.Select(address => address.Address), AddressFamily.InterNetwork), "IPv4Addresses", limits, errors);
                record["IPv4Gateway"] = ReadValue(() => AddressStrings(ip.GatewayAddresses.Select(address => address.Address), AddressFamily.InterNetwork), "IPv4Gateway", limits, errors);
                record["DnsServers"] = ReadValue(() => AddressStrings(ip.DnsAddresses), "DnsServers", limits, errors);
            }
            FinishRecord(output, record, limits, errors);
        }
        return output;
    }

    private static SnapshotRead ReadProfiles()
    {
        // This is the exact class and enum mapping in Microsoft's installed
        // NetConnection/MSFT_NetConnectionProfile.cdxml, without loading PowerShell.
        WmiRead query = Query(StandardCim, "SELECT * FROM MSFT_NetConnectionProfile", ["Name", "InterfaceAlias", "InterfaceIndex", "NetworkCategory", "IPv4Connectivity", "IPv6Connectivity"]);
        var output = new SnapshotRead { Capped = query.Capped };
        output.Errors.AddRange(query.Errors);
        foreach (RawRow row in query.Rows) MapProfile(output, row);
        return output;
    }

    private static void MapProfile(SnapshotRead output, RawRow row)
    {
        var limits = new List<string>();
        uint? category = Number(row, "NetworkCategory", limits);
        uint? ipv4 = Number(row, "IPv4Connectivity", limits);
        uint? ipv6 = Number(row, "IPv6Connectivity", limits);
        var record = new Dictionary<string, object?>
        {
            ["Name"] = Text(row, "Name", limits),
            ["InterfaceAlias"] = Text(row, "InterfaceAlias", limits),
            ["InterfaceIndex"] = Number(row, "InterfaceIndex", limits),
            ["NetworkCategory"] = ProfileCategory(category),
            ["IPv4Connectivity"] = ProfileConnectivity(ipv4),
            ["IPv6Connectivity"] = ProfileConnectivity(ipv6),
            ["NetworkCategoryValue"] = category,
            ["IPv4ConnectivityValue"] = ipv4,
            ["IPv6ConnectivityValue"] = ipv6,
            ["Source"] = @"root\StandardCimv2:MSFT_NetConnectionProfile"
        };
        foreach (string field in new[] { "NetworkCategory", "IPv4Connectivity", "IPv6Connectivity" })
            if (record[field] is null && !limits.Any(limit => limit.StartsWith(field + " ", StringComparison.Ordinal))) limits.Add($"{field} has an unrecognized value; its original numeric value is retained.");
        FinishRecord(output, record, limits, row.Errors);
    }

    private static WmiRead Query(string scopePath, string query, string[] fields)
    {
        var state = new WmiRead();
        var cancellation = new CancellationTokenSource();
        CancellationToken token = cancellation.Token;
        Task worker = Task.Run(() =>
        {
            try
            {
                var scope = new ManagementScope(@"\\.\" + scopePath, new ConnectionOptions { Timeout = QueryTimeout, EnablePrivileges = false });
                using var searcher = new ManagementObjectSearcher(scope, new ObjectQuery(query), new System.Management.EnumerationOptions { Timeout = QueryTimeout, ReturnImmediately = true, Rewindable = false, BlockSize = 1 });
                using ManagementObjectCollection items = searcher.Get();
                using ManagementObjectCollection.ManagementObjectEnumerator enumerator = items.GetEnumerator();
                while (!token.IsCancellationRequested && enumerator.MoveNext())
                {
                    using ManagementBaseObject item = enumerator.Current;
                    lock (state)
                    {
                        if (state.Rows.Count == MaxRecords) { state.Capped = true; break; }
                    }
                    var row = new RawRow();
                    foreach (string field in fields)
                    {
                        if (token.IsCancellationRequested) return;
                        try { row.Values[field] = item.Properties[field]?.Value; }
                        catch (Exception error)
                        {
                            row.Values[field] = null;
                            row.Errors.Add(ToError(error, $"{scopePath}: {field}"));
                        }
                    }
                    lock (state) state.Rows.Add(row);
                }
            }
            catch (Exception error)
            {
                lock (state) state.Errors.Add(ToError(error, $"{scopePath}: {query}"));
            }
        });
        if (worker.Wait(QueryTimeout))
        {
            cancellation.Dispose();
            return state.Copy();
        }

        // WMI's enumeration timeout is not a guaranteed total query deadline.
        // The background worker cannot mutate the returned copy. If a provider is
        // stuck in a native call, the parent still gets all completed records and
        // the helper process remains able to finish within its module timeout.
        cancellation.Cancel();
        _ = worker.ContinueWith(_ => cancellation.Dispose(), TaskScheduler.Default);
        WmiRead timedOut = state.Copy();
        timedOut.Errors.Add(new CollectorError
        {
            Code = "snapshot-timeout",
            Message = "The local configuration query exceeded its five-second deadline; only completed records are retained.",
            Detail = $"{scopePath}: {query}",
            NativeCode = "collector-query-deadline"
        });
        return timedOut;
    }

    private static void FinishRecord(SnapshotRead output, Dictionary<string, object?> record, List<string> limits, List<CollectorError> errors)
    {
        if (errors.Count > 0)
        {
            limits.Add("One or more source properties raised a native read error; see ReadErrors.");
            record["ReadErrors"] = errors.ToArray();
            output.Errors.AddRange(errors);
        }
        if (limits.Count > 0) record["Limitations"] = limits;
        output.Records.Add(record);
    }

    private static object? ReadValue<T>(Func<T> read, string field, List<string> limits, List<CollectorError> errors)
    {
        try
        {
            T value = read();
            if (value is null || value is string text && string.IsNullOrWhiteSpace(text))
            {
                limits.Add($"{field} was not supplied by Windows.");
                return null;
            }
            return value;
        }
        catch (Exception error)
        {
            limits.Add($"{field} could not be read; its value is unavailable.");
            errors.Add(ToError(error, field));
            return null;
        }
    }

    private static string? RawText(RawRow row, string key) => row.Values.TryGetValue(key, out object? value) && value is not null && !string.IsNullOrWhiteSpace(Convert.ToString(value, CultureInfo.InvariantCulture)) ? Convert.ToString(value, CultureInfo.InvariantCulture) : null;

    private static string? Text(RawRow row, string key, List<string> limits)
    {
        string? value = RawText(row, key);
        if (value is null) limits.Add($"{key} was not supplied by the source.");
        return value;
    }

    private static ulong? LongNumber(RawRow row, string key, List<string> limits)
    {
        if (row.Values.TryGetValue(key, out object? value) && value is not null && ulong.TryParse(Convert.ToString(value, CultureInfo.InvariantCulture), NumberStyles.Integer, CultureInfo.InvariantCulture, out ulong number)) return number;
        limits.Add($"{key} was not supplied as a valid non-negative integer by the source.");
        return null;
    }

    private static uint? Number(RawRow row, string key, List<string> limits)
    {
        ulong? number = LongNumber(row, key, limits);
        if (number <= uint.MaxValue) return (uint)number.Value;
        if (number is not null) limits.Add($"{key} was outside its expected unsigned 32-bit range.");
        return null;
    }

    private static bool? Boolean(RawRow row, string key) => row.Values.TryGetValue(key, out object? value) && value is bool flag ? flag : null;

    private static string? AdapterStatus(uint? operational, uint? administrative, bool? unauthenticated, bool? disconnected, bool? lowPower)
    {
        if (operational != 2) return operational switch { 1 => "Up", 3 => "Testing", 4 => "Unknown", 5 => "Dormant", 6 => "Not Present", 7 => "Lower Layer Down", _ => null };
        if (administrative == 2) return "Disabled";
        var reasons = new List<string>();
        if (unauthenticated == true) reasons.Add("Not Authenticated");
        if (disconnected == true) reasons.Add("Disconnected");
        if (lowPower == true) reasons.Add("Low Power State");
        return reasons.Count > 0 ? string.Join(", ", reasons) : "Down";
    }

    private static string? Win32AdapterStatus(uint? status) => status switch
    {
        0 => "Disconnected", 1 => "Connecting", 2 => "Up", 3 => "Disconnecting", 4 => "Not Present", 5 => "Disabled", 6 => "Hardware Malfunction", 7 => "Media Disconnected", 8 => "Authenticating", 9 => "Authentication Succeeded", 10 => "Authentication Failed", 11 => "Invalid Address", 12 => "Credentials Required", _ => null
    };

    private static string? FormatLinkSpeed(ulong? bits)
    {
        if (bits is null) return null;
        decimal value = bits.Value;
        string[] units = ["bps", "Kbps", "Mbps", "Gbps", "Tbps"];
        int unit = 0;
        while (value >= 1000 && unit < units.Length - 1) { value /= 1000; unit++; }
        return $"{Math.Round(value, 1).ToString("0.#", CultureInfo.InvariantCulture)} {units[unit]}";
    }

    private static string? ProfileCategory(uint? value) => value switch { 0 => "Public", 1 => "Private", 2 => "DomainAuthenticated", _ => null };
    private static string? ProfileConnectivity(uint? value) => value switch { 0 => "Disconnected", 1 => "NoTraffic", 2 => "Subnet", 3 => "LocalNetwork", 4 => "Internet", _ => null };

    private static string[] AddressStrings(IEnumerable<IPAddress> addresses, AddressFamily? family = null) => addresses.Where(address => family is null || address.AddressFamily == family).Select(address => address.ToString()).Distinct(StringComparer.OrdinalIgnoreCase).ToArray();

    private static CollectorError ToError(Exception error, string context)
    {
        bool denied = CollectorError.IsPermissionDenied(error);
        bool timedOut = CollectorError.IsTimeout(error);
        return new CollectorError
        {
            Code = denied ? "permission-denied" : timedOut ? "snapshot-timeout" : "snapshot-unavailable",
            Message = denied ? "Permission denied while reading local network configuration."
                : timedOut ? "Reading local network configuration timed out."
                : "The local configuration source or property could not be read.",
            Detail = $"{context}: {error.GetType().Name}: {error.Message}",
            NativeCode = CollectorError.NativeCodeFor(error)
        };
    }

    // Exercises interpretation boundaries, rather than invoking live Windows APIs.
    public static void RunSelfTests()
    {
        var output = new SnapshotRead();
        var row = new RawRow();
        foreach (var pair in new Dictionary<string, object?> { ["Name"] = null, ["InterfaceAlias"] = "Ethernet", ["InterfaceIndex"] = 7U, ["NetworkCategory"] = 77U, ["IPv4Connectivity"] = 0U, ["IPv6Connectivity"] = 4U }) row.Values[pair.Key] = pair.Value;
        MapProfile(output, row);
        Dictionary<string, object?> mapped = output.Records[0];
        if (mapped["Name"] is not null || mapped["NetworkCategory"] is not null || !Equals(mapped["NetworkCategoryValue"], 77U) || !Equals(mapped["IPv4Connectivity"], "Disconnected") || !Equals(mapped["IPv6Connectivity"], "Internet") || mapped["Limitations"] is not List<string> { Count: > 0 }) throw new InvalidOperationException("Profile mapping must retain unknown values and never invent network identity or connectivity.");
        var result = new CollectorResult();
        AddSnapshot("networking", result, "Denied", () => throw new Win32Exception(5));
        AddSnapshot("networking", result, "Timed out", () => throw new TimeoutException());
        output.Errors.Add(ToError(new IOException("WMI denied", unchecked((int)0x80041003)), "profile"));
        AddSnapshot("networking", result, "Partial", () => output);
        if (result.Coverage[0] is not { Status: "unavailable", Count: 0, Error.Code: "permission-denied", Error.NativeCode: "5" }
            || result.Coverage[1] is not { Status: "unavailable", Count: 0, Error.Code: "snapshot-timeout" }
            || result.Coverage[2] is not { Status: "partial", Count: 1, Error.Code: "permission-denied" }
            || result.Snapshots.Count != 3)
            throw new InvalidOperationException("Network coverage must distinguish missing and partial reads and preserve native failures.");
        string[] ipv4 = AddressStrings([IPAddress.Parse("192.0.2.1"), IPAddress.Parse("fe80::1%7"), IPAddress.Parse("192.0.2.1")], AddressFamily.InterNetwork);
        if (ipv4.Length != 1 || ipv4[0] != "192.0.2.1" || FormatLinkSpeed(null) is not null || FormatLinkSpeed(1_500_000_000) != "1.5 Gbps") throw new InvalidOperationException("Configuration address and link-speed formatting failed.");
    }
}
