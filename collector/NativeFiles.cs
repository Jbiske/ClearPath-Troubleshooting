using System;
using System.Collections.Generic;
using System.ComponentModel;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Security.Principal;
using Microsoft.Win32.SafeHandles;

namespace EventTrail.Native {
    internal static class NativeFiles {
        internal const uint Reparse = 0x400, DirectoryAttribute = 0x10;
        [StructLayout(LayoutKind.Sequential)] internal struct FileInfo {
            public uint Attributes; public System.Runtime.InteropServices.ComTypes.FILETIME Creation, Access, Write;
            public uint Volume, SizeHigh, SizeLow, Links, IndexHigh, IndexLow;
            public long Length { get { return ((long)SizeHigh << 32) | SizeLow; } }
            public string Identity { get { return Volume.ToString("X8") + IndexHigh.ToString("X8") + IndexLow.ToString("X8"); } }
            public long WriteTicks { get { return DateTime.FromFileTimeUtc(((long)Write.dwHighDateTime << 32) | (uint)Write.dwLowDateTime).Ticks; } }
            public long CreationTicks { get { return DateTime.FromFileTimeUtc(((long)Creation.dwHighDateTime << 32) | (uint)Creation.dwLowDateTime).Ticks; } }
            public long AccessTicks { get { return DateTime.FromFileTimeUtc(((long)Access.dwHighDateTime << 32) | (uint)Access.dwLowDateTime).Ticks; } }
        }
        [StructLayout(LayoutKind.Sequential)] private struct Disposition { [MarshalAs(UnmanagedType.Bool)] public bool Delete; }
        [StructLayout(LayoutKind.Sequential)] private struct GenericMapping { public uint Read,Write,Execute,All; }
        [DllImport("kernel32.dll", CharSet=CharSet.Unicode, SetLastError=true)] private static extern SafeFileHandle CreateFile(string name, uint access, uint share, IntPtr security, uint creation, uint flags, IntPtr template);
        [DllImport("kernel32.dll", SetLastError=true)] private static extern bool GetFileInformationByHandle(SafeFileHandle file, out FileInfo info);
        [DllImport("kernel32.dll", CharSet=CharSet.Unicode, SetLastError=true)] private static extern uint GetFinalPathNameByHandle(SafeFileHandle file, StringBuilder path, uint count, uint flags);
        [DllImport("kernel32.dll", SetLastError=true)] private static extern bool SetFileInformationByHandle(SafeFileHandle file, int kind, ref Disposition info, uint size);
        [DllImport("kernel32.dll", CharSet=CharSet.Unicode, SetLastError=true)] private static extern bool GetDiskFreeSpaceEx(string root, out ulong available, out ulong total, out ulong free);
        [DllImport("advapi32.dll",SetLastError=true)] private static extern uint GetSecurityInfo(SafeFileHandle file,int type,uint information,out IntPtr owner,out IntPtr group,out IntPtr dacl,out IntPtr sacl,out IntPtr descriptor);
        [DllImport("advapi32.dll",SetLastError=true)] private static extern bool DuplicateToken(IntPtr existing,int level,out SafeAccessTokenHandle token);
        [DllImport("advapi32.dll",SetLastError=true)] private static extern bool AccessCheck(IntPtr descriptor,SafeAccessTokenHandle token,uint desired,ref GenericMapping mapping,IntPtr privileges,ref uint length,out uint granted,[MarshalAs(UnmanagedType.Bool)] out bool allowed);
        [DllImport("kernel32.dll")] private static extern IntPtr LocalFree(IntPtr memory);
        internal static SafeFileHandle Open(string path, bool directory) {
            // Metadata + DELETE permission checks do not read data or renew last-access time.
            // No deletion is requested until Delete() is explicitly called after confirmation.
            var handle = CreateFile(path, directory ? 0x80u : 0x30080u, directory ? 3u : 0u, IntPtr.Zero, 3, 0x200000u | (directory ? 0x2000000u : 0u), IntPtr.Zero);
            if (handle.IsInvalid) { int code=Marshal.GetLastWin32Error(); handle.Dispose(); throw new Win32Exception(code); }
            try {
                var info=Info(handle);
                if ((info.Attributes & Reparse) != 0 || ((info.Attributes & DirectoryAttribute) != 0) != directory) throw new IOException("Reparse points and mismatched file types are excluded.");
                var final=new StringBuilder(32768);
                if (GetFinalPathNameByHandle(handle, final, (uint)final.Capacity, 0) == 0) throw new Win32Exception(Marshal.GetLastWin32Error());
                string actual=final.ToString(); if (actual.StartsWith("\\\\?\\")) actual=actual.Substring(4);
                if (!String.Equals(actual.TrimEnd('\\'), Path.GetFullPath(path).TrimEnd('\\'), StringComparison.OrdinalIgnoreCase)) throw new IOException("The opened file resolves to another location.");
                return handle;
            } catch { handle.Dispose(); throw; }
        }
        internal static FileInfo Info(SafeFileHandle handle) { FileInfo info; if (!GetFileInformationByHandle(handle,out info)) throw new Win32Exception(Marshal.GetLastWin32Error()); return info; }
        internal static bool CanReadAndDelete(SafeFileHandle handle) {
            IntPtr owner,group,dacl,sacl,descriptor;
            uint error=GetSecurityInfo(handle,1,7,out owner,out group,out dacl,out sacl,out descriptor);
            if(error!=0)throw new Win32Exception((int)error);
            try {
                using(var identity=WindowsIdentity.GetCurrent()) {
                    SafeAccessTokenHandle token;
                    if(!DuplicateToken(identity.Token,2,out token))throw new Win32Exception(Marshal.GetLastWin32Error());
                    using(token) {
                        var mapping=new GenericMapping{Read=0x120089,Write=0x120116,Execute=0x1200a0,All=0x1f01ff};
                        uint length=1024,granted;bool allowed;IntPtr privileges=Marshal.AllocHGlobal((int)length);
                        try { if(!AccessCheck(descriptor,token,0x10001,ref mapping,privileges,ref length,out granted,out allowed))throw new Win32Exception(Marshal.GetLastWin32Error());return allowed; }
                        finally {Marshal.FreeHGlobal(privileges);}
                    }
                }
            } finally {LocalFree(descriptor);}
        }
        internal static void Delete(SafeFileHandle handle) { var info=new Disposition { Delete=true }; if (!SetFileInformationByHandle(handle,4,ref info,4)) throw new Win32Exception(Marshal.GetLastWin32Error()); }
        internal static long? FreeBytes(string root) { ulong a,t,f; return GetDiskFreeSpaceEx(root,out a,out t,out f) ? (long?)Math.Min(a,(ulong)long.MaxValue) : null; }
        // Holding every ancestor without FILE_SHARE_DELETE prevents junction/rename swaps.
        internal sealed class DirectoryLease : IDisposable {
            private readonly List<SafeFileHandle> handles = new List<SafeFileHandle>();
            internal DirectoryLease(string directory) {
                try {
                    string full=Path.GetFullPath(directory), current=Path.GetPathRoot(full);
                    handles.Add(Open(current,true));
                    foreach (string part in full.Substring(current.Length).Split(new[]{'\\'},StringSplitOptions.RemoveEmptyEntries)) {
                        current=Path.Combine(current,part); handles.Add(Open(current,true));
                    }
                } catch { Dispose(); throw; }
            }
            public void Dispose() { for(int i=handles.Count-1;i>=0;i--) handles[i].Dispose(); handles.Clear(); }
        }
    }
}
