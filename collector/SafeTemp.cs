using System;
using System.Collections.Generic;
using System.ComponentModel;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Threading;

namespace EventTrail.Native {
    public sealed class Candidate {
        public string path { get; set; } public string identity { get; set; }
        public long size { get; set; } public string modifiedTicks { get; set; } public string createdTicks { get; set; }
    }
    internal static class SafeTemp {
        internal const int MinimumAgeDays=7, MaximumCandidates=1000;
        internal static string ApprovedRoot { get {
            string profile=Path.GetFullPath(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile)).TrimEnd('\\')+"\\";
            string root=Path.GetFullPath(Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"Temp"));
            string windows=Path.GetFullPath(Environment.GetFolderPath(Environment.SpecialFolder.Windows)).TrimEnd('\\')+"\\";
            if(root.StartsWith("\\") || !root.StartsWith(profile,StringComparison.OrdinalIgnoreCase) || root.StartsWith(windows,StringComparison.OrdinalIgnoreCase)) throw new IOException("The current-user Temp root is unsupported. No files were changed.");
            return root;
        } }
        internal static bool AllowedPath(string root,string path) {
            if (String.IsNullOrWhiteSpace(path) || path.StartsWith("\\") || path.Contains("/") || path.Length<4 || path.Length>240 || path.IndexOf(':',2)>=0) return false;
            if (path.Split('\\').Any(p=>p=="." || p==".." || p.EndsWith(" ") || p.EndsWith("."))) return false;
            string full;
            try { full=Path.GetFullPath(path); } catch { return false; }
            string prefix=Path.GetFullPath(root).TrimEnd('\\')+"\\";
            string extension=Path.GetExtension(full).ToLowerInvariant();
            return String.Equals(full,path,StringComparison.OrdinalIgnoreCase) && full.StartsWith(prefix,StringComparison.OrdinalIgnoreCase) && (extension==".tmp" || extension==".temp" || extension==".log");
        }
        private static bool ValidTicks(string value) { long ticks; return Int64.TryParse(value,out ticks) && ticks>0 && ticks<=DateTime.MaxValue.Ticks; }
        internal static bool OldEnough(NativeFiles.FileInfo info,DateTime now) {
            long cutoff=now.AddDays(-MinimumAgeDays).Ticks;
            return info.WriteTicks<cutoff && info.CreationTicks<cutoff && info.AccessTicks<cutoff;
        }
        internal static object Preview(CancellationToken token) { return PreviewAt(ApprovedRoot,token); }
        internal static object PreviewAt(string root,CancellationToken token) {
            var files=new List<Candidate>(); var skipped=new Dictionary<string,int>{{"recent",0},{"excluded",0},{"locked",0},{"inaccessible",0},{"reparse",0}};
            var timer=Stopwatch.StartNew(); int inspected=0; bool capped=false; string error=null;
            var directories=new Stack<KeyValuePair<string,int>>(); directories.Push(new KeyValuePair<string,int>(root,0));
            while(directories.Count>0 && !token.IsCancellationRequested) {
                if(inspected>=20000 || files.Count>=MaximumCandidates || timer.ElapsedMilliseconds>8000) { capped=true; break; }
                var directory=directories.Pop();
                try {
                    using(var lease=new NativeFiles.DirectoryLease(directory.Key)) {
                        foreach(string path in Directory.EnumerateFileSystemEntries(directory.Key)) {
                            if(token.IsCancellationRequested) break;
                            if(++inspected>20000 || files.Count>=MaximumCandidates || timer.ElapsedMilliseconds>8000) { capped=true; break; }
                            try {
                                var attributes=File.GetAttributes(path);
                                if((attributes & FileAttributes.ReparsePoint)!=0) { skipped["reparse"]++; continue; }
                                if((attributes & (FileAttributes.Hidden|FileAttributes.System|FileAttributes.ReadOnly|FileAttributes.Encrypted))!=0) { skipped["excluded"]++; continue; }
                                if((attributes & FileAttributes.Directory)!=0) {
                                    if(directory.Value<8) directories.Push(new KeyValuePair<string,int>(path,directory.Value+1)); else { skipped["excluded"]++; capped=true; }
                                    continue;
                                }
                                if(!AllowedPath(root,path)) { skipped["excluded"]++; continue; }
                                using(var handle=NativeFiles.Open(path,false)) {
                                    var info=NativeFiles.Info(handle);
                                    if(info.Links!=1 || (info.Attributes & 0x4007u)!=0) { skipped["excluded"]++; continue; }
                                    if(!OldEnough(info,DateTime.UtcNow)) { skipped["recent"]++; continue; }
                                    if(!NativeFiles.CanReadAndDelete(handle)) { skipped["inaccessible"]++; continue; }
                                    files.Add(new Candidate {path=path,identity=info.Identity,size=info.Length,modifiedTicks=info.WriteTicks.ToString(),createdTicks=info.CreationTicks.ToString()});
                                }
                            } catch(Win32Exception ex) { skipped[ex.NativeErrorCode==32 || ex.NativeErrorCode==33 ? "locked" : "inaccessible"]++; }
                              catch { skipped["inaccessible"]++; }
                        }
                    }
                } catch(Exception ex) { skipped["inaccessible"]++; if(directory.Value==0) error=Program.Error(ex); }
            }
            return Program.Obj("root",root,"collectedAt",Program.Now(),"minimumAgeDays",MinimumAgeDays,"files",files,"eligibleBytes",files.Sum(f=>f.size),"skipped",skipped,"inspected",inspected,"capped",capped,"cancelled",token.IsCancellationRequested,"error",error);
        }
        internal static object Clean(List<Candidate> files,CancellationToken token) { return CleanAt(ApprovedRoot,files,token); }
        internal static object CleanAt(string root,List<Candidate> files,CancellationToken token) {
            if(files==null || files.Count>MaximumCandidates || files.Select(f=>f==null?"":f.path).Distinct(StringComparer.OrdinalIgnoreCase).Count()!=files.Count) throw new ArgumentException("Invalid candidate manifest.");
            foreach(var file in files) if(file==null || !AllowedPath(root,file.path) || String.IsNullOrEmpty(file.identity) || file.identity.Length!=24 || file.size<0 || !ValidTicks(file.modifiedTicks) || !ValidTicks(file.createdTicks)) throw new ArgumentException("Candidate is outside the approved policy.");
            int deleted=0,skipped=0; long bytes=0; var reasons=new Dictionary<string,int>();
            long? before=NativeFiles.FreeBytes(root);
            foreach(var file in files) {
                if(token.IsCancellationRequested) break;
                string reason=null;
                try {
                    using(var lease=new NativeFiles.DirectoryLease(Path.GetDirectoryName(file.path)))
                    using(var handle=NativeFiles.Open(file.path,false)) {
                        var info=NativeFiles.Info(handle);
                        if(!NativeFiles.CanReadAndDelete(handle)) reason="permission-denied";
                        else if(info.Links!=1 || (info.Attributes & 0x4007u)!=0 || info.Identity!=file.identity || info.Length!=file.size || info.WriteTicks.ToString()!=file.modifiedTicks || info.CreationTicks.ToString()!=file.createdTicks || !OldEnough(info,DateTime.UtcNow)) reason="changed-or-excluded";
                        else { NativeFiles.Delete(handle); deleted++; bytes+=info.Length; }
                    }
                } catch(Win32Exception ex) { reason=ex.NativeErrorCode==32 || ex.NativeErrorCode==33 ? "locked" : ex.NativeErrorCode==5 ? "permission-denied" : "unavailable"; }
                  catch { reason="unavailable"; }
                if(reason!=null) { skipped++; if(!reasons.ContainsKey(reason)) reasons[reason]=0; reasons[reason]++; }
            }
            long? after=NativeFiles.FreeBytes(root);
            return Program.Obj("completedAt",Program.Now(),"deletedFiles",deleted,"deletedBytes",bytes,"skippedFiles",skipped,"notAttempted",files.Count-deleted-skipped,"reasons",reasons,"cancelled",token.IsCancellationRequested,"observedFreeSpaceIncrease",before.HasValue && after.HasValue ? (long?)Math.Max(0,after.Value-before.Value) : null,"note","Deleted bytes are verified file lengths. Observed volume free-space change also includes concurrent activity and is not an attribution of physical bytes reclaimed.");
        }
    }
}
