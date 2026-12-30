using System.ComponentModel;
using System.Diagnostics;
using System.Diagnostics.Eventing.Reader;
using System.Globalization;
using System.Xml;
using System.Xml.Linq;

namespace EventTrail.Collector;

internal sealed record EventSource(string ModuleId, string Name, string Log, string[] Providers, int[] Ids, int[] Levels);

internal static class EventCollector
{
    internal const int EventLimit = 200;
    internal const int MessageLimit = 32768;
    internal const int XmlLimit = 65536;
    internal const int FieldLimit = 16384;
    internal static readonly TimeSpan SourceBudget = TimeSpan.FromSeconds(15);

    internal static IReadOnlyList<EventSource> SourcesFor(string moduleId) => moduleId switch
    {
        "applications" => [
            new(moduleId, "Application warnings and failures", "Application", [], [], [1, 2, 3]),
            new(moduleId, "Application crash reporting", "Application", ["Windows Error Reporting"], [1001], []),
            new(moduleId, "Installer outcomes", "Application", ["MsiInstaller"], [1033, 11707, 11708], [])
        ],
        "windows-update" => [
            new(moduleId, "Windows Update system outcomes", "System", ["Microsoft-Windows-WindowsUpdateClient"], [19, 20, 21, 25, 31], []),
            new(moduleId, "Windows Update operational failures", "Microsoft-Windows-WindowsUpdateClient/Operational", [], [], [1, 2, 3]),
            new(moduleId, "Windows Update operational outcomes", "Microsoft-Windows-WindowsUpdateClient/Operational", ["Microsoft-Windows-WindowsUpdateClient"], [19, 20], [])
        ],
        "networking" => [
            new(moduleId, "Wireless connection outcomes", "Microsoft-Windows-WLAN-AutoConfig/Operational", [], [8001, 8002, 8003, 11001, 11002], []),
            new(moduleId, "DNS lookup timeouts", "System", ["Microsoft-Windows-DNS-Client"], [1014], []),
            new(moduleId, "Network driver warnings", "System", ["Microsoft-Windows-TCPIP", "Microsoft-Windows-NDIS", "Netwtw*"], [], [1, 2, 3])
        ],
        "system" => [
            new(moduleId, "System warnings and failures", "System", [], [], [1, 2, 3]),
            new(moduleId, "Setup warnings and failures", "Setup", [], [], [1, 2, 3]),
            new(moduleId, "Service history", "System", ["Service Control Manager"], [7000, 7001, 7009, 7011, 7022, 7023, 7024, 7031, 7032, 7034, 7036, 7040, 7045], []),
            new(moduleId, "Restart history", "System", ["User32", "EventLog", "Microsoft-Windows-Kernel-General", "Microsoft-Windows-Kernel-Power"], [12, 13, 41, 1074, 6005, 6006, 6008], []),
            new(moduleId, "Servicing outcomes", "Setup", ["Microsoft-Windows-Servicing"], [1, 2, 3, 4], []),
            new(moduleId, "Device installation", "Microsoft-Windows-Kernel-PnP/Configuration", ["Microsoft-Windows-Kernel-PnP"], [400, 403, 410, 411, 412, 420, 430, 442], [])
        ],
        _ => throw new ArgumentException("Choose a supported collector module.")
    };

    internal static void Collect(string moduleId, DateTimeOffset start, DateTimeOffset end, CollectorResult result)
    {
        var sources = SourcesFor(moduleId);
        // Cap each source at its original budget and reserve at least 15 s for
        // startup and serialization before the 75 s process guard.
        var budget = TimeSpan.FromSeconds(Math.Min(SourceBudget.TotalSeconds, 60 / sources.Count));
        foreach (var source in sources) CollectSource(source, start, end, result, budget);
    }

    internal static bool NeedsManagedProviderFilter(EventSource source) => source.Providers.Any(provider => provider.EndsWith('*'));

    internal static bool ProviderMatches(string provider, IReadOnlyList<string> patterns) => patterns.Count == 0 || patterns.Any(pattern =>
        pattern.EndsWith('*')
            ? provider.StartsWith(pattern[..^1], StringComparison.OrdinalIgnoreCase)
            : string.Equals(provider, pattern, StringComparison.OrdinalIgnoreCase));

    internal static string Utc(DateTimeOffset value) => value.UtcDateTime.ToString("yyyy-MM-dd'T'HH:mm:ss.fffffff'Z'", CultureInfo.InvariantCulture);

    internal static string BuildQuery(EventSource source, DateTimeOffset start, DateTimeOffset end)
    {
        var conditions = new List<string> { $"TimeCreated[@SystemTime >= '{Utc(start)}' and @SystemTime <= '{Utc(end)}']" };
        if (source.Levels.Length > 0) conditions.Add("(" + string.Join(" or ", source.Levels.Select(level => $"Level={level}")) + ")");
        if (source.Ids.Length > 0) conditions.Add("(" + string.Join(" or ", source.Ids.Select(id => $"EventID={id}")) + ")");
        // Windows event XPath has no starts-with(). For wildcard sources, filter providers
        // after reading the UTC/level query, and apply the 200-event cap only to matches.
        if (source.Providers.Length > 0 && !NeedsManagedProviderFilter(source))
            conditions.Add("(" + string.Join(" or ", source.Providers.Select(provider => $"Provider[@Name={XPathLiteral(provider)}]")) + ")");
        return "*[System[" + string.Join(" and ", conditions) + "]]";
    }

