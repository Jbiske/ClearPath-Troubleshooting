using System.ComponentModel;
using System.Diagnostics;
using System.Net;
using System.Net.NetworkInformation;
using System.Net.Sockets;
using System.Text.Json;

namespace EventTrail.Collector;

// These one-shot commands receive a single JSON object over a closed stdin pipe.
// Targets stay out of process arguments. Reject excess bytes, duplicates and extra fields.
internal static class CheckInput
{
    internal static ArgumentException Invalid() => new("Invalid diagnostic check request.");

    internal static JsonElement Read()
    {
        if (!Console.IsInputRedirected) throw Invalid();
        using var stream = Console.OpenStandardInput();
        byte[] bytes = new byte[1025];
        int count = stream.ReadAtLeast(bytes, bytes.Length, throwOnEndOfStream: false);
        if (count > 1024) throw Invalid();
        try
        {
            using var doc = JsonDocument.Parse(bytes.AsMemory(0, count), new JsonDocumentOptions { MaxDepth = 2 });
            return doc.RootElement.Clone();
        }
        catch (JsonException) { throw Invalid(); }
    }

    internal static void Validate(JsonElement obj, params string[] fields)
    {
        if (obj.ValueKind != JsonValueKind.Object) throw Invalid();
        var allowed = new HashSet<string>(fields, StringComparer.Ordinal) { "protocolVersion", "checkId" };
        foreach (var property in obj.EnumerateObject())
            if (!allowed.Remove(property.Name)) throw Invalid();
        if (allowed.Count != 0 || obj.GetProperty("protocolVersion").ValueKind != JsonValueKind.Number ||
            !obj.GetProperty("protocolVersion").TryGetInt32(out int version) || version != CollectorResult.Version)
            throw Invalid();
    }

    internal static string Text(JsonElement obj, string key) =>
        obj.ValueKind == JsonValueKind.Object && obj.TryGetProperty(key, out var value) && value.ValueKind == JsonValueKind.String
            ? value.GetString()! : throw Invalid();
}

internal static class NetworkCheck
{
    private sealed record Destination(string Id, string Host, IPAddress? Literal, int? Port);
    private static readonly TimeSpan Budget = TimeSpan.FromSeconds(6);

    private static bool Eligible(IPAddress ip)
    {
        var fields = ip.GetAddressBytes();
        return fields.Length == 4 && fields[0] is > 0 and < 224 && fields[3] != 255;
    }

    private static bool Hostname(string host)
    {
        if (host.Length > 253 || host.Any(c => !char.IsAsciiLetterOrDigit(c) && c != '-' && c != '.')) return false;
        string[] labels = host.Split('.');
        return labels.Length > 1 && labels.All(label => label.Length is > 0 and <= 63 && label[0] != '-' && label[^1] != '-')
            && char.IsAsciiLetter(labels[^1][0]) && labels[^1] is not ("local" or "localhost");
    }

    private static Destination Parse(JsonElement obj)
    {
        string id = CheckInput.Text(obj, "checkId");
        if (id is not ("network.dns" or "network.ping" or "network.tcp")) throw CheckInput.Invalid();
        CheckInput.Validate(obj, id == "network.tcp" ? ["host", "port"] : ["host"]);
        string host = CheckInput.Text(obj, "host");
        if (host.Any(c => !char.IsAscii(c))) throw CheckInput.Invalid();
        host = host.ToLowerInvariant();
        IPAddress? literal = null;
        if (IPAddress.TryParse(host, out var ip))
        {
            if (id == "network.dns" || !Eligible(ip) || ip.ToString() != host) throw CheckInput.Invalid();
            literal = ip;
        }
        else if (id == "network.ping" || !Hostname(host)) throw CheckInput.Invalid();
        int? port = null;
        if (id == "network.tcp")
        {
            var number = obj.GetProperty("port");
            if (number.ValueKind != JsonValueKind.Number || !number.TryGetInt32(out int selected) || selected is < 1 or > 65535)
                throw CheckInput.Invalid();
            port = selected;
        }
        return new(id, host, literal, port);
    }

    private static bool IsGateway(IPAddress address) =>
        NetworkInterface.GetAllNetworkInterfaces().Any(adapter =>
            adapter.OperationalStatus == OperationalStatus.Up && adapter.NetworkInterfaceType != NetworkInterfaceType.Loopback &&
            adapter.GetIPProperties().GatewayAddresses.Any(g => g.Address.Equals(address)));

