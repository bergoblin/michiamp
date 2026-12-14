using System;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Runtime.InteropServices;
using System.Windows.Forms;

namespace Michiamp
{
    /// <summary>
    /// Windows taskbar extras: previous / play-pause / stop / next buttons under the window preview,
    /// and the song progress drawn on the taskbar button (paused = yellow).
    /// Set up again each time Windows sends "TaskbarButtonCreated" (also after Explorer restarts).
    /// </summary>
    internal sealed class Taskbar : IDisposable
    {
        public const int IdPrev = 1, IdPlay = 2, IdNext = 3, IdStop = 4;
        public static readonly int ButtonCreatedMsg = RegisterWindowMessage("TaskbarButtonCreated");

        private ITaskbarList3 _tb;
        private IntPtr _hwnd;
        private bool _ready, _playing;
        private IntPtr _icPrev, _icPlay, _icPause, _icStop, _icNext;
        private string _tipPrev = "", _tipPlay = "", _tipStop = "", _tipNext = "";
        private int _lastPct = -1, _lastState = -1;

        /// <summary>Adds the buttons to the window's taskbar button (call on "TaskbarButtonCreated").</summary>
        public void Init(IntPtr hwnd, string tipPrev, string tipPlay, string tipStop, string tipNext)
        {
            try
            {
                if (_tb == null) { _tb = (ITaskbarList3)new TaskbarListCom(); _tb.HrInit(); }
                if (_icPrev == IntPtr.Zero) MakeIcons();
                _hwnd = hwnd;
                _tipPrev = tipPrev; _tipPlay = tipPlay; _tipStop = tipStop; _tipNext = tipNext;
                _ready = _tb.ThumbBarAddButtons(hwnd, 4, Buttons()) == 0;
                _lastPct = -1; _lastState = -1;
            }
            catch { _ready = false; }
        }

        /// <summary>Refreshes the button tooltips (language change) and the play / pause icon.</summary>
        public void SetTexts(string tipPrev, string tipPlay, string tipStop, string tipNext)
        {
            if (tipPrev == _tipPrev && tipPlay == _tipPlay && tipStop == _tipStop && tipNext == _tipNext) return;
            _tipPrev = tipPrev; _tipPlay = tipPlay; _tipStop = tipStop; _tipNext = tipNext;
            Update();
        }

        public void SetPlaying(bool playing)
        {
            if (playing == _playing) return;
            _playing = playing;
            Update();
        }

        /// <summary>Song progress on the taskbar button: green while playing, yellow when paused, none without a song.</summary>
        public void SetProgress(double time, double dur, bool hasTrack)
        {
            if (!_ready) return;
            try
            {
                int state = !hasTrack || dur <= 0 ? 0 /* TBPF_NOPROGRESS */ : _playing ? 2 /* TBPF_NORMAL */ : 8 /* TBPF_PAUSED */;
                if (state != _lastState) { _tb.SetProgressState(_hwnd, state); _lastState = state; _lastPct = -1; }
                if (state == 0) return;
                int pct = (int)Math.Round(Math.Max(0, Math.Min(1, time / dur)) * 1000);
                if (pct != _lastPct) { _tb.SetProgressValue(_hwnd, (ulong)pct, 1000); _lastPct = pct; }
            }
            catch { }
        }

        private void Update()
        {
            if (!_ready) return;
            try { _tb.ThumbBarUpdateButtons(_hwnd, 4, Buttons()); } catch { }
        }

        private THUMBBUTTON[] Buttons()
        {
            const uint mask = 2 | 4 | 8;   // THB_ICON | THB_TOOLTIP | THB_FLAGS
            return new[]
            {
                new THUMBBUTTON { dwMask = mask, iId = IdPrev, hIcon = _icPrev, szTip = _tipPrev },
                new THUMBBUTTON { dwMask = mask, iId = IdPlay, hIcon = _playing ? _icPause : _icPlay, szTip = _tipPlay },
                new THUMBBUTTON { dwMask = mask, iId = IdStop, hIcon = _icStop, szTip = _tipStop },
                new THUMBBUTTON { dwMask = mask, iId = IdNext, hIcon = _icNext, szTip = _tipNext },
            };
        }

