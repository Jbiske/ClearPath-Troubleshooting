using System.Management;

namespace EventTrail.Collector;

// Local, read-only provider calls shared by the networking and health paths.
internal static class LocalWmi
{
    private static readonly TimeSpan QueryTimeout = TimeSpan.FromSeconds(5);

    internal sealed class RawRow
    {
        public Dictionary<string, object?> Values { get; } = new(StringComparer.OrdinalIgnoreCase);
        public List<CollectorError> Errors { get; } = [];
    }

    internal sealed class WmiRead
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

    internal static WmiRead Query(string scopePath, string query, string[] fields, Func<Exception, string, CollectorError> toError, int limit = 256)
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
                        if (state.Rows.Count == limit) { state.Capped = true; break; }
                    }
                    var row = new RawRow();
                    foreach (string field in fields)
                    {
                        if (token.IsCancellationRequested) return;
                        try
                        {
                            var value = item.Properties[field]?.Value;
                            row.Values[field] = value is string text ? EventCollector.Limit(text, EventCollector.FieldLimit) : value;
                        }
                        catch (Exception error)
                        {
                            row.Values[field] = null;
                            row.Errors.Add(toError(error, $"{scopePath}: {field}"));
                        }
                    }
                    lock (state) state.Rows.Add(row);
                }
            }
            catch (Exception error)
            {
                lock (state) state.Errors.Add(toError(error, $"{scopePath}: {query}"));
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
}