    internal static async Task<object> Run(JsonElement input)
    {
        Destination target = Parse(input);
        using var cancellation = new CancellationTokenSource(Budget);
        var token = cancellation.Token;
        var watch = Stopwatch.StartNew();
        string stage = target.Id == "network.ping" ? "gateway" : target.Literal is null ? "dns" : "tcp";
        string[] addresses = [];
        bool capped = false;
        IPAddress? address = target.Literal;
        object Result(string outcome, int? nativeCode = null, long? roundTripMs = null) => new
        {
            protocolVersion = CollectorResult.Version, checkId = target.Id, target.Host, target.Port, outcome, stage,
            elapsedMs = watch.ElapsedMilliseconds, addresses, capped, address = address?.ToString(), nativeCode, roundTripMs
        };
        try
        {
            if (target.Id == "network.ping")
            {
                // Never use a hostname or automatically choose another gateway.
                if (!IsGateway(address!)) return Result("not-gateway");
                token.ThrowIfCancellationRequested();
                stage = "icmp";
                using var ping = new Ping();
                var reply = await ping.SendPingAsync(address!, TimeSpan.FromSeconds(2), Array.Empty<byte>(), null, token);
                if (reply.Status == IPStatus.TimedOut) return Result("timed-out", (int)reply.Status);
                return reply.Status == IPStatus.Success && address!.Equals(reply.Address)
                    ? Result("echo-reply", roundTripMs: reply.RoundtripTime) : Result("no-echo", (int)reply.Status);
            }

            if (address is null)
            {
                // An absolute name prevents suffix search. Ask only for the selected family.
                var answers = await Dns.GetHostAddressesAsync(target.Host + ".", AddressFamily.InterNetwork, token);
                var distinct = answers.Distinct().Take(9).ToArray();
                capped = distinct.Length > 8;
                addresses = distinct.Take(8).Select(ip => ip.ToString()).ToArray();
                if (addresses.Length == 0) return Result("no-address");
                if (target.Id == "network.dns") return Result("resolved");
                address = distinct.Take(8).FirstOrDefault(Eligible);
                if (address is null) return Result("no-address");
            }

            stage = "tcp";
            token.ThrowIfCancellationRequested();
            using var client = new TcpClient(AddressFamily.InterNetwork);
            await client.ConnectAsync(address, target.Port!.Value, token);
            return Result("tcp-connected");
        }
        catch (OperationCanceledException) { return Result("timed-out"); }
        catch (UnauthorizedAccessException) { return Result("access-denied"); }
        catch (PlatformNotSupportedException) { return Result("unsupported"); }
        catch (SocketException e)
        {
            string outcome = e.SocketErrorCode switch
            {
                SocketError.AccessDenied => "access-denied",
                SocketError.TimedOut => "timed-out",
                SocketError.AddressFamilyNotSupported or SocketError.ProtocolNotSupported => "unsupported",
                SocketError.NoData when stage == "dns" => "no-address",
                SocketError.HostNotFound or SocketError.TryAgain or SocketError.NoRecovery when stage == "dns" => "dns-failed",
                SocketError.ConnectionRefused when stage == "tcp" => "tcp-refused",
                SocketError.HostUnreachable or SocketError.NetworkUnreachable or SocketError.ConnectionReset when stage == "tcp" => "tcp-failed",
                _ => "failed"
            };
            return Result(outcome, e.NativeErrorCode);
        }
        catch (Exception e) when (e is PingException or NetworkInformationException)
        {
            int? code = (e as Win32Exception ?? e.InnerException as Win32Exception)?.NativeErrorCode;
            return Result(code is 5 or 10013 ? "access-denied" : "provider-unavailable", code);
        }
        catch (Exception) { return Result("failed"); }
    }

    // Parser-only tests, no Windows discovery, queries, sockets or ICMP.
    internal static void SelfTest()
    {
        static Destination Read(string request) => Parse(JsonSerializer.Deserialize<JsonElement>(request));
        const string request = """{"protocolVersion":1,"checkId":"network.tcp","host":"web.example","port":443}""";
        if (Read(request).Port != 443 || Read(request.Replace("web.example", "127.0.0.1")).Literal is null)
            throw new InvalidOperationException("Single endpoint rejected.");
        foreach (string invalid in new[] { "127.1", "0x7f000001", "224.0.0.1", "255.255.255.255", "10.0.0.1/8", "http://host.example", "a.local", "a.example:1", "a.example b.example", "a..example" })
            Reject(request.Replace("web.example", invalid));
        Reject(request.Replace("443", "0"));
        Reject(request.Replace("443", "65536"));
        Reject(request.Replace("443", """443,"port":80"""));
        Reject(request.Replace("443", "443,\"payload\":\"x\""));
        Reject(request.Replace("network.tcp", "network.other"));
        Reject(request.Replace(":1,", ":2,"));
        static void Reject(string request)
        {
            try { Read(request); }
            catch (ArgumentException) { return; }
            throw new InvalidOperationException("Invalid network check accepted.");
        }
    }
}