        // White glyphs with a soft dark edge, so they read on light and dark taskbars
        private void MakeIcons()
        {
            _icPrev = Glyph(g => { Bar(g, 4, 4, 2, 8); Tri(g, new[] { new PointF(13, 4), new PointF(13, 12), new PointF(6.5f, 8) }); });
            _icPlay = Glyph(g => Tri(g, new[] { new PointF(5, 3.5f), new PointF(5, 12.5f), new PointF(12.5f, 8) }));
            _icPause = Glyph(g => { Bar(g, 4.5f, 3.5f, 2.5f, 9); Bar(g, 9, 3.5f, 2.5f, 9); });
            _icStop = Glyph(g => Bar(g, 4.5f, 4.5f, 7, 7));
            _icNext = Glyph(g => { Tri(g, new[] { new PointF(3, 4), new PointF(3, 12), new PointF(9.5f, 8) }); Bar(g, 10, 4, 2, 8); });
        }
        private static void Bar(Graphics g, float x, float y, float w, float h)
        {
            using (var p = new Pen(Color.FromArgb(110, 0, 0, 0), 1.4f)) g.DrawRectangle(p, x, y, w, h);
            g.FillRectangle(Brushes.White, x, y, w, h);
        }
        private static void Tri(Graphics g, PointF[] pts)
        {
            using (var p = new Pen(Color.FromArgb(110, 0, 0, 0), 1.4f) { LineJoin = LineJoin.Round }) g.DrawPolygon(p, pts);
            g.FillPolygon(Brushes.White, pts);
        }
        private static IntPtr Glyph(Action<Graphics> draw)
        {
            int px = SystemInformation.SmallIconSize.Width;
            using (var bmp = new Bitmap(px, px))
            using (var g = Graphics.FromImage(bmp))
            {
                g.SmoothingMode = SmoothingMode.AntiAlias;
                g.ScaleTransform(px / 16f, px / 16f);
                draw(g);
                return bmp.GetHicon();
            }
        }

        public void Dispose()
        {
            foreach (var h in new[] { _icPrev, _icPlay, _icPause, _icStop, _icNext }) if (h != IntPtr.Zero) DestroyIcon(h);
            _icPrev = _icPlay = _icPause = _icStop = _icNext = IntPtr.Zero;
            if (_tb != null) { try { Marshal.ReleaseComObject(_tb); } catch { } _tb = null; }
            _ready = false;
        }

        [DllImport("user32.dll", CharSet = CharSet.Unicode)]
        private static extern int RegisterWindowMessage(string msg);
        [DllImport("user32.dll")]
        private static extern bool DestroyIcon(IntPtr hIcon);

        [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
        private struct THUMBBUTTON
        {
            public uint dwMask;
            public uint iId;
            public uint iBitmap;
            public IntPtr hIcon;
            [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 260)] public string szTip;
            public uint dwFlags;
        }

        [ComImport, Guid("ea1afb91-9e28-4b86-90e9-9e9f8a5eefaf"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
        private interface ITaskbarList3
        {
            void HrInit();
            void AddTab(IntPtr hwnd);
            void DeleteTab(IntPtr hwnd);
            void ActivateTab(IntPtr hwnd);
            void SetActiveAlt(IntPtr hwnd);
            void MarkFullscreenWindow(IntPtr hwnd, [MarshalAs(UnmanagedType.Bool)] bool fullscreen);
            void SetProgressValue(IntPtr hwnd, ulong completed, ulong total);
            void SetProgressState(IntPtr hwnd, int flags);
            void RegisterTab(IntPtr hwndTab, IntPtr hwndMdi);
            void UnregisterTab(IntPtr hwndTab);
            void SetTabOrder(IntPtr hwndTab, IntPtr hwndInsertBefore);
            void SetTabActive(IntPtr hwndTab, IntPtr hwndMdi, uint reserved);
            [PreserveSig] int ThumbBarAddButtons(IntPtr hwnd, uint count, [MarshalAs(UnmanagedType.LPArray)] THUMBBUTTON[] buttons);
            [PreserveSig] int ThumbBarUpdateButtons(IntPtr hwnd, uint count, [MarshalAs(UnmanagedType.LPArray)] THUMBBUTTON[] buttons);
            void ThumbBarSetImageList(IntPtr hwnd, IntPtr himl);
            void SetOverlayIcon(IntPtr hwnd, IntPtr icon, [MarshalAs(UnmanagedType.LPWStr)] string description);
            void SetThumbnailTooltip(IntPtr hwnd, [MarshalAs(UnmanagedType.LPWStr)] string tip);
            void SetThumbnailClip(IntPtr hwnd, IntPtr clip);
        }

        [ComImport, Guid("56FDF344-FD6D-11d0-958A-006097C9A090"), ClassInterface(ClassInterfaceType.None)]
        private class TaskbarListCom { }
    }
}