    private static string XPathLiteral(string value)
    {
        if (!value.Contains('\'')) return "'" + value + "'";
        if (!value.Contains('"')) return "\"" + value + "\"";
        throw new ArgumentException("The configured provider cannot be represented safely in an event query.");
    }

    private static void CollectSource(EventSource source, DateTimeOffset start, DateTimeOffset end, CollectorResult result, TimeSpan budget)
    {
        var coverage = new CoverageEntry
        {
            ModuleId = source.ModuleId, Name = source.Name, Log = source.Log, Limit = EventLimit,
            Filter = new { providers = source.Providers, ids = source.Ids, levels = source.Levels }
        };
        result.Coverage.Add(coverage);
        var elapsed = Stopwatch.StartNew();
        var matchingRecords = 0;
        var recordFailures = 0;
        Exception? firstRecordFailure = null;
        try
        {
            var query = new EventLogQuery(source.Log, PathType.LogName, BuildQuery(source, start, end)) { ReverseDirection = true };
            using var reader = new EventLogReader(query);
            while (matchingRecords < EventLimit)
            {
                var remaining = budget - elapsed.Elapsed;
                if (remaining <= TimeSpan.Zero) throw new TimeoutException($"The event source exceeded its {budget.TotalSeconds}-second collection budget. Matching events may be missing.");
                // EvtNext must not outlive the source budget or receive a truncated
                // zero-millisecond timeout when less than a millisecond remains.
                using var record = reader.ReadEvent(remaining < TimeSpan.FromMilliseconds(1) ? TimeSpan.FromMilliseconds(1) : remaining);
                if (record is null)
                {
                    if (elapsed.Elapsed >= budget) throw new TimeoutException($"The event source reached its {budget.TotalSeconds}-second collection budget before completing. Matching events may be missing.");
                    break;
                }
                // A broad wildcard query can contain any number of unrelated events.
                // Those records never consume the matching-event limit.
                bool counted = false;
                try
                {
                    if (NeedsManagedProviderFilter(source) && !ProviderMatches(record.ProviderName ?? "", source.Providers)) continue;
                    matchingRecords++;
                    counted = true;
                    var (item, failure) = Capture(record, source);
                    result.Events.Add(item);
                    coverage.Count++;
                    if (failure is not null)
                    {
                        recordFailures++;
                        firstRecordFailure ??= failure;
                    }
                }
                catch (Exception error)
                {
                    // For exact native queries, an unreadable record is still a returned
                    // match. Retain prior records, label the missing record, and continue.
                    if (!counted && !NeedsManagedProviderFilter(source)) matchingRecords++;
                    recordFailures++;
                    firstRecordFailure ??= error;
                }
            }
            coverage.Capped = matchingRecords >= EventLimit;
            if (recordFailures > 0)
            {
                coverage.Status = "partial";
                coverage.Error = SourceError(firstRecordFailure!, coverage.Count, recordFailures);
                coverage.Reason = $"{recordFailures} event record(s) had unreadable or incomplete fields. All {coverage.Count} retained events remain available.";
            }
        }
        catch (Exception error)
        {
            var timedOut = IsSourceTimeout(error);
            coverage.Capped = matchingRecords >= EventLimit;
            coverage.Status = coverage.Count > 0 || timedOut ? "partial" : "unavailable";
            coverage.Error = SourceError(error, coverage.Count, recordFailures);
            coverage.Reason = timedOut
                ? "Collection stopped at the source time budget. This is incomplete event coverage, regardless of how many matching events were retained."
                : $"The event query did not complete. {coverage.Count} event(s) collected before the error remain available.";
        }
    }

    private static (CollectedEvent Item, Exception? Failure) Capture(EventRecord record, EventSource source)
    {
        var created = record.TimeCreated ?? throw new InvalidDataException("An event record did not supply a timestamp.");
        var item = new CollectedEvent
        {
            Id = record.Id, Provider = record.ProviderName ?? "", Log = record.LogName ?? source.Log,
            Level = record.Level ?? 0, RecordId = record.RecordId ?? 0,
            Time = Utc(new DateTimeOffset(created.ToUniversalTime())), ModuleId = source.ModuleId, SourceName = source.Name
        };
        Exception? failure = null;
        void ReadFailed(string field, Exception error)
        {
            // Keep the original exception for classification alongside the readable field note.
            failure ??= error;
            item.ReadErrors.Add(field + ": " + Limit(error.Message, FieldLimit));
        }
        try { item.ActivityId = record.ActivityId?.ToString("B") ?? ""; }
        catch (Exception error) { ReadFailed("Activity ID", error); }
        try { item.Message = Limit(record.FormatDescription() ?? "", MessageLimit, "message", item.TruncatedFields); }
        catch (Exception error)
        {
            item.RenderError = Limit(error.Message, FieldLimit);
            if (CollectorError.IsPermissionDenied(error) || IsSourceTimeout(error)) ReadFailed("Rendered message", error);
        }
        try
        {
            var xml = record.ToXml();
            item.Xml = Limit(xml, XmlLimit, "xml", item.TruncatedFields);
            try
            {
                var parsed = ParseXml(xml, item.TruncatedFields);
                item.Data = parsed.Data;
                if (!string.IsNullOrEmpty(parsed.ActivityId)) item.ActivityId = parsed.ActivityId;
            }
            catch (Exception error) { ReadFailed("Named XML fields", error); }
        }
        catch (Exception error) { ReadFailed("Original XML", error); }
        try
        {
            foreach (var property in record.Properties)
                item.Properties.Add(Limit(PropertyText(property.Value), FieldLimit, "properties", item.TruncatedFields));
        }
        catch (Exception error) { ReadFailed("Ordered properties", error); }
        return (item, failure);
    }

