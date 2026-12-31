using Microsoft.Win32;
using Microsoft.Win32.SafeHandles;
using System.ComponentModel;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Security;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;

namespace EventTrail.Collector;

// Only DisplayIcon filenames on machine-wide uninstall registrations are
// compared. Never open those files, expand environment variables or read an
// uninstall command. The registry names and paths never leave this process.
internal static class RegistrationCheck
{
    private const string Uninstall = @"SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall";
    private const int KeyLimit = 512, MatchLimit = 8;
    private sealed record Product(string DisplayName, string DisplayVersion, string Publisher);
    private sealed class Source(string view)
    {
        public string View { get; } = view;
        public int Scanned { get; set; }
        public int Count { get; set; }
        public bool Capped { get; set; }
        public string? Issue { get; set; }
        public int? NativeCode { get; set; }
        public string Status => Issue is null && !Capped ? "read" : Scanned == 0 ? "unavailable" : "partial";
    }

    [DllImport("advapi32.dll", CharSet = CharSet.Unicode, ExactSpelling = true)]
    private static extern int RegEnumKeyExW(SafeRegistryHandle key, uint index, StringBuilder name, ref uint length,
        IntPtr reserved, IntPtr keyClass, IntPtr classLength, IntPtr lastWriteTime);

    private static string Parse(JsonElement obj)
    {
        CheckInput.Validate(obj, "appName");
        string name = CheckInput.Text(obj, "appName");
        if (CheckInput.Text(obj, "checkId") != "app.registration" || name.Length > 120 || name.Contains("..") ||
            !Regex.IsMatch(name, @"\A[A-Za-z0-9_][A-Za-z0-9 _().-]*\.[Ee][Xx][Ee]\z", RegexOptions.CultureInvariant, TimeSpan.FromMilliseconds(100)))
            throw CheckInput.Invalid();
        return name;
    }

    private static bool Matches(string? icon, string name)
    {
        if (string.IsNullOrEmpty(icon) || icon.Length > 2048 || icon.Any(char.IsControl)) return false;
        // Strip the optional icon resource number. Do not parse shell syntax.
        string path = icon.Trim();
        int comma = path.LastIndexOf(',');
        if (comma >= 0 && int.TryParse(path[(comma + 1)..], out _)) path = path[..comma].TrimEnd();
        if (path.Length >= 2 && path[0] == '"' && path[^1] == '"') path = path[1..^1];
        return !path.Contains('"') && Path.GetFileName(path).Equals(name, StringComparison.OrdinalIgnoreCase);
    }

    private static string? Value(RegistryKey key, string property) =>
        key.GetValue(property, null, RegistryValueOptions.DoNotExpandEnvironmentNames) as string;

    private static string Display(RegistryKey key, string field, Source view)
    {
        string? value = Value(key, field)?.Trim();
        if (string.IsNullOrEmpty(value)) return "";
        if (value.Any(char.IsControl) || value.Contains('\\') || value.Contains(":/"))
        {
            view.Issue ??= "value-withheld";
            return "";
        }
        if (value.Length <= 160) return value;
        view.Capped = true;
        return value[..(char.IsHighSurrogate(value[159]) ? 159 : 160)];
    }

    private static void Report(Source view, Exception error)
    {
        int? code = (error as Win32Exception)?.NativeErrorCode;
        if (error is UnauthorizedAccessException or SecurityException || code == 5)
        {
            view.Issue = "access-denied";
            view.NativeCode = code ?? 5;
        }
        else if (view.Issue is null)
        {
            view.Issue = error is IOException or Win32Exception ? "provider-unavailable" : "failed";
            view.NativeCode = code;
        }
    }

    private static void ReadView(RegistryView architecture, Source view, string name, Stopwatch clock, List<Product> entries)
    {
        if (entries.Count == MatchLimit) { view.Capped = true; return; }
        if (clock.ElapsedMilliseconds >= 7000) { view.Issue = "timed-out"; return; }
        using var machine = RegistryKey.OpenBaseKey(RegistryHive.LocalMachine, architecture);
        using var root = machine.OpenSubKey(Uninstall, writable:false);
        if (root is null) { view.Issue = "provider-unavailable"; return; }
        // GetSubKeyNames would materialize every key before a limit could be applied.
        int available = root.SubKeyCount;
        if (available > KeyLimit) view.Capped = true;
        var buffer = new StringBuilder(256);
        for (int i = 0; i < Math.Min(available, KeyLimit); i++)
        {
            if (entries.Count == MatchLimit) { view.Capped = true; break; }
            if (clock.ElapsedMilliseconds >= 7000) { view.Issue = "timed-out"; break; }
            buffer.Clear();
            uint chars = (uint)buffer.Capacity;
            int code = RegEnumKeyExW(root.Handle, (uint)i, buffer, ref chars, IntPtr.Zero, IntPtr.Zero, IntPtr.Zero, IntPtr.Zero);
            if (code != 0) { Report(view, new Win32Exception(code)); break; }
            try
            {
                using var product = root.OpenSubKey(buffer.ToString(), writable:false);
                if (product is null) { view.Issue ??= "provider-unavailable"; continue; }
                bool matches = Matches(Value(product, "DisplayIcon"), name);
                if (matches)
                {
                    entries.Add(new(Display(product, "DisplayName", view), Display(product, "DisplayVersion", view),
                        Display(product, "Publisher", view)));
                    view.Count++;
                }
                view.Scanned++;
            }
            catch (Exception e) when (e is UnauthorizedAccessException or SecurityException or IOException) { Report(view, e); }
        }
        if (root.SubKeyCount != available) view.Issue ??= "provider-unavailable";
    }

    internal static object Run(JsonElement request)
    {
        string name = Parse(request);
        var clock = Stopwatch.StartNew();
        var entries = new List<Product>();
        var views = new List<Source>();
        foreach (var architecture in new[] { RegistryView.Registry64, RegistryView.Registry32 })
        {
            var view = new Source(architecture.ToString());
            views.Add(view);
            try { ReadView(architecture, view, name, clock, entries); }
            catch (Exception e) { Report(view, e); }
        }
        return new { protocolVersion = CollectorResult.Version, checkId = "app.registration", appName = name,
            entries, views, elapsedMs = clock.ElapsedMilliseconds };
    }

    internal static void SelfTest()
    {
        if (!Matches("\"C:\\Program Files\\Fixture\\Editor.EXE\",-1", "editor.exe") ||
            !Matches(@"%SystemRoot%\editor.exe", "editor.exe") ||
            Matches(@"C:\Fixture\OtherEditor.exe", "Editor.exe") ||
            Matches(@"C:\Fixture\Editor.exe /foo", "Editor.exe"))
            throw new InvalidOperationException("Incorrect icon filename matching.");
        foreach (string bad in new[] { "../a.exe", @"C:\a.exe", "app.exe -x", "x.dll", "a..exe", "a.exe\n" })
        {
            try { Parse(JsonSerializer.SerializeToElement(new {protocolVersion=1, checkId="app.registration", appName=bad})); }
            catch (ArgumentException) { continue; }
            throw new InvalidOperationException("Unexpected registration filename accepted.");
        }
    }
}
