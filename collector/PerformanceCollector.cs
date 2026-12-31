using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Diagnostics.Eventing.Reader;
using System.IO;
using System.Linq;
using System.Management;
using System.Runtime.InteropServices;
using System.Threading;
using System.Xml;
using Microsoft.Win32;

namespace EventTrail.Native {
    internal static class PerformanceCollector {
        [StructLayout(LayoutKind.Sequential)] private struct MemoryStatus {
            public uint length,load; public ulong total,available,pageTotal,pageAvailable,virtualTotal,virtualAvailable,extended;
        }
        [StructLayout(LayoutKind.Sequential)] private struct PerformanceInfo {
            public uint size;
            public UIntPtr commitTotal,commitLimit,commitPeak,physicalTotal,physicalAvailable,systemCache,kernelTotal,kernelPaged,kernelNonpaged,pageSize;
            public uint handleCount,processCount,threadCount;
        }
        [DllImport("kernel32.dll",SetLastError=true)] private static extern bool GlobalMemoryStatusEx(ref MemoryStatus status);
        [DllImport("kernel32.dll",SetLastError=true)] private static extern bool K32GetPerformanceInfo(out PerformanceInfo info,uint cb);
        [DllImport("kernel32.dll")] private static extern ulong GetTickCount64();
        [DllImport("kernel32.dll")] private static extern ushort GetActiveProcessorGroupCount();
        [DllImport("kernel32.dll")] private static extern uint GetActiveProcessorCount(ushort group);
        [DllImport("kernel32.dll",SetLastError=true)] private static extern bool GetSystemTimes(out long idle,out long kernel,out long user);
        internal static int SampleCount(string preset) {
            switch(preset) {
                case "quick": return 5;
                case "standard": return 30;
                case "extended": return 60;
                default: throw new ArgumentException("Choose a supported sampling preset.");
            }
        }
        private static void AddError(List<string> errors,string message) {
            if(errors.Count<8 && !errors.Contains(message)) errors.Add(message);
        }
        private static string LastError() {
            return Program.Error(new System.ComponentModel.Win32Exception(Marshal.GetLastWin32Error()));
        }
        private static Dictionary<string,object> ReadMemory(string at,double? pages,List<string> errors) {
            ulong? total=null,available=null,committed=null,limit=null;
            var memory=new MemoryStatus {length=(uint)Marshal.SizeOf(typeof(MemoryStatus))};
            if(!GlobalMemoryStatusEx(ref memory)) AddError(errors,"Physical memory: "+LastError());
            else if(memory.total>0 && memory.available<=memory.total) {
                total=memory.total; available=memory.available;
            } else AddError(errors,"Windows returned an invalid physical memory reading.");
            // PERFORMANCE_INFORMATION returns machine-wide commit in pages.
            if(!K32GetPerformanceInfo(out var info,(uint)Marshal.SizeOf(typeof(PerformanceInfo)))) AddError(errors,"System commit: "+LastError());
            else {
                ulong size=info.pageSize.ToUInt64(),used=info.commitTotal.ToUInt64(),max=info.commitLimit.ToUInt64();
                if(size>0 && max>0 && used<=max && max<=UInt64.MaxValue/size) {
                    committed=used*size; limit=max*size;
                } else AddError(errors,"Windows returned an invalid commit reading.");
            }
            return Program.Obj("at",at,"totalBytes",total,"availableBytes",available,"committedBytes",committed,
                "commitLimitBytes",limit,"pagesPerSecond",pages);
        }
        private sealed class ProcessReading { public int pid; public string name; public long cpu,start,working; }
        internal static double? CpuPercent(long idle,long total) { return total>0 && idle>=0 && idle<=total ? (double?)(100.0*(total-idle)/total) : null; }
        internal static double? ProcessPercent(long cpuTicks,double elapsedMilliseconds,int processors) { return cpuTicks>=0 && elapsedMilliseconds>0 && processors>0 ? (double?)Math.Min(100,100.0*cpuTicks/TimeSpan.TicksPerMillisecond/elapsedMilliseconds/processors) : null; }
        private const int ProcessLimit=1024;
        private static List<ProcessReading> Processes(CancellationToken token,ref int skipped,ref bool capped,List<string> errors) {
            var values=new List<ProcessReading>();
            if(token.IsCancellationRequested) return values;
            Process[] processes;
            try { processes=Process.GetProcesses(); }
            catch(Exception ex) { AddError(errors,Program.Error(ex)); return values; }
            capped|=processes.Length>ProcessLimit;
            try {
                foreach(var process in processes.Take(ProcessLimit)) {
                    if(token.IsCancellationRequested) break;
                    try {
                        if(process.Id==0) continue;
                        values.Add(new ProcessReading {pid=process.Id,name=process.ProcessName,cpu=process.TotalProcessorTime.Ticks,
                            start=process.StartTime.ToUniversalTime().Ticks,working=process.WorkingSet64});
                    } catch(Exception ex) {
                        skipped++;
                        if(ex is System.ComponentModel.Win32Exception {NativeErrorCode:5 or 1314} || ex is UnauthorizedAccessException)
                            AddError(errors,Program.Error(ex));
                    }
                }
            } finally {
                foreach(var process in processes) process.Dispose();
            }
            return values;
        }
        private static object Read(Func<object> read) { try { return read(); } catch(Exception ex) { return Program.Obj("available",false,"error",Program.Error(ex)); } }
        private static PerformanceCounter Counter(string category,string name,string instance,List<string> errors) {
            PerformanceCounter counter=null;
            try { counter=new PerformanceCounter(category,name,instance,true); counter.NextValue(); return counter; }
            catch(Exception ex) { counter?.Dispose(); errors.Add(name + ": " + Program.Error(ex)); return null; }
        }
        private static double? Value(PerformanceCounter counter,List<string> errors) {
            if(counter==null) return null;
            try {
                double value=counter.NextValue();
                if(!Double.IsNaN(value) && !Double.IsInfinity(value) && value>=0) return value;
                AddError(errors,counter.CounterName+": invalid measurement.");
                return null;
            }
            catch(Exception ex) {
                string message=counter.CounterName + ": " + Program.Error(ex);
                AddError(errors,message);
                return null;
            }
        }
        private static List<Dictionary<string,object>> Query(string scope,string query,List<string> errors=null) {
            var result=new List<Dictionary<string,object>>();
            try {
                using(var search=new ManagementObjectSearcher(scope,query,new EnumerationOptions {Timeout=TimeSpan.FromSeconds(5),ReturnImmediately=false}))
                using(var items=search.Get()) foreach(ManagementObject item in items) using(item) {
                    var row=new Dictionary<string,object>(); foreach(PropertyData property in item.Properties) row[property.Name]=property.Value; result.Add(row);
                    if(result.Count>=64) break;
                }
            } catch(Exception ex) when(errors!=null && result.Count>0) { errors.Add(Program.Error(ex)); }
            return result;
        }
        internal static object Collect(CancellationToken token,string preset) {
            int requested=SampleCount(preset);
            var result=Program.Obj("schemaVersion",1,"startedAt",Program.Now(),"sampleIntervalMs",1000,"requestedSamples",requested,"preset",preset);
            Program.Progress("Preparing processor, memory and system drive counters");
            string systemDrive=Path.GetPathRoot(Environment.SystemDirectory).TrimEnd('\\');
            int logicalProcessors=Math.Max(1,(int)GetActiveProcessorCount(0xffff));
            bool singleGroup=GetActiveProcessorGroupCount()==1;
            var cpuSamples=new List<object>();
            var memorySamples=new List<Dictionary<string,object>>();
            var diskSamples=new List<object>();
            var pagingSamples=new List<double>();
            var cpuErrors=new List<string>(); var memoryErrors=new List<string>();
            var diskErrors=new List<string>(); var pagingErrors=new List<string>(); var processErrors=new List<string>();
            int skippedProcesses=0,validCpu=0;
            bool capped=false;
            var beforeProcesses=Processes(token,ref skippedProcesses,ref capped,processErrors);
            var processClock=Stopwatch.StartNew();
            if(!singleGroup) AddError(cpuErrors,"Total CPU is unavailable on multiple processor groups. Per-group readings would understate machine load.");
            using(var idle=Counter("LogicalDisk","% Idle Time",systemDrive,diskErrors))
            using(var queue=Counter("LogicalDisk","Avg. Disk Queue Length",systemDrive,diskErrors))
            using(var paging=Counter("Memory","Pages/sec","",pagingErrors)) {
                bool cpuAvailable=GetSystemTimes(out long idle0,out long kernel0,out long user0);
                if(!cpuAvailable) AddError(cpuErrors,LastError());
                var clock=Stopwatch.StartNew();
                for(int index=0;index<requested;index++) {
                    Program.Progress("Sampling resources ("+(index+1)+" of "+requested+" seconds)");
                    if(token.WaitHandle.WaitOne(1000)) break;
                    string at=Program.Now();
                    bool ok=GetSystemTimes(out long i,out long k,out long u);
                    if(!ok) AddError(cpuErrors,LastError());
                    double? cpu=singleGroup && cpuAvailable && ok ? CpuPercent(i-idle0,(k-kernel0)+(u-user0)) : null;
                    if(cpu.HasValue) validCpu++;
                    else if(singleGroup && cpuAvailable && ok) AddError(cpuErrors,"Invalid system CPU interval.");
                    cpuSamples.Add(Program.Obj("at",at,"percent",cpu.HasValue ? (double?)Math.Round(cpu.Value,2) : null));
                    cpuAvailable=ok; idle0=i; kernel0=k; user0=u;
                    double? diskIdle=Value(idle,diskErrors), diskQueue=Value(queue,diskErrors), pages=Value(paging,pagingErrors);
                    if(diskIdle>100) AddError(diskErrors,"Invalid disk idle time.");
                    double? busy=diskIdle<=100 ? (double?)Math.Round(100-diskIdle.Value,2) : null;
                    diskSamples.Add(Program.Obj("at",at,"busyPercent",busy,"queueLength",diskQueue));
                    if(pages.HasValue) pagingSamples.Add(pages.Value);
                    memorySamples.Add(ReadMemory(at,pages,memoryErrors));
                }
                result["sampledMs"]=clock.ElapsedMilliseconds;
            }
            var afterProcesses=Processes(token,ref skippedProcesses,ref capped,processErrors);
            double elapsed=processClock.Elapsed.TotalMilliseconds;
            var old=beforeProcesses.ToDictionary(p=>p.pid);
            // Matching creation time excludes PID reuse between these two snapshots.
            var matched=afterProcesses.Where(p=>old.ContainsKey(p.pid) && old[p.pid].start==p.start && p.cpu>=old[p.pid].cpu).ToArray();
            double Percent(ProcessReading process) => Math.Round(ProcessPercent(process.cpu-old[process.pid].cpu,elapsed,logicalProcessors).Value,2);
            var topCpu=matched.OrderByDescending(Percent).Take(5).Select(p=>Program.Obj("name",p.name,"pid",p.pid,"percent",Percent(p))).ToArray();
            var topMemory=afterProcesses.OrderByDescending(p=>p.working).Take(5).Select(p=>Program.Obj("name",p.name,"pid",p.pid,"workingSetBytes",p.working)).ToArray();
            var changes=matched.OrderByDescending(p=>Math.Abs(p.working-old[p.pid].working)).Take(5)
                .Select(p=>Program.Obj("name",p.name,"pid",p.pid,"beforeBytes",old[p.pid].working,"afterBytes",p.working,
                    "deltaBytes",p.working-old[p.pid].working,"percent",Percent(p))).ToArray();
            result["cpu"]=Program.Obj("available",singleGroup && validCpu>=3,"samples",cpuSamples,"topProcesses",topCpu,
                "skippedProcesses",skippedProcesses,"matchedProcesses",matched.Length,"processCapped",capped,"processErrors",processErrors,
                "elapsedMs",Math.Round(elapsed),"logicalProcessors",logicalProcessors,"errors",cpuErrors,"error",cpuErrors.FirstOrDefault(),
                "source","GetSystemTimes on single-group systems. Process CPU-time deltas are normalized across active logical processors.");
            var latest=memorySamples.LastOrDefault();
            result["memory"]=Program.Obj("available",latest?["totalBytes"]!=null,"totalBytes",latest?["totalBytes"],
                "availableBytes",latest?["availableBytes"],"committedBytes",latest?["committedBytes"],"commitLimitBytes",latest?["commitLimitBytes"],
                "samples",memorySamples,"topProcesses",topMemory,"processChanges",changes,
                "pagesPerSecond",pagingSamples.Count>0 ? (double?)pagingSamples.Average() : null,"pagingSampleCount",pagingSamples.Count,
                "errors",memoryErrors,"pagingErrors",pagingErrors,
                "source","GlobalMemoryStatusEx, K32GetPerformanceInfo and Memory Pages/sec. Working sets can include shared pages.");
            var storage=(Dictionary<string,object>)Read(delegate { var drive=new DriveInfo(systemDrive); return Program.Obj("available",true,"drive",systemDrive,"totalBytes",drive.TotalSize,"freeBytes",drive.AvailableFreeSpace,"source","DriveInfo capacity; LogicalDisk idle-time and queue counters when available"); });
            storage["activitySamples"]=diskSamples;
            storage["activityErrors"]=diskErrors;
            result["storage"]=storage;
            result["uptime"]=Read(delegate { double seconds=GetTickCount64()/1000.0; return Program.Obj("available",true,"seconds",seconds,"lastBootTime",DateTime.UtcNow.AddSeconds(-seconds).ToString("o"),"source","Windows kernel uptime; Fast Startup can preserve the kernel session"); });
            if(!token.IsCancellationRequested) {
                Program.Progress("Checking restart indicators and startup entries");
                result["restart"]=Read(Restart);
                if(!token.IsCancellationRequested) result["startup"]=Read(Startup);
            }
            if(!token.IsCancellationRequested) {
                Program.Progress("Reading supported storage health and recent update outcomes");
                result["health"]=Read(delegate {
                    var errors=new List<string>();
                    var disks=Query("root\\Microsoft\\Windows\\Storage","SELECT FriendlyName, HealthStatus, OperationalStatus FROM MSFT_PhysicalDisk",errors);
                    return Program.Obj("available",true,"disks",disks,"capped",disks.Count==64,"errors",errors,"source","Windows MSFT_PhysicalDisk; no inferred SMART percentage");
                });
                if(!token.IsCancellationRequested) result["updates"]=Read(Updates);
            }
            if(!token.IsCancellationRequested) {
                Program.Progress("Estimating eligible current-user temporary files");
                var temp=(Dictionary<string,object>)Read(delegate { return SafeTemp.Preview(token); });
                // A performance scan retains totals only. A fresh reviewed manifest is required to clean.
                if(temp.ContainsKey("files")) {temp["candidateCount"]=((List<Candidate>)temp["files"]).Count;temp.Remove("files");} result["temp"]=temp;
            }
            var device=Program.Obj("name",Environment.MachineName,"os","Windows","version",Environment.OSVersion.VersionString,"username",Environment.UserName);
            if(!token.IsCancellationRequested) try {var rows=Query("root\\cimv2","SELECT Caption, Version, BuildNumber FROM Win32_OperatingSystem");if(rows.Count>0){device["os"]=rows[0]["Caption"];device["version"]=rows[0]["Version"];device["build"]=rows[0]["BuildNumber"];}}catch(Exception ex){device["error"]=Program.Error(ex);}
            result["device"]=device;
            foreach(string key in new[]{"restart","startup","health","updates","temp"}) if(!result.ContainsKey(key)) result[key]=Program.Obj("available",false,"error","Collection cancelled before this source.");
            result["collectedAt"]=Program.Now(); result["cancelled"]=token.IsCancellationRequested;
            result["conditions"]=new[]{"Bounded observation includes collector overhead. Sample times may vary with host load.","AC/battery state, workload, power plan and background tasks may differ between runs."};
            return result;
        }
        private static object Restart() {
            var indicators=new List<string>(); var errors=new List<string>(); bool detected=false;
            using(var machine=RegistryKey.OpenBaseKey(RegistryHive.LocalMachine,RegistryView.Registry64)) {
                foreach(string key in new[]{@"SOFTWARE\Microsoft\Windows\CurrentVersion\Component Based Servicing\RebootPending",@"SOFTWARE\Microsoft\Windows\CurrentVersion\WindowsUpdate\Auto Update\RebootRequired"}) {
                    try { using(var value=machine.OpenSubKey(key,false)) if(value!=null) { indicators.Add(key.Contains("Component Based") ? "Component servicing reports a pending reboot" : "Windows Update reports a pending reboot"); detected=true; } }
                    catch(Exception ex) { errors.Add("Servicing restart indicator: " + Program.Error(ex)); }
                }
                try { using(var session=machine.OpenSubKey(@"SYSTEM\CurrentControlSet\Control\Session Manager",false)) { var values=session==null ? null : session.GetValue("PendingFileRenameOperations") as string[]; if(values!=null && values.Any(s=>!String.IsNullOrWhiteSpace(s))) indicators.Add("Pending file rename operations (supporting context only)"); } }
                catch(Exception ex) { errors.Add("Pending file operations: " + Program.Error(ex)); }
            }
            return Program.Obj("available",true,"state",detected ? "detected" : indicators.Count>0 ? "possible" : errors.Count>0 ? "unavailable" : "not-detected","indicators",indicators,"errors",errors);
        }
        private static object Startup() {
            var entries=new List<object>(); var errors=new List<string>(); bool capped=false;
            foreach(var hive in new[]{RegistryHive.CurrentUser,RegistryHive.LocalMachine}) foreach(var view in new[]{RegistryView.Registry64,RegistryView.Registry32}) {
                try {
                    using(var baseKey=RegistryKey.OpenBaseKey(hive,view)) using(var run=baseKey.OpenSubKey(@"SOFTWARE\Microsoft\Windows\CurrentVersion\Run",false)) {
                        if(run==null) continue;
                        var names=run.GetValueNames();
                        if(names.Length>100) capped=true;
                        foreach(string name in names.Take(100)) {
                            string state="Not reported";
                            try {
                                using(var approved=baseKey.OpenSubKey(@"SOFTWARE\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run",false)) {
                                    var data=approved==null ? null : approved.GetValue(name) as byte[];
                                    if(data!=null && data.Length>=1 && (data[0]==2 || data[0]==3)) state=data[0]==2 ? "Enabled" : "Disabled";
                                }
                            } catch(Exception ex) {
                                string message=hive+" "+view+" approval state: "+Program.Error(ex);
                                if(!errors.Contains(message)) errors.Add(message);
                            }
                            entries.Add(Program.Obj("name",name,"source",hive+" Run ("+view+")","state",state,"impact","Not exposed by this source"));
                        }
                    }
                } catch(Exception ex) { errors.Add(hive+" "+view+" startup entries: "+Program.Error(ex)); }
            }
            foreach(var location in new[]{Environment.SpecialFolder.Startup,Environment.SpecialFolder.CommonStartup}) try {
                string folder=Environment.GetFolderPath(location,Environment.SpecialFolderOption.DoNotVerify);
                if(string.IsNullOrEmpty(folder)) { errors.Add(location+" folder unavailable."); continue; }
                int count=0;
                foreach(string file in Directory.EnumerateFiles(folder)) {
                    if(++count>100) { capped=true; break; }
                    if((File.GetAttributes(file)&FileAttributes.ReparsePoint)==0) entries.Add(Program.Obj("name",Path.GetFileNameWithoutExtension(file),"source",location==Environment.SpecialFolder.Startup ? "Current-user Startup folder" : "Shared Startup folder","state","Not reported","impact","Not exposed by this source"));
                }
            } catch(Exception ex) { errors.Add(location+" folder: "+Program.Error(ex)); }
            return Program.Obj("available",entries.Count>0 || errors.Count==0,"entries",entries,"errors",errors,"capped",capped,"source","Run keys (32/64-bit) and Startup folders; no commands, shortcut targets, or user documents read");
        }
        private static object Updates() {
            var events=new List<object>(); var query=new EventLogQuery("System",PathType.LogName,"*[System[Provider[@Name='Microsoft-Windows-WindowsUpdateClient'] and (EventID=19 or EventID=20 or EventID=21) and TimeCreated[timediff(@SystemTime) <= 604800000]]]"); query.ReverseDirection=true;
            var errors=new List<string>();
            try {
                using(var reader=new EventLogReader(query)) for(int index=0;index<50;index++) using(var record=reader.ReadEvent()) {
                    if(record==null) break;
                    var xml=new XmlDocument(); xml.XmlResolver=null; xml.LoadXml(record.ToXml());
                    string title="",code="";
                    foreach(XmlNode node in xml.SelectNodes("//*[local-name()='EventData']/*[local-name()='Data']")) {
                        string name=node.Attributes["Name"]==null ? "" : node.Attributes["Name"].Value;
                        if(name=="updateTitle") title=node.InnerText.Substring(0,Math.Min(300,node.InnerText.Length));
                        if(name=="errorCode") code=node.InnerText.Substring(0,Math.Min(40,node.InnerText.Length));
                    }
                    events.Add(Program.Obj("eventId",record.Id,"at",record.TimeCreated.HasValue ? record.TimeCreated.Value.ToUniversalTime().ToString("o") : null,"title",title,"errorCode",code));
                }
            } catch(Exception ex) when(events.Count>0) { errors.Add(Program.Error(ex)); }
            return Program.Obj("available",true,"events",events,"days",7,"errors",errors,"capped",events.Count==50,"source","WindowsUpdateClient System outcomes; historical failures and successes are separate");
        }
    }
}
