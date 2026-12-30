using System.Text;
using System.Text.Json;
using System.Xml;
using static EventTrail.Collector.LocalWmi;
using Row = System.Collections.Generic.Dictionary<string, object?>;

namespace EventTrail.Collector;

// Fixed, offline equivalents of test/health-collector-fixture.ps1. No fixture
// input is accepted from the caller. --self-test never reads the host.
internal static class HealthFixtures
{
    private static WmiRead Rows(params Row[] rows)
    {
        var data = new WmiRead();
        foreach (var values in rows)
        {
            var row = new RawRow();
            foreach (var field in values) row.Values[field.Key] = field.Value;
            data.Rows.Add(row);
        }
        return data;
    }

    private static WmiRead Provider(string table, bool denied) => table switch
    {
        "Win32_ComputerSystem" => Rows(new Row { ["Manufacturer"] = "Fixture", ["Model"] = "Notebook", ["TotalPhysicalMemory"] = 17179869184L }),
        "Win32_OperatingSystem" => Rows(new Row { ["Version"] = "10.0.26100", ["BuildNumber"] = "26100", ["LastBootUpTime"] = "20261201120000.000000+000" }),
        "Win32_BIOS" or "Win32_Battery" when denied => throw new UnauthorizedAccessException("Fixture access denied"),
        "Win32_BIOS" => Rows(new Row { ["SMBIOSBIOSVersion"] = "1.2.3" }),
        "Win32_Processor" => Rows(new Row { ["Name"] = " Fixture CPU " }),
        "Win32_VideoController" => throw new IOException("Graphics provider unavailable"),
        "Win32_Battery" => Rows(new Row { ["DeviceID"] = "Battery A" }, new Row { ["DeviceID"] = "Battery B" }),
        "BatteryStaticData" => Rows(
            new Row { ["InstanceName"] = "battery-a", ["DesignedCapacity"] = 60000, ["Capabilities"] = 0U },
            new Row { ["InstanceName"] = "battery-b", ["DesignedCapacity"] = 100, ["Capabilities"] = 0x40000000U }),
        "BatteryFullChargedCapacity" => Rows(
            new Row { ["InstanceName"] = "battery-b", ["FullChargedCapacity"] = 90 },
            new Row { ["InstanceName"] = "battery-a", ["FullChargedCapacity"] = 39000 }),
        "BatteryCycleCount" => Rows(
            new Row { ["InstanceName"] = "battery-b", ["CycleCount"] = 0 },
            new Row { ["InstanceName"] = "battery-a", ["CycleCount"] = 157 }),
        "Win32_LogicalDisk WHERE DriveType=3" => Rows(new Row { ["DeviceID"] = "C:", ["FileSystem"] = "NTFS", ["Size"] = 100000000000L, ["FreeSpace"] = 0 }),
        "MSFT_PhysicalDisk" => Rows(new Row
        {
            ["UniqueId"] = "fixture-disk", ["DeviceId"] = "0", ["FriendlyName"] = "Fixture SSD", ["MediaType"] = 4,
            ["BusType"] = 17, ["HealthStatus"] = 0, ["Size"] = 100000000000L, ["OperationalStatus"] = new[] { 2 }
        }),
        "MSFT_StorageReliabilityCounter" => throw new IOException("Counters unavailable"),
        "Win32_Service" => Rows(new Row { ["Name"] = "Svc", ["DisplayName"] = "Fixture service", ["State"] = "Stopped", ["StartMode"] = "Auto" }),
        "Win32_DependentService" => Rows(new Row { ["Dependent"] = "Win32_Service.Name=\"Svc\"", ["Antecedent"] = "Win32_Service.Name=\"RpcSs\"" }),
        _ => throw new InvalidOperationException("Unexpected provider")
    };

    private static CollectorResult Run(bool denied = false, Func<string, WmiRead?>? change = null, Func<List<Row>>? report = null)
    {
        var result = new CollectorResult { ModuleId = "system", Device = new() { Name = "FIXTURE" } };
        var fixture = new HealthCollector((_, table, _, _) => change?.Invoke(table) ?? Provider(table, denied),
            () => ("Professional", ".123"), report ?? (() => throw new InvalidOperationException("Unexpected battery report")));
        fixture.Collect(result);
        return result;
    }