    private static string PropertyText(object? value) => value switch
    {
        null => "",
        Array array => string.Join(" ", array.Cast<object?>().Select(element => Convert.ToString(element, CultureInfo.InvariantCulture) ?? "")),
        _ => Convert.ToString(value, CultureInfo.InvariantCulture) ?? ""
    };

    internal sealed record XmlEvidence(Dictionary<string, string> Data, string ActivityId);

    internal static XmlEvidence ParseXml(string xml, List<string> truncatedFields)
    {
        using var text = new StringReader(xml);
        using var reader = XmlReader.Create(text, new XmlReaderSettings
        {
            DtdProcessing = DtdProcessing.Prohibit, XmlResolver = null, MaxCharactersInDocument = 2 * 1024 * 1024,
            MaxCharactersFromEntities = 1024
        });
        var document = XDocument.Load(reader, LoadOptions.None);
        var root = document.Root;
        if (root?.Name.LocalName != "Event") throw new InvalidDataException("The original XML is not a Windows event.");
        var data = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        var index = 0;
        foreach (var element in root.Elements().Where(element => element.Name.LocalName == "EventData")
                     .SelectMany(element => element.Elements().Where(child => child.Name.LocalName == "Data")))
        {
            var name = element.Attribute("Name")?.Value ?? $"param{index + 1}";
            data[name] = Limit(element.Value, FieldLimit, "data." + name, truncatedFields);
            index++;
        }
        foreach (var element in root.Elements().Where(element => element.Name.LocalName == "UserData")
                     .SelectMany(element => element.Descendants().Where(child => !child.HasElements)))
            data[element.Name.LocalName] = Limit(element.Value, FieldLimit, "data." + element.Name.LocalName, truncatedFields);
        var activity = root.Elements().FirstOrDefault(element => element.Name.LocalName == "System")?.Elements()
            .FirstOrDefault(element => element.Name.LocalName == "Correlation")?.Attribute("ActivityID")?.Value ?? "";
        return new(data, activity);
    }

    internal static string Limit(string value, int limit, string? field = null, List<string>? truncatedFields = null)
    {
        if (value.Length <= limit) return value;
        if (field is not null && truncatedFields is not null && !truncatedFields.Contains(field)) truncatedFields.Add(field);
        return value[..limit];
    }

    internal static bool IsSourceTimeout(Exception error) => CollectorError.IsTimeout(error);

    internal static CollectorError SourceError(Exception error, int retained, int failedRecords = 0)
    {
        var permission = CollectorError.IsPermissionDenied(error);
        var timedOut = IsSourceTimeout(error);
        return new()
        {
            Code = permission ? "permission-denied" : timedOut ? "source-timeout" : retained > 0 || failedRecords > 0 ? "source-partial" : "source-unavailable",
            Message = permission ? "Windows denied access to some or all of the requested event data."
                : timedOut ? "Reading this event source timed out. Event coverage is incomplete."
                : retained > 0 || failedRecords > 0 ? "Some event evidence could not be read. Retained events remain available."
                : "The log or provider was unavailable or could not be read.",
            Detail = Limit(error.Message, 4000), NativeCode = $"{error.GetType().Name}:{CollectorError.NativeCodeFor(error)}"
        };
    }

    internal static void RunSelfTests()
    {
        foreach (var denied in new Exception[] { new Win32Exception(5), new Win32Exception(1314), new IOException("denied", unchecked((int)0x80070005)) })
            if (SourceError(denied, 3, 1).Code != "permission-denied")
                throw new InvalidOperationException("Permission failures must remain identifiable even with retained events.");
        if (SourceError(new Win32Exception(5), 0).NativeCode != "Win32Exception:5")
            throw new InvalidOperationException("The native Win32 error code was lost.");
        foreach (var code in new uint[] { 0x80040005, 0x80040102, 0x800405B4 })
            if (SourceError(new IOException("unrelated failure", unchecked((int)code)), 0).Code != "source-unavailable")
                throw new InvalidOperationException("An unrelated HRESULT was reported as a permission failure or timeout.");
        if (SourceError(new Win32Exception(1460), 0).Code != "source-timeout")
            throw new InvalidOperationException("The native read timeout was lost.");
    }
}
