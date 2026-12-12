<<<<<<< HEAD
using System;
using System.Collections.Generic;
using System.IO;
using System.Text;
using System.Threading;
using System.Web.Script.Serialization;

namespace EventTrail.Native {
    internal static class Program {
        internal static readonly JavaScriptSerializer Json = new JavaScriptSerializer { MaxJsonLength = 8 * 1024 * 1024, RecursionLimit = 32 };
        internal static Dictionary<string, object> Obj(params object[] fields) {
            var result = new Dictionary<string, object>();
            for (int i = 0; i < fields.Length; i += 2) result.Add((string)fields[i], fields[i + 1]);
            return result;
        }
        internal static string Now() { return DateTime.UtcNow.ToString("o"); }
        internal static void Emit(object value) { Console.WriteLine(Json.Serialize(value)); Console.Out.Flush(); }
        internal static void Progress(string stage) { Emit(Obj("type", "progress", "stage", stage)); }
        internal static string Error(Exception error) { return error is UnauthorizedAccessException ? "Permission required; no elevation was requested." : error.Message.Substring(0, Math.Min(300, error.Message.Length)); }
        private static string RequestLine() {
            var text=new StringBuilder();int value;
            while((value=Console.Read())>=0 && value!='\n') {if(text.Length>=1024*1024)throw new ArgumentException("Invalid request size.");text.Append((char)value);}
            return value<0 && text.Length==0 ? null : text.ToString();
        }
        private static int Main(string[] args) {
            Console.OutputEncoding = new UTF8Encoding(false);
            try {
                if (args.Length != 0) throw new ArgumentException("This collector accepts a fixed JSON operation on standard input only.");
                var line = RequestLine();
                if (line == null || line.Length > 1024 * 1024) throw new ArgumentException("Invalid request size.");
                var request = Json.Deserialize<Dictionary<string, object>>(line);
                if (request == null || !request.ContainsKey("operation") || !(request["operation"] is string)) throw new ArgumentException("Choose a supported operation.");
                string operation = (string)request["operation"];
                foreach (string key in request.Keys) if (key != "operation" && !(operation == "temp.clean" && key == "candidates")) throw new ArgumentException("Unexpected operation argument.");
                if (operation != "performance.collect" && operation != "temp.preview" && operation != "temp.clean") throw new ArgumentException("Unsupported operation.");
                var cancel = new CancellationTokenSource();
                ThreadPool.QueueUserWorkItem(delegate {
                    try { while (true) { string next = Console.ReadLine(); if (next == null || next == "cancel") { cancel.Cancel(); break; } } } catch { cancel.Cancel(); }
                });
                object data;
                if (operation == "performance.collect") data = PerformanceCollector.Collect(cancel.Token);
                else if (operation == "temp.preview") data = SafeTemp.Preview(cancel.Token);
                else {
                    if (!request.ContainsKey("candidates")) throw new ArgumentException("A reviewed candidate manifest is required.");
                    var rows=Json.ConvertToType<List<Dictionary<string,object>>>(request["candidates"]);
                    if(rows==null || rows.Count>SafeTemp.MaximumCandidates) throw new ArgumentException("Invalid candidate manifest.");
                    foreach(var row in rows) foreach(string key in row.Keys) if(key!="path" && key!="identity" && key!="size" && key!="modifiedTicks" && key!="createdTicks") throw new ArgumentException("Unexpected candidate argument.");
                    var candidates = Json.ConvertToType<List<Candidate>>(request["candidates"]);
                    data = SafeTemp.Clean(candidates, cancel.Token);
                }
                Emit(Obj("type", "result", "data", data));
                return 0;
            } catch (Exception error) {
                Emit(Obj("type", "error", "message", Error(error)));
                return 1;
            }
        }
    }
=======
using System.Globalization;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.Json;
using System.Text.Json.Serialization;
using System.Text.RegularExpressions;
using System.Xml;

namespace EventTrail.Collector;

internal sealed record CollectorArguments(string ModuleId, DateTimeOffset StartUtc, DateTimeOffset EndUtc);

internal static class Program
{
    internal static readonly JsonSerializerOptions JsonOptions = new()
    {
        PropertyNamingPolicy = JsonNamingPolicy.CamelCase,
        DefaultIgnoreCondition = JsonIgnoreCondition.WhenWritingNull,
        WriteIndented = false
    };

