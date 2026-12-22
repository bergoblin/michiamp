using System;
using System.Runtime.InteropServices;
using System.Windows.Forms;
using Windows.ApplicationModel.DataTransfer;

namespace Michiamp
{
    /// <summary>The share window of Windows (nearby devices, mail, WhatsApp and every app that accepts links).</summary>
    internal sealed class ShareWindow
    {
        // Desktop apps ask for it by window, through this interface (shobjidl_core.h)
        [ComImport, Guid("3A3DCD6C-3EAB-43DC-BCDE-45671CE800C8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
        private interface IDataTransferManagerInterop
        {
            IntPtr GetForWindow([In] IntPtr appWindow, [In] ref Guid riid);
            void ShowShareUIForWindow(IntPtr appWindow);
        }

        private readonly Form _owner;
        private DataTransferManager _manager;
        private IntPtr _window;
        private string _link = "", _title = "";

        public ShareWindow(Form owner) { _owner = owner; }

        /// <summary>Shows it for a link. False if this Windows cannot.</summary>
        public bool Show(string link, string title)
        {
            _link = link;
            _title = string.IsNullOrWhiteSpace(title) ? "Michiamp" : title;
            try
            {
                var interop = DataTransferManager.As<IDataTransferManagerInterop>();
                IntPtr window = _owner.Handle;
                if (_manager == null || _window != window)   // the first time, or if Windows Forms created the window again
                {
                    var iid = new Guid("a5caee9b-8708-49d1-8d36-67d25a8da00c");
                    _manager = WinRT.MarshalInterface<DataTransferManager>.FromAbi(interop.GetForWindow(window, ref iid));
                    _manager.DataRequested += OnDataRequested;
                    _window = window;
                }
                interop.ShowShareUIForWindow(window);
                return true;
            }
            catch { return false; }
        }

        private void OnDataRequested(DataTransferManager sender, DataRequestedEventArgs e)
        {
            DataPackage data = e.Request.Data;
            data.Properties.Title = _title;
            data.SetWebLink(new Uri(_link));
            data.SetText(_title + "\n" + _link);   // for apps that only take text
        }
    }
}
