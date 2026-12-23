using System;
using System.Runtime.InteropServices;

namespace Michiamp
{
    /// <summary>
    /// The few Windows Runtime calls Michiamp makes (share window, start with Windows of the Store version), asked to
    /// Windows directly. The .NET library for them would add 25 MB to the app. Each interface lists its methods in the
    /// order of Windows' own definition; those with "_" are only there to keep the place.
    /// </summary>
    internal static class WinRt
    {
        [DllImport("combase.dll", CharSet = CharSet.Unicode, PreserveSig = false)]
        private static extern void WindowsCreateString(string s, int length, out IntPtr h);
        [DllImport("combase.dll")]
        private static extern int WindowsDeleteString(IntPtr h);
        [DllImport("combase.dll", PreserveSig = false)]
        private static extern void RoGetActivationFactory(IntPtr name, ref Guid iid, out IntPtr factory);

        /// <summary>Runs something that needs a Windows string (HSTRING), and frees it afterwards.</summary>
        public static void WithString(string s, Action<IntPtr> use)
        {
            IntPtr h;
            s = s ?? "";
            WindowsCreateString(s, s.Length, out h);
            try { use(h); } finally { WindowsDeleteString(h); }
        }

        /// <summary>Static members of a Windows class.</summary>
        public static T Statics<T>(string name) where T : class
        {
            IntPtr p = IntPtr.Zero;
            Guid iid = typeof(T).GUID;
            WithString(name, h => RoGetActivationFactory(h, ref iid, out p));
            return Take<T>(p);
        }

        /// <summary>Object from a pointer that Windows handed over (its reference is released here).</summary>
        public static T Take<T>(IntPtr p) where T : class
        {
            if (p == IntPtr.Zero) return null;
            try { return (T)Marshal.GetObjectForIUnknown(p); } finally { Marshal.Release(p); }
        }

        // ---- Asynchronous answers
        [ComImport, Guid("00000036-0000-0000-C000-000000000046"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
        private interface IAsyncInfo
        {
            void _1(); void _2(); void _3();
            uint Id();
            int Status();        // 0 started, 1 completed, 2 canceled, 3 error
        }

        [UnmanagedFunctionPointer(CallingConvention.StdCall)]
        private delegate int GetResults(IntPtr self, out IntPtr result);

        /// <summary>Waits for an operation (up to 5 s) and returns its result: a pointer or a number. Not for the window's thread.</summary>
        public static IntPtr Wait(IntPtr operation)
        {
            try
            {
                var info = (IAsyncInfo)Marshal.GetObjectForIUnknown(operation);
                for (int i = 0; info.Status() == 0; i++)
                {
                    if (i > 500) throw new TimeoutException();
                    System.Threading.Thread.Sleep(10);
                }
                if (info.Status() != 1) throw new InvalidOperationException();
                // IAsyncOperation<T>: put_Completed, get_Completed, GetResults, after the 6 methods every Windows object has.
                // Called through its table because its id is different for each T.
                IntPtr table = Marshal.ReadIntPtr(operation), result;
                var get = (GetResults)Marshal.GetDelegateForFunctionPointer(Marshal.ReadIntPtr(table, 8 * IntPtr.Size), typeof(GetResults));
                Marshal.ThrowExceptionForHR(get(operation, out result));
                return result;
            }
            finally { Marshal.Release(operation); }
        }
    }
}
