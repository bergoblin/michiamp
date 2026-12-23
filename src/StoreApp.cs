using System;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading.Tasks;

namespace Michiamp
{
    /// <summary>
    /// What changes when Michiamp comes from the Microsoft Store (an MSIX package): where its data lives and how it
    /// starts with Windows.
    /// </summary>
    internal static class StoreApp
    {
        private const string StartupId = "MichiampStartup";   // same id as in store\AppxManifest.xml

        [DllImport("kernel32.dll", CharSet = CharSet.Unicode)]
        private static extern int GetCurrentPackageFamilyName(ref int length, StringBuilder name);

        // Empty in the versions that are not a package (Windows answers 15700)
        private static readonly string Family = ReadFamily();

        public static bool IsPackaged { get { return Family.Length > 0; } }

        private static string ReadFamily()
        {
            try
            {
                int n = 256;
                var b = new StringBuilder(n);
                return GetCurrentPackageFamilyName(ref n, b) == 0 ? b.ToString() : "";
            }
            catch { return ""; }
        }

        /// <summary>
        /// Roaming or local data folder. Windows redirects %APPDATA% for Store apps, so Explorer would not find the themes
        /// folder there: use the real path inside the package's data, which Windows also deletes on uninstall.
        /// </summary>
        public static string DataFolder(bool roaming)
        {
            string local = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
            return Path.Combine(IsPackaged ? Path.Combine(local, "Packages", Family, "LocalCache", roaming ? "Roaming" : "Local")
                : roaming ? Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData) : local, "Michiamp");
        }

        /// <summary>First start of the Store version: copies the settings, lists and themes of the installed version, if any.</summary>
        public static void BringSettings()
        {
            if (!IsPackaged) return;
            try
            {
                string to = DataFolder(true);
                string from = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData), "Michiamp");
                if (Directory.Exists(to) || !Directory.Exists(from)) return;
                foreach (string sub in new[] { "", "themes" })
                {
                    if (!Directory.Exists(Path.Combine(from, sub))) continue;
                    Directory.CreateDirectory(Path.Combine(to, sub));
                    foreach (string f in Directory.GetFiles(Path.Combine(from, sub)))
                        File.Copy(f, Path.Combine(to, sub, Path.GetFileName(f)), false);
                }
            }
            catch { }
        }

        /// <summary>True when Windows started the Store version at sign-in: it opens hidden in the tray.</summary>
        public static bool StartedByWindows()
        {
            const int StartupTaskKind = 1020;
            if (!IsPackaged) return false;
            try
            {
                var e = WinRt.Take<IActivatedEventArgs>(WinRt.Statics<IAppInstanceStatics>("Windows.ApplicationModel.AppInstance").GetActivatedEventArgs());
                return e != null && e.Kind() == StartupTaskKind;
            }
            catch { return false; }
        }

        /// <summary>Start with Windows. If the user turned it off in Task Manager, only they can turn it on again there.</summary>
        public static bool AutoStart
        {
            get { try { int s = Startup(null); return s == 2 || s == 4; } catch { return false; } }   // enabled, or enabled by policy
            set { try { Startup(value); } catch { } }
        }

        // Outside the window's thread, so waiting for the answer can never block it for good
        private static int Startup(bool? on)
        {
            return Task.Run(() =>
            {
                IntPtr find = IntPtr.Zero;
                var statics = WinRt.Statics<IStartupTaskStatics>("Windows.ApplicationModel.StartupTask");
                WinRt.WithString(StartupId, h => find = statics.GetAsync(h));
                var task = WinRt.Take<IStartupTask>(WinRt.Wait(find));
                if (on == true) return (int)WinRt.Wait(task.RequestEnableAsync()).ToInt64();
                if (on == false) task.Disable();
                return task.State();
            }).GetAwaiter().GetResult();
        }

        [ComImport, Guid("EE5B60BD-A148-41A7-B26E-E8B88A1E62F8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
        private interface IStartupTaskStatics { void _1(); void _2(); void _3(); void _GetForCurrentPackageAsync(); IntPtr GetAsync(IntPtr id); }

        [ComImport, Guid("F75C23C8-B5F2-4F6C-88DD-36CB1D599D17"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
        private interface IStartupTask { void _1(); void _2(); void _3(); IntPtr RequestEnableAsync(); void Disable(); int State(); }

        [ComImport, Guid("9D11E77F-9EA6-47AF-A6EC-46784C5BA254"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
        private interface IAppInstanceStatics { void _1(); void _2(); void _3(); void _RecommendedInstance(); IntPtr GetActivatedEventArgs(); }

        [ComImport, Guid("CF651713-CD08-4FD8-B697-A281B6544E2E"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
        private interface IActivatedEventArgs { void _1(); void _2(); void _3(); int Kind(); }
    }
}