    private static int Main(string[] args)
    {
        try
        {
            Console.OutputEncoding = new UTF8Encoding(false);
            if (args.Length == 1 && args[0] == "--self-test")
            {
                var checks = SelfTest();
                Console.WriteLine(JsonSerializer.Serialize(new { success = true, tests = checks.Count, checks }, JsonOptions));
                return 0;
            }
            if (args.Length == 1 && args[0] == "--version")
            {
                Console.WriteLine(Assembly.GetExecutingAssembly().GetName().Version?.ToString(3) ?? "unknown");
                return 0;
            }
            var input = ParseArguments(args, DateTimeOffset.UtcNow);
            if (!OperatingSystem.IsWindows()) throw new PlatformNotSupportedException("Live collection requires Windows.");
            var result = new CollectorResult
            {
                ModuleId = input.ModuleId,
                Device = new() { Name = Environment.MachineName, Os = RuntimeInformation.OSDescription }
            };
            EventCollector.Collect(input.ModuleId, input.StartUtc, input.EndUtc, result);
            if (input.ModuleId == "networking") NetworkCollector.Collect(input.ModuleId, result);
            Console.WriteLine(JsonSerializer.Serialize(result, JsonOptions));
            return 0;
        }
        catch (Exception error)
        {
            var failure = new CollectorError
            {
                Code = error is ArgumentException ? "invalid-arguments" : error is PlatformNotSupportedException ? "windows-required" : "collector-failed",
                Message = error is ArgumentException ? error.Message : error is PlatformNotSupportedException ? "Live collection requires Windows." : "The Windows collector could not complete.",
                Detail = EventCollector.Limit(error.Message, 3000)
            };
            Console.Error.WriteLine(JsonSerializer.Serialize(failure, JsonOptions));
            return error is ArgumentException ? 2 : 1;
        }
    }

    internal static CollectorArguments ParseArguments(string[] args, DateTimeOffset now)
    {
        if (args.Length != 6) throw new ArgumentException("Supply --module, --start-utc and --end-utc exactly once.");
        var values = new Dictionary<string, string>(StringComparer.Ordinal);
        for (var index = 0; index < args.Length; index += 2)
        {
            var key = args[index];
            if (key is not ("--module" or "--start-utc" or "--end-utc") || !values.TryAdd(key, args[index + 1]))
                throw new ArgumentException("Only --module, --start-utc and --end-utc are supported, without duplicate options.");
        }
        if (!values.TryGetValue("--module", out var module) || module is not ("applications" or "windows-update" or "networking" or "system"))
            throw new ArgumentException("Choose applications, windows-update, networking or system.");
        if (!values.TryGetValue("--start-utc", out var startText) || !values.TryGetValue("--end-utc", out var endText))
            throw new ArgumentException("Supply both absolute UTC collection bounds.");
        var start = ParseUtc(startText);
        var end = ParseUtc(endText);
        if (start >= end) throw new ArgumentException("The collection start must be earlier than its end.");
        if (end > now) throw new ArgumentException("The collection window cannot end in the future.");
        return new(module, start, end);
    }

    private static DateTimeOffset ParseUtc(string value)
    {
        if (value.Length > 40 || !Regex.IsMatch(value, @"\A\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,7})?Z\z", RegexOptions.CultureInvariant, TimeSpan.FromMilliseconds(100))
            || !DateTimeOffset.TryParseExact(value, ["yyyy-MM-dd'T'HH:mm:ss'Z'", "yyyy-MM-dd'T'HH:mm:ss.FFFFFFF'Z'"], CultureInfo.InvariantCulture,
                DateTimeStyles.AssumeUniversal | DateTimeStyles.AdjustToUniversal, out var result))
            throw new ArgumentException("Collection bounds must be valid ISO UTC timestamps ending in Z.");
        return result;
    }

