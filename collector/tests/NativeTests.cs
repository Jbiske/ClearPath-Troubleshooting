using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Runtime.InteropServices;
using System.Security.AccessControl;
using System.Security.Principal;
using System.Threading;

namespace EventTrail.Native {
    internal static class NativeTests {
        private static int passed,failed; private static readonly List<string> failures=new List<string>();
        [DllImport("kernel32.dll",CharSet=CharSet.Unicode,SetLastError=true)] private static extern bool CreateHardLink(string link,string target,IntPtr security);
        private static void Check(string name,Func<bool> test) {try{if(!test())throw new Exception("Assertion failed");passed++;}catch(Exception ex){failed++;failures.Add(name+": "+ex.Message);}}
        private static string OldFile(string root,string name) {string file=Path.Combine(root,name);File.WriteAllText(file,"EventTrail isolated fixture bytes");var old=DateTime.UtcNow.AddDays(-10);File.SetCreationTimeUtc(file,old);File.SetLastWriteTimeUtc(file,old);File.SetLastAccessTimeUtc(file,old);return file;}
        private static List<Candidate> Files(string root) {return (List<Candidate>)((Dictionary<string,object>)SafeTemp.PreviewAt(root,CancellationToken.None))["files"];}
        private static Dictionary<string,object> Clean(string root,List<Candidate> files,CancellationToken token) {return (Dictionary<string,object>)SafeTemp.CleanAt(root,files,token);}
        public static int Main() {
            string container=Path.Combine(SafeTemp.ApprovedRoot,"EventTrail-native-tests-"+Guid.NewGuid().ToString("N"));
            string root=Path.Combine(container,"approved"),outside=Path.Combine(container,"outside"),junction=Path.Combine(root,"junction");
            Directory.CreateDirectory(root);Directory.CreateDirectory(outside);
            try {
                Check("CPU delta",()=>PerformanceCollector.CpuPercent(25,100)==75);
                Check("Finite sample presets",()=>PerformanceCollector.SampleCount("quick")==5 &&
                    PerformanceCollector.SampleCount("standard")==30 && PerformanceCollector.SampleCount("extended")==60);
                Check("Invalid sample preset",()=>{
                    foreach(string invalid in new[]{null,"","60","QUICK","continuous"}) {
                        try { PerformanceCollector.SampleCount(invalid); return false; }
                        catch(ArgumentException) {}
                    }
                    return true;
                });
                Check("Windows access failures",()=>Program.Error(new System.ComponentModel.Win32Exception(5)).Contains("denied access")
                    && Program.Error(new IOException("Other facility", unchecked((int)0x80040005))) == "Other facility");
                Check("CPU invalid deltas",()=>PerformanceCollector.CpuPercent(101,100)==null && PerformanceCollector.CpuPercent(1,0)==null);
                Check("CPU normalized to processor count",()=>PerformanceCollector.ProcessPercent(TimeSpan.TicksPerSecond,1000,4)==25);
                Check("Traversal",()=>!SafeTemp.AllowedPath(root,root+"\\..\\outside\\data.tmp"));
                Check("Alternate stream",()=>!SafeTemp.AllowedPath(root,root+"\\data.tmp:stream"));
                Check("Root prefix",()=>!SafeTemp.AllowedPath(root,root+"-other\\data.tmp"));
                Check("Protected extension",()=>!SafeTemp.AllowedPath(root,root+"\\data.exe"));
                string old=OldFile(root,"old.tmp"),recent=Path.Combine(root,"recent.tmp");File.WriteAllText(recent,"recent");
                OldFile(root,"document.docx");
                Check("Age and extension exclusions",()=>{var files=Files(root);return files.Count==1 && files[0].path==old;});
                Check("Preview preserves last-access metadata",()=>{long before=File.GetLastAccessTimeUtc(old).Ticks;Files(root);return File.GetLastAccessTimeUtc(old).Ticks==before;});
                string locked=OldFile(root,"locked.tmp");
                using(var handle=new FileStream(locked,FileMode.Open,FileAccess.ReadWrite,FileShare.None)) Check("Locked preview exclusion",()=>!Files(root).Any(f=>f.path==locked));
                var approved=Files(root).Where(f=>f.path==old).ToList();
                Check("Handle-based deletion",()=>{var result=Clean(root,approved,CancellationToken.None);return (int)result["deletedFiles"]==1 && (long)result["deletedBytes"]>0 && !File.Exists(old);});
                string changed=OldFile(root,"changed.tmp");var changedManifest=Files(root).Where(f=>f.path==changed).ToList();File.AppendAllText(changed,"changed");
                Check("Changed file revalidation",()=>{var result=Clean(root,changedManifest,CancellationToken.None);return (int)result["deletedFiles"]==0 && File.Exists(changed);});
                var lockedManifest=Files(root).Where(f=>f.path==locked).ToList();
                using(var handle=new FileStream(locked,FileMode.Open,FileAccess.ReadWrite,FileShare.None)) Check("Locked execution exclusion",()=>{var result=Clean(root,lockedManifest,CancellationToken.None);return (int)result["deletedFiles"]==0 && ((Dictionary<string,int>)result["reasons"]).ContainsKey("locked");});
                Check("Pre-cancelled cleanup",()=>{var cts=new CancellationTokenSource();cts.Cancel();var result=Clean(root,lockedManifest,cts.Token);return (bool)result["cancelled"] && (int)result["deletedFiles"]==0 && File.Exists(locked);});
                Check("Outside root manifest rejected",()=>{try{Clean(root,new List<Candidate>{new Candidate{path=Path.Combine(outside,"outside.tmp"),identity="000000000000000000000000",size=1,modifiedTicks="1",createdTicks="1"}},CancellationToken.None);return false;}catch(ArgumentException){return true;}});
                string denied=OldFile(root,"denied.tmp");var security=File.GetAccessControl(denied);
                try {
                    var deny=File.GetAccessControl(denied);deny.AddAccessRule(new FileSystemAccessRule(WindowsIdentity.GetCurrent().User,FileSystemRights.ReadData|FileSystemRights.Delete,AccessControlType.Deny));File.SetAccessControl(denied,deny);
                    Check("Permission failure exclusion",()=>!Files(root).Any(f=>f.path==denied));
                } finally {File.SetAccessControl(denied,security);}
                string hard=OldFile(root,"hard.tmp"),other=Path.Combine(outside,"hard-other.tmp");
                Check("Hard-link exclusion",()=>CreateHardLink(other,hard,IntPtr.Zero) && !Files(root).Any(f=>f.path==hard));
                string target=OldFile(outside,"junction-target.tmp");
                var start=new ProcessStartInfo(Path.Combine(Environment.SystemDirectory,"cmd.exe"),"/c mklink /J \""+junction+"\" \""+outside+"\""){UseShellExecute=false,CreateNoWindow=true,RedirectStandardOutput=true,RedirectStandardError=true};
                using(var process=Process.Start(start)) {if(!process.WaitForExit(5000)){process.Kill();throw new Exception("Junction fixture creation timed out.");}if(process.ExitCode!=0)throw new Exception("Unable to create junction fixture.");}
                Check("Junction is not traversed",()=>!Files(root).Any(f=>f.path.Contains("junction")) && File.Exists(target));
                Check("Junction manifest rejected at execution",()=>{
                    var infoCandidate=new Candidate{path=Path.Combine(junction,"junction-target.tmp"),identity="000000000000000000000000",size=1,modifiedTicks="1",createdTicks="1"};
                    var result=Clean(root,new List<Candidate>{infoCandidate},CancellationToken.None);return (int)result["deletedFiles"]==0 && File.Exists(target);
                });
            } catch(Exception ex){failed++;failures.Add("Fixture setup: "+ex.Message);}
            finally {
                // Remove only this generated test container; never follow the junction on cleanup.
                if(Directory.Exists(junction))Directory.Delete(junction);
                string full=Path.GetFullPath(container),prefix=Path.GetFullPath(SafeTemp.ApprovedRoot).TrimEnd('\\')+"\\EventTrail-native-tests-";
                if(!full.StartsWith(prefix,StringComparison.OrdinalIgnoreCase) || Path.GetDirectoryName(full)!=Path.GetFullPath(SafeTemp.ApprovedRoot).TrimEnd('\\'))throw new Exception("Unsafe test cleanup path.");
                Directory.Delete(full,true);
            }
            Console.WriteLine(Program.Json.Serialize(Program.Obj("passed",passed,"failed",failed,"failures",failures)));
            return failed==0?0:1;
        }
    }
}
