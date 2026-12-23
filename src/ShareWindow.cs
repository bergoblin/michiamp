using System;
using System.Runtime.InteropServices;
using System.Windows.Forms;

namespace Michiamp
{
    /// <summary>The share window of Windows (nearby devices, mail, WhatsApp and every app that accepts links).</summary>
    internal sealed class ShareWindow
    {
        // Desktop apps ask for it by window, through this interface (shobjidl_core.h)
        [ComImport, Guid("3A3DCD6C-3EAB-43DC-BCDE-45671CE800C8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
        private interface IDataTransferManagerInterop
        {
            IntPtr GetForWindow(IntPtr appWindow, ref Guid riid);
            void ShowShareUIForWindow(IntPtr appWindow);
        }

        [ComImport, Guid("A5CAEE9B-8708-49D1-8D36-67D25A8DA00C"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
        private interface IDataTransferManager
        {
            void _1(); void _2(); void _3();
            long AddDataRequested([MarshalAs(UnmanagedType.Interface)] IDataRequestedHandler handler);
        }

        // TypedEventHandler<DataTransferManager, DataRequestedEventArgs>
        [ComImport, Guid("EC6F9CC8-46D0-5E0E-B4D2-7D7773AE37A0"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
        private interface IDataRequestedHandler
        {
            [PreserveSig] int Invoke(IntPtr sender, IntPtr args);
        }

        [ComImport, Guid("CB8BA807-6AC5-43C9-8AC5-9BA232163182"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
        private interface IDataRequestedEventArgs { void _1(); void _2(); void _3(); IntPtr Request(); }

        [ComImport, Guid("4341AE3B-FC12-4E53-8C02-AC714C415A27"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
        private interface IDataRequest { void _1(); void _2(); void _3(); IntPtr Data(); }

        [ComImport, Guid("61EBF5C7-EFEA-4346-9554-981D7E198FFE"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
        private interface IDataPackage
        {
            void _1(); void _2(); void _3();
            void _GetView();
            IntPtr Properties();
            void _RequestedOperation(); void _SetRequestedOperation();
            void _OperationCompleted(); void _RemoveOperationCompleted();
            void _Destroyed(); void _RemoveDestroyed();
            void _SetData(); void _SetDataProvider();
            void SetText(IntPtr text);
        }

        [ComImport, Guid("041C1FE9-2409-45E1-A538-4C53EEEE04A7"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
        private interface IDataPackage2 { void _1(); void _2(); void _3(); void _SetApplicationLink(); void SetWebLink(IntPtr uri); }

        [ComImport, Guid("CD1C93EB-4C4C-443A-A8D3-F5C241E91689"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
        private interface IDataPackagePropertySet { void _1(); void _2(); void _3(); void _Title(); void SetTitle(IntPtr title); }

        [ComImport, Guid("44A9796F-723E-4FDF-A218-033E75B0C084"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
        private interface IUriFactory { void _1(); void _2(); void _3(); IntPtr CreateUri(IntPtr uri); }

        [ComVisible(true), ClassInterface(ClassInterfaceType.None)]
        private sealed class Handler : IDataRequestedHandler
        {
            private readonly ShareWindow _share;
            public Handler(ShareWindow share) { _share = share; }
            public int Invoke(IntPtr sender, IntPtr args)
            {
                try { _share.Fill(args); return 0; } catch (Exception ex) { return Marshal.GetHRForException(ex); }
            }
        }

        private readonly Form _owner;
        private readonly Handler _handler;
        private IDataTransferManager _manager;
        private IntPtr _window;
        private string _link = "", _title = "";

        public ShareWindow(Form owner) { _owner = owner; _handler = new Handler(this); }

        /// <summary>Shows it for a link. False if this Windows cannot.</summary>
        public bool Show(string link, string title)
        {
            _link = link;
            _title = string.IsNullOrWhiteSpace(title) ? "Michiamp" : title;
            try
            {
                var interop = WinRt.Statics<IDataTransferManagerInterop>("Windows.ApplicationModel.DataTransfer.DataTransferManager");
                IntPtr window = _owner.Handle;
                if (_manager == null || _window != window)   // the first time, or if Windows Forms created the window again
                {
                    Guid iid = typeof(IDataTransferManager).GUID;
                    var manager = WinRt.Take<IDataTransferManager>(interop.GetForWindow(window, ref iid));
                    manager.AddDataRequested(_handler);
                    _manager = manager;
                    _window = window;
                }
                interop.ShowShareUIForWindow(window);
                return true;
            }
            catch { return false; }
        }

        /// <summary>Windows asks what to share, once its window is open.</summary>
        private void Fill(IntPtr args)
        {
            var e = (IDataRequestedEventArgs)Marshal.GetObjectForIUnknown(args);
            var data = WinRt.Take<IDataPackage>(WinRt.Take<IDataRequest>(e.Request()).Data());
            var properties = WinRt.Take<IDataPackagePropertySet>(data.Properties());
            WinRt.WithString(_title, properties.SetTitle);
            WinRt.WithString(_link, h =>
            {
                IntPtr uri = WinRt.Statics<IUriFactory>("Windows.Foundation.Uri").CreateUri(h);
                try { ((IDataPackage2)data).SetWebLink(uri); } finally { Marshal.Release(uri); }
            });
            WinRt.WithString(_title + "\n" + _link, data.SetText);   // for apps that only take text
        }
    }
}