    // These deterministic checks construct fixtures only; they never query Windows logs,
    // adapters, WMI, PowerShell, or the filesystem.
    private static List<string> SelfTest()
    {
        var checks = new List<string>();
        void Check(string name, Action action) { action(); checks.Add(name); }
        static void Require(bool condition, string message) { if (!condition) throw new InvalidOperationException(message); }
        static void Reject(Action action)
        {
            try { action(); }
            catch (ArgumentException) { return; }
            throw new InvalidOperationException("Invalid collector arguments were accepted.");
        }
        var now = DateTimeOffset.Parse("2026-10-25T12:00:00Z", CultureInfo.InvariantCulture);
        string[] Arguments(string module = "applications", string start = "2026-10-24T12:00:00.000Z", string end = "2026-10-25T12:00:00Z")
            => ["--module", module, "--start-utc", start, "--end-utc", end];
        Check("known modules and UTC precision", () =>
        {
            foreach (var module in new[] { "applications", "windows-update", "networking", "system" })
            {
                var parsed = ParseArguments(Arguments(module), now);
                Require(parsed.ModuleId == module && parsed.EndUtc == now && parsed.StartUtc.Offset == TimeSpan.Zero, "The validated collection window changed.");
            }
            Require(ParseArguments(Arguments(start: "2000-01-01T00:00:00.1234567Z"), now).StartUtc.Year == 2000, "Historical UTC bounds were rejected.");
        });
        Check("argument injection and duplicates rejected", () =>
        {
            Reject(() => ParseArguments(Arguments("applications; Get-Process"), now));
            Reject(() => ParseArguments(["--module", "system", "--module", "networking", "--end-utc", "2026-10-25T12:00:00Z"], now));
            Reject(() => ParseArguments(["--module", "system", "--script", "anything.ps1", "--end-utc", "2026-10-25T12:00:00Z"], now));
            Reject(() => ParseArguments(["--self-test", "--module", "applications"], now));
            Reject(() => ParseArguments([], now));
        });
        Check("invalid timestamps and future windows rejected", () =>
        {
            foreach (var value in new[] { "2026-02-30T12:00:00Z", "2026-10-25T12:00:00", "2026-10-25T12:00:00+00:00", "2026-10-25T24:00:00Z", "2026-10-25T12:00:00.Z" })
                Reject(() => ParseArguments(Arguments(start: value), now));
            Reject(() => ParseArguments(Arguments(end: "2026-10-25T12:00:00.001Z"), now));
            Reject(() => ParseArguments(Arguments(start: "2026-10-25T12:00:00Z"), now));
        });
        Check("queries retain exact UTC, provider, event ID and level selectors", () =>
        {
            var parsed = ParseArguments(Arguments(), now);
            var application = EventCollector.BuildQuery(EventCollector.SourcesFor("applications")[0], parsed.StartUtc, parsed.EndUtc);
            Require(application.Contains("@SystemTime >= '2026-10-24T12:00:00.0000000Z'") && application.Contains("@SystemTime <= '2026-10-25T12:00:00.0000000Z'") && application.Contains("Level=3"), "Absolute UTC or severity filtering was lost.");
            var update = EventCollector.BuildQuery(EventCollector.SourcesFor("windows-update")[0], parsed.StartUtc, parsed.EndUtc);
            Require(update.Contains("Microsoft-Windows-WindowsUpdateClient") && update.Contains("EventID=19") && update.Contains("EventID=20"), "Update outcomes must include successes and failures.");
            Require(EventCollector.SourcesFor("applications")[2].Ids.SequenceEqual(new[] { 1033, 11707, 11708 }), "Installer outcome coverage changed.");
            Require(EventCollector.SourcesFor("networking")[0].Ids.SequenceEqual(new[] { 8001, 8002, 8003, 11001, 11002 }), "Wireless outcomes changed.");
        });
        Check("provider wildcards filter matching events without a broad-query cap", () =>
        {
            var source = EventCollector.SourcesFor("networking")[2];
            Require(EventCollector.NeedsManagedProviderFilter(source), "Wildcard sources require managed matching.");
            Require(EventCollector.ProviderMatches("Netwtw14", source.Providers) && EventCollector.ProviderMatches("netwtw99", source.Providers), "Historical wireless providers were lost.");
            Require(EventCollector.ProviderMatches("Microsoft-Windows-NDIS", source.Providers) && !EventCollector.ProviderMatches("Microsoft-Windows-Kernel-General", source.Providers), "Driver provider scope changed.");
            var parsed = ParseArguments(Arguments(), now);
            Require(!EventCollector.BuildQuery(source, parsed.StartUtc, parsed.EndUtc).Contains("Provider["), "Windows XPath must not receive a fake wildcard predicate.");
            var unrelated = Enumerable.Repeat("Unrelated.Provider", 500).Concat(new[] { "Netwtw14" }).Count(provider => EventCollector.ProviderMatches(provider, source.Providers));
            Require(unrelated == 1, "Unrelated records consumed the matching-event limit.");
        });
        Check("XML named, unnamed and UserData fields preserve source values", () =>
        {
            var fixture = "<Event xmlns='http://schemas.microsoft.com/win/2004/08/events/event'><System><Correlation ActivityID='{12345678-1234-1234-1234-123456789abc}'/></System><EventData><Data Name='AppName'>Outlook.exe</Data><Data>second</Data><Data Name='ExceptionCode'>c0000005</Data></EventData><UserData><Details xmlns='urn:test'><ServiceName>Example Service</ServiceName><Message>A &amp; B</Message></Details></UserData></Event>";
            var parsed = EventCollector.ParseXml(fixture, []);
            Require(parsed.Data["AppName"] == "Outlook.exe" && parsed.Data["param2"] == "second" && parsed.Data["ServiceName"] == "Example Service" && parsed.Data["Message"] == "A & B", "Original XML fields were not retained.");
            Require(parsed.ActivityId == "{12345678-1234-1234-1234-123456789abc}", "The original activity identifier changed.");
        });
        Check("field truncation is bounded and explicitly identified", () =>
        {
            var truncated = new List<string>();
            var parsed = EventCollector.ParseXml("<Event><EventData><Data Name='Large'>" + new string('x', EventCollector.FieldLimit + 1) + "</Data></EventData></Event>", truncated);
            Require(parsed.Data["Large"].Length == EventCollector.FieldLimit && truncated.Contains("data.Large"), "Truncated XML fields were not labeled.");
            Require(EventCollector.Limit(new string('m', EventCollector.MessageLimit + 1), EventCollector.MessageLimit, "message", truncated).Length == EventCollector.MessageLimit, "Message limit changed.");
            Require(EventCollector.Limit(new string('x', EventCollector.XmlLimit + 1), EventCollector.XmlLimit, "xml", truncated).Length == EventCollector.XmlLimit && truncated.Contains("xml"), "Original XML limit changed.");
        });
        Check("DTD entities and oversized XML are rejected without external access", () =>
        {
            foreach (var fixture in new[] { "<!DOCTYPE Event [<!ENTITY external SYSTEM 'file:///never-read'>]><Event>&external;</Event>", "<Event>" + new string('x', 2 * 1024 * 1024) + "</Event>" })
            {
                try { EventCollector.ParseXml(fixture, []); }
                catch (XmlException) { continue; }
                throw new InvalidOperationException("An unsafe XML document was accepted.");
            }
        });
        Check("source failure classifications retain partial evidence semantics", () =>
        {
            Require(EventCollector.SourceError(new UnauthorizedAccessException("denied"), 0).Code == "permission-denied", "Permission errors were hidden.");
            Require(EventCollector.SourceError(new IOException("query stopped"), 7).Code == "source-partial", "Partial evidence was discarded.");
            foreach (Exception timeout in new Exception[] { new TimeoutException("source budget"), new System.ComponentModel.Win32Exception(258), new IOException("Native read timeout", unchecked((int)0x80070102)) })
                Require(EventCollector.IsSourceTimeout(timeout) && EventCollector.SourceError(timeout, 0).Code == "source-timeout" && EventCollector.SourceError(timeout, 7).Code == "source-timeout", "Managed and native timeouts must retain partial coverage, including when no events were returned.");
            Require(!EventCollector.IsSourceTimeout(new IOException("query failed")) && EventCollector.SourceBudget < TimeSpan.FromSeconds(75), "Source time budgets must precede the module guard without reclassifying unrelated errors.");
        });
        Check("JSON output preserves the collector protocol with real empty lists", () =>
        {
            var result = new CollectorResult { ModuleId = "applications", Device = new() { Name = "FIXTURE", Os = "Windows fixture" } };
            using var json = JsonDocument.Parse(JsonSerializer.Serialize(result, JsonOptions));
            var root = json.RootElement;
            Require(root.GetProperty("moduleId").GetString() == "applications" && root.GetProperty("events").GetArrayLength() == 0 && root.GetProperty("coverage").GetArrayLength() == 0 && root.GetProperty("snapshots").GetArrayLength() == 0, "Empty collection arrays changed shape.");
            Require(root.GetProperty("device").GetProperty("os").GetString() == "Windows fixture" && !root.TryGetProperty("ModuleId", out _), "The collector JSON is not camel case.");
        });
        Check("network snapshot parsing and limitations", NetworkCollector.RunSelfTests);
        return checks;
    }
>>>>>>> daa68f8c5c39f94a6385a364cd8b40dc24841fee
}
