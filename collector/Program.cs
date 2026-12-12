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
}
