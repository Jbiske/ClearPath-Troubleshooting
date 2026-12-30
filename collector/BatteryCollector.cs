using System.Diagnostics;
using System.Globalization;
using System.Security.Cryptography;
using System.Text;
using System.Xml;
using System.Xml.Linq;
using Row = System.Collections.Generic.Dictionary<string, object?>;

namespace EventTrail.Collector;

internal sealed partial class HealthCollector
{
    private static uint? Capacity(object? reading) =>
        uint.TryParse(Convert.ToString(reading, CultureInfo.InvariantCulture), NumberStyles.None, CultureInfo.InvariantCulture, out uint value)
            && value is > 0 and < uint.MaxValue ? value : null;

    private void Batteries(Snapshot data)
    {
        var present = Read(data, "Win32_Battery", ["DeviceID"]);
        if (present.Count == 0)
        {
            // An access failure or timeout is not evidence of absent hardware.
            if (data.Issues.Count > 0) return;
            data.NotApplicable = true;
            data.Records.Add(new Row { ["Id"] = "no-battery", ["State"] = "not-present", ["Name"] = "Battery", ["Note"] = "Windows did not report a battery." });
            return;
        }

        const string wmi = @"root\wmi";
        var designs = Read(data, "BatteryStaticData", ["InstanceName", "DesignedCapacity", "Capabilities"], wmi);
        var charges = Read(data, "BatteryFullChargedCapacity", ["InstanceName", "FullChargedCapacity"], wmi);
        var cycles = Read(data, "BatteryCycleCount", ["InstanceName", "CycleCount"], wmi);

        var rows = new List<Row>();
        // Firmware tables may have different ordering and missing or duplicate
        // identities. Never pair records by position or by a missing identifier.
        var primary = designs.Count != 0 ? designs : charges;
        foreach (var item in primary)
        {
            var id = Text(item, "InstanceName");
            var design = Unique(designs, "InstanceName", id);
            var full = Unique(charges, "InstanceName", id);
            var cycle = Unique(cycles, "InstanceName", id);
            var relative = (Convert.ToUInt32(design?.GetValueOrDefault("Capabilities"), CultureInfo.InvariantCulture) & 0x40000000) != 0;
            rows.Add(new Row
            {
                ["Id"] = id, ["State"] = "present", ["Name"] = $"Battery {rows.Count + 1}",
                ["DesignedCapacity"] = Capacity(design?.GetValueOrDefault("DesignedCapacity")),
                ["FullChargedCapacity"] = Capacity(full?.GetValueOrDefault("FullChargedCapacity")),
                ["CycleCount"] = Capacity(cycle?.GetValueOrDefault("CycleCount")),
                ["CapacityUnit"] = design is null ? "unknown" : relative ? "relative" : "mWh",
                ["Note"] = "Capacity and cycle data are reported by the battery firmware. A zero cycle count is treated as unavailable."
            });
        }

        if (rows.Count < present.Count || rows.Any(row => row["DesignedCapacity"] is null || row["FullChargedCapacity"] is null))
        {
            try
            {
                var replacement = report();
                // A fallback cannot be matched by array index either. Keep the
                // firmware set if the report omits batteries already observed.
                if (replacement.Count < rows.Count) throw new InvalidDataException("The report omitted a battery reported by firmware.");
                rows = replacement;
            }
            catch (Exception failure) { data.Issues.Add(Issue(failure, "Windows battery report")); }
        }
        if (rows.Count == 0)
        {
            rows.Add(new Row
            {
                ["Id"] = "battery-unavailable", ["State"] = "present", ["Name"] = "Battery",
                ["DesignedCapacity"] = null, ["FullChargedCapacity"] = null, ["CycleCount"] = null,
                ["CapacityUnit"] = "unknown", ["Note"] = "A battery is present, but capacity readings are unavailable."
            });
        }
        var errors = data.Issues.Select(issue => issue.Detail ?? issue.Message).Take(8).ToArray();
        if (rows.Count < present.Count) data.Missing("Battery records");
        foreach (var row in rows)
        {
            row["Errors"] = errors;
            foreach (var field in new[] { "DesignedCapacity", "FullChargedCapacity", "CycleCount" })
                if (row[field] is null) data.Missing(field);
            data.Records.Add(row);
        }
    }

    private static List<Row> BatteryReport()
    {
        var directory = Directory.CreateTempSubdirectory("EventTrail-Battery-");
        string file = Path.Combine(directory.FullName, "report.xml");
        try
        {
            var start = new ProcessStartInfo(Path.Combine(Environment.SystemDirectory, "powercfg.exe"))
            {
                UseShellExecute = false, CreateNoWindow = true, RedirectStandardError = true, RedirectStandardOutput = true,
                ArgumentList = { "/batteryreport", "/xml", "/duration", "7", "/output", file }
            };
            using var child = Process.Start(start) ?? throw new IOException("Unable to start the Windows battery report.");
            child.BeginOutputReadLine();
            child.BeginErrorReadLine();
            if (!child.WaitForExit(10000))
            {
                child.Kill();
                child.WaitForExit(1000);
                throw new TimeoutException("The Windows battery report exceeded ten seconds.");
            }
            if (child.ExitCode != 0) throw new System.ComponentModel.Win32Exception(child.ExitCode, "Windows could not generate the battery report.");
            using var stream = File.OpenRead(file);
            return ParseReport(stream);
        }
        finally
        {
            File.Delete(file);
            directory.Delete(false);
        }
    }

    internal static List<Row> ParseReport(Stream stream)
    {
        const int sizeLimit = 8 * 1024 * 1024;
        if (stream.Length > sizeLimit) throw new InvalidDataException("The battery report exceeded the 8 MiB limit.");
        using var reader = XmlReader.Create(stream, new XmlReaderSettings
        {
            DtdProcessing = DtdProcessing.Prohibit, XmlResolver = null, MaxCharactersInDocument = sizeLimit, MaxCharactersFromEntities = 1024
        });
        var root = XDocument.Load(reader).Root;
        if (root?.Name.LocalName != "BatteryReport") throw new InvalidDataException("Invalid battery report root.");
        var records = new List<Row>();
        foreach (var battery in root.Elements().Where(node => node.Name.LocalName == "Batteries")
                     .SelectMany(node => node.Elements().Where(child => child.Name.LocalName == "Battery")).Take(MaxRecords + 1))
        {
            string? Field(string name) => battery.Elements().FirstOrDefault(node => node.Name.LocalName == name)?.Value;
            string? name = Field("Id");
            string id = Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(name + "|" + Field("SerialNumber"))));
            records.Add(new Row
            {
                ["Id"] = "report-" + id, ["State"] = "present", ["Name"] = string.IsNullOrWhiteSpace(name) ? "Battery" : EventCollector.Limit(name, 256),
                ["DesignedCapacity"] = Capacity(Field("DesignCapacity")), ["FullChargedCapacity"] = Capacity(Field("FullChargeCapacity")),
                ["CycleCount"] = Capacity(Field("CycleCount")), ["CapacityUnit"] = "mWh", ["Source"] = "Windows battery report",
                ["Note"] = "Windows battery report fallback used because firmware WMI readings were incomplete."
            });
        }
        if (records.Count == 0) throw new InvalidDataException("The battery report did not include any batteries.");
        return records;
    }
}