    internal static object RunSelfTests()
    {
        static void Require(bool value, string check)
        {
            if (!value) throw new InvalidOperationException("Health fixture failed " + check);
        }
        static Row[] Items(CollectorResult result, int source) => (Row[])result.Snapshots[source].Details!;
        var normal = Run();
        var denied = Run(denied: true);
        Require(normal.Coverage.Count == 5 && normal.Snapshots.Count == 5 && normal.Coverage[0] is { Status: "partial", Error.Code: "snapshot-incomplete" }, "source inventory");
        Require(Equals(Items(normal, 0)[0]["OSBuild"], "26100.123") && Equals(Items(normal, 0)[0]["LastBootTime"], "2026-12-01T12:00:00.0000000Z"), "inventory and UTC boot time");
        var batteries = Items(normal, 1);
        Require(Equals(batteries[0]["FullChargedCapacity"], 39000U) && Equals(batteries[0]["CycleCount"], 157U)
            && Equals(batteries[1]["CapacityUnit"], "relative") && batteries[1]["CycleCount"] is null, "identity and unsupported cycle count");
        Require(Equals(Items(normal, 2)[0]["FreeBytes"], 0) && Items(normal, 3)[0]["Wear"] is null
            && normal.Coverage[3].Error?.Code == "snapshot-incomplete", "storage zeros and absent counters");
        Require(Items(normal, 4)[0]["Dependencies"] is string[] deps && deps.SequenceEqual(["RpcSs"]), "service dependencies");
        Require(denied.Coverage[0].Error?.Code == "permission-denied" && denied.Coverage[1] is { Status: "unavailable", Error.Code: "permission-denied" }
            && Items(denied, 1).Length == 0 && denied.Coverage[2].Status == "read", "permission isolation");

        var absent = Run(change: table => table switch
        {
            "Win32_Battery" => Rows(),
            "Win32_BIOS" => throw new TimeoutException(),
            "MSFT_StorageReliabilityCounter" => Rows(new Row { ["DeviceId"] = "9", ["Wear"] = 50 },
                new Row { ["DeviceId"] = "0", ["Wear"] = 0, ["Temperature"] = 25, ["PowerOnHours"] = 1, ["ReadErrorsUncorrected"] = 0, ["WriteErrorsUncorrected"] = 0 }),
            "Win32_DependentService" => throw new System.ComponentModel.Win32Exception(1260),
            _ => null
        });
        Require(absent.Snapshots[1].State == "not-applicable" && Equals(Items(absent, 1)[0]["State"], "not-present"), "no battery");
        Require(absent.Coverage[0].Error?.Code == "snapshot-timeout" && absent.Coverage[4] is { Status: "partial", Error.Code: "collector-blocked" }
            && Equals(Items(absent, 4)[0]["DependenciesComplete"], false), "timeout and blocked dependencies");
        Require(absent.Coverage[3].Status == "read" && Equals(Items(absent, 3)[0]["Wear"], 0), "disk identity");

        static List<Row> Parse(string xml)
        {
            using var stream = new MemoryStream(Encoding.UTF8.GetBytes(xml));
            return HealthCollector.ParseReport(stream);
        }
        var fallback = Run(change: table => table switch
        {
            "Win32_Battery" => Rows(new Row { ["DeviceID"] = "Battery A" }),
            "BatteryStaticData" => Rows(),
            "BatteryFullChargedCapacity" => Rows(),
            "Win32_Service" => throw new InvalidOperationException(),
            _ => null
        }, report: () => Parse("<BatteryReport xmlns='urn:fixture'><Batteries><Battery><Id>Cell</Id><SerialNumber>private</SerialNumber><DesignCapacity>40000</DesignCapacity><FullChargeCapacity>39999</FullChargeCapacity><CycleCount>4294967295</CycleCount></Battery></Batteries></BatteryReport>"));
        var reportRow = Items(fallback, 1)[0];
        Require(Equals(reportRow["DesignedCapacity"], 40000U) && Equals(reportRow["FullChargedCapacity"], 39999U) && reportRow["CycleCount"] is null
            && !JsonSerializer.Serialize(reportRow).Contains("private") && fallback.Coverage[4].Error?.Code == "snapshot-failed", "safe fallback and unexpected failures");
        try { Parse("<!DOCTYPE BatteryReport [<!ENTITY x SYSTEM 'file:///never-read'>]><BatteryReport>&x;</BatteryReport>"); throw new InvalidOperationException("Unsafe battery XML accepted."); }
        catch (XmlException) { }
        return new { normal, denied };
    }
}
