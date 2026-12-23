using System;
using System.Threading;
using System.Windows.Forms;

namespace Michiamp
{
    internal static class Program
    {
        private const string MutexName = "Local\\Michiamp.SingleInstance";
        private const string ShowEventName = "Local\\Michiamp.ShowWindow";

        [STAThread]
        private static void Main(string[] args)
        {
            bool createdNew;
            using (var mutex = new Mutex(true, MutexName, out createdNew))
            {
                if (!createdNew)
                {
                    // Another instance is already running: ask it to show itself and exit.
                    try
                    {
                        using (var ev = EventWaitHandle.OpenExisting(ShowEventName))
                            ev.Set();
                    }
                    catch { }
                    return;
                }

                bool startHidden = Array.Exists(args, a => string.Equals(a, "--tray", StringComparison.OrdinalIgnoreCase)) || StoreApp.StartedByWindows();
                StoreApp.BringSettings();

#if !MONO_CHECK
                Application.SetHighDpiMode(HighDpiMode.PerMonitorV2);
#endif
                Application.EnableVisualStyles();
                Application.SetCompatibleTextRenderingDefault(false);

                var form = new MainForm(startHidden, args);

                using (var showEvent = new EventWaitHandle(false, EventResetMode.AutoReset, ShowEventName))
                {
                    RegisteredWaitHandle reg = ThreadPool.RegisterWaitForSingleObject(showEvent, (s, timedOut) =>
                    {
                        try
                        {
                            if (form.IsHandleCreated)
                                form.BeginInvoke(new Action(form.ShowFromTray));
                        }
                        catch { }
                    }, null, Timeout.Infinite, false);

                    Application.Run(form);
                    reg.Unregister(null);
                }
                GC.KeepAlive(mutex);
            }
        }
    }
}
