using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Globalization;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.Json;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;
using Microsoft.Win32;

namespace Michiamp
{
    /// <summary>
    /// Main window. It hosts two WebView2 instances that share one browser environment:
    ///  - _shell: Michiamp's own interface (web/index.html), which loads instantly.
    ///  - _ytmCtl: music.youtube.com in its own WebView2 controller that is ALWAYS "visible"
    ///            to the engine (behind the interface when unused), so Chromium never defers
    ///            playback because it thinks the page is hidden. It is shown as the video thumbnail
    ///            over the artwork or full screen.
    /// Messages: shell -> C# -> ytm (commands) and ytm -> C# -> shell (state, queue, search...).
    /// </summary>
    internal sealed partial class MainForm : Form
    {
        private const string ShellHost = "michiamp.local";
        private const string ThemesHost = "themes.michiamp.local";
        private const string YtmUrl = "https://music.youtube.com/";
        private const int MinWidthDip = 460;
        private const int MinContentDip = 220;
        private float _artRadiusDip = 8;   // corner radius of the artwork (from the theme)

        private static readonly string[] Modes = { "compact", "lyrics", "queue", "search", "eq", "settings", "help" };

        private readonly Settings _s;
        private WebView2 _shell;
        private readonly Panel _ytmHost;
        private CoreWebView2Controller _ytmCtl;
        private CoreWebView2Environment _env;

        private CoreWebView2 Ytm { get { return _ytmCtl == null ? null : _ytmCtl.CoreWebView2; } }

        private bool _startHidden;
        private bool _initStarted;
        private bool _quitting;
        private bool _shellReady;
        private string _lastState;          // last "S{...}" state message from YouTube Music
        private string _prevStateJson;      // saved state from the previous session (shown on startup)
        private string _mode = "compact";
        private int _barDip = 124;          // bar height in CSS px (reported by the interface)
        private int _nc = 39;               // non-client height (title bar + borders), physical px
        private RectangleF _artDip = RectangleF.Empty;   // artwork rectangle in CSS px (reported by the interface)
        private bool _pip;                  // show the video thumbnail over the artwork
        private string _ytmView = "";
        private bool _dirty;
        private readonly Timer _saveTimer;

        // Tray
        private NotifyIcon _tray;
        private ContextMenuStrip _menu;
        private ToolStripMenuItem _miPlay, _miStop, _miPrev, _miNext, _miShow, _miQuit;
        private readonly Taskbar _taskbar = new Taskbar();
        private DateTime _taskbarAt;
        private bool _playing;
        private string _nowText = "";
        private string _trTitle = "", _trArtist = "";
        private Form _loginForm;

        // Full screen
        private bool _fullScreen;
        private string _fsKind = "video";       // video | viz
        private FormWindowState _prevState;
        private Rectangle _prevBounds;
        private readonly Panel _cover;           // hides redraw glitches while entering/leaving full screen
        private readonly Timer _coverTimer;

        // Mini player (small borderless window that snaps to the screen edges)
        private bool _mini;
        private Rectangle _preMiniBounds;
        private FormWindowState _preMiniState;
        private const int MiniW = 400, MiniH = 92;

        // Ideal panel height (equalizer, help): the window snaps to it while resizing
        private int _idealDip;
        // DPI of the monitor the window is on. Tracked here (not with DeviceDpi) because WinForms updates
        // DeviceDpi at a different moment than WM_DPICHANGED, which made the window grow between monitors.
        private int _dpi = 96;
        private Rectangle _forceBounds;   // exact bounds being restored (leaving the mini player), kept even across monitors
        private Size _dpiKeep;            // size in interface px to keep while changing monitor (set in WM_GETDPISCALEDSIZE)
        // The window size the user chose (or Michiamp set), in interface px. Only resizing by hand or by Michiamp
        // changes it; Windows moving the window (other monitor, Win+arrows, minimize, maximize) does not, and
        // the window gets it back afterwards.
        private Size _lastCss;
        private FormWindowState _lastWinState = FormWindowState.Normal;
        private bool _inSizeMove, _selfSize;
        private bool _fsFromMini;         // full screen was opened from the mini player
        private int _minWDip = MinWidthDip;  // minimum client width that shows every control (reported by the interface)
        private const int MagnetDip = 28;    // resize magnet distance (to the minimum width and to the ideal height)
        private bool _idealApplied;

        public MainForm(bool startHidden, string[] args)
        {
            _startHidden = startHidden;
            _s = Settings.Load();
            InitUpdates(args);
            Settings.EnsureThemesFolder();
            try { if ((_s.Resume || _afterUpdate) && File.Exists(Settings.LastStatePath)) _prevStateJson = File.ReadAllText(Settings.LastStatePath); } catch { }

            Text = "Michiamp";
            Icon = LoadIcon(Size.Empty);
            AutoScaleMode = AutoScaleMode.None;
            StartPosition = FormStartPosition.Manual;
            TopMost = _s.AlwaysOnTop;

            CreateShell();
            _ytmHost = new Panel();
            _ytmHost.BackColor = Color.Black;
            _ytmHost.Resize += (s, e) => SyncYtmBounds();
            Controls.Add(_ytmHost);
            _ytmHost.SendToBack();
            _cover = new Panel();
            _cover.Visible = false;
            Controls.Add(_cover);
            _coverTimer = new Timer();
            _coverTimer.Interval = 1500;   // safety net in case the page never reports that it finished resizing
            _coverTimer.Tick += (s, e) => { _coverTimer.Stop(); _cover.Visible = false; };

            ApplyThemeColors();

#if !MONO_CHECK
            _dpi = DeviceDpi;   // until the window exists: the system DPI
#endif
            float sc = ScaleFactor;
            _nc = SystemInformation.CaptionHeight + SystemInformation.FrameBorderSize.Height * 2;
            ClientSize = new Size((int)Math.Round(_s.Width * sc), (int)Math.Round(_barDip * sc));
            RestoreLocation();

            BuildTray();
            SystemEvents.UserPreferenceChanged += OnUserPreferenceChanged;

            _saveTimer = new Timer();
            _saveTimer.Interval = 20000;
            _saveTimer.Tick += (s, e) => { if (_dirty) SaveSession(); };
            _saveTimer.Start();
        }

        // ------------------------------------------------------------------ Startup

        protected override void SetVisibleCore(bool value)
        {
            if (_startHidden)
            {
                // Started with Windows (--tray): create the window without showing it.
                _startHidden = false;
                if (!IsHandleCreated) CreateHandle();
                value = false;
            }
            base.SetVisibleCore(value);
        }

        protected override void OnHandleCreated(EventArgs e)
        {
            base.OnHandleCreated(e);
            ApplyTitleBarTheme();
            ApplyMediaKeys();
            ApplyHotkeys();
            if (_initStarted) return;
            _initStarted = true;
            // The starting size was computed with the system DPI. Now that the window exists, use the DPI
            // of its real monitor and apply the size again.
            try { int d = GetDpiForWindow(Handle); if (d > 0) _dpi = d; } catch { }
            float dpiSc = ScaleFactor;
            var want = new Size((int)Math.Round(_s.Width * dpiSc), (int)Math.Round(_barDip * dpiSc));
            if (!_mini && WindowState == FormWindowState.Normal) SetClientSize(want);
            // Force control creation even though the window is hidden.
            _ = _shell.Handle;
            _ = _ytmHost.Handle;
            BeginInvoke(new Action(() => { _ = InitAsync(); }));
        }

        private void CreateShell()
        {
            _shell = new WebView2();
            _shell.Dock = DockStyle.Fill;
            _shell.ZoomFactor = _s.Zoom;
            Controls.Add(_shell);
        }

        /// <summary>Creates the shared WebView2 environment and both web views.</summary>
        private async Task InitAsync()
        {
            try
            {
                string udf = Path.Combine(StoreApp.DataFolder(false), "WebView2");
                var opts = new CoreWebView2EnvironmentOptions();
                // - autoplay without a user gesture: needed to resume and for the equalizer (Web Audio)
                // - no throttling: the visualizer and state stay smooth while YouTube Music is hidden
                opts.AdditionalBrowserArguments =
                    "--autoplay-policy=no-user-gesture-required " +
                    "--disable-background-timer-throttling --disable-renderer-backgrounding " +
                    "--disable-backgrounding-occluded-windows --disable-media-suspend " +
                    "--enable-features=HardwareMediaKeyHandling,MediaSessionService";
                _env = await CoreWebView2Environment.CreateAsync(null, udf, opts);

                Task tShell = _shell.EnsureCoreWebView2Async(_env);
                Task<CoreWebView2Controller> tYtm = _env.CreateCoreWebView2ControllerAsync(_ytmHost.Handle);

                await tShell;
                SetupShell();

                _ytmCtl = await tYtm;
                _ytmCtl.DefaultBackgroundColor = Color.Black;
                _ytmCtl.IsVisible = true;     // never set to false (see the class comment)
                SyncYtmBounds();
                await SetupYtmAsync();
            }
            catch (Exception ex)
            {
                if (IsDisposed || _quitting) return;
                if (_failures.Count > 0) { Recover(RestartWebViews, true); return; }   // recovering from a crash: tries again later
                MessageBox.Show(
                    "Could not start WebView2 (Microsoft Edge engine).\n" +
                    "Install it from https://go.microsoft.com/fwlink/p/?LinkId=2124703\n\n" + ex.Message,
                    "Michiamp", MessageBoxButtons.OK, MessageBoxIcon.Error);
            }
        }

        /// <summary>Configures the interface web view (local files served from a virtual host).</summary>
        private void SetupShell()
        {
            CoreWebView2 c = _shell.CoreWebView2;
            c.Settings.AreDefaultContextMenusEnabled = false;
            c.Settings.IsZoomControlEnabled = false;
            c.Settings.IsStatusBarEnabled = false;
            c.Settings.AreBrowserAcceleratorKeysEnabled = false;
#if !DEBUG
            c.Settings.AreDevToolsEnabled = false;
#endif
            ApplyColorScheme();
            c.SetVirtualHostNameToFolderMapping(ShellHost, Path.Combine(AppContext.BaseDirectory, "web"), CoreWebView2HostResourceAccessKind.Allow);
            try { c.SetVirtualHostNameToFolderMapping(ThemesHost, Settings.ThemesFolder, CoreWebView2HostResourceAccessKind.Allow); } catch { }
            c.WebMessageReceived += OnShellMessage;
            c.ProcessFailed += OnShellProcessFailed;
            c.NewWindowRequested += (s, e) => { e.Handled = true; OpenExternal(e.Uri); };
            c.NavigationStarting += (s, e) =>
            {
                if (e.Uri.StartsWith("https://" + ShellHost + "/", StringComparison.OrdinalIgnoreCase)) return;
                e.Cancel = true;            // the interface never navigates away from itself
                OpenExternal(e.Uri);
            };
            c.Navigate("https://" + ShellHost + "/index.html");
        }

        /// <summary>Configures the YouTube Music controller and injects the bridge script.</summary>
        private async Task SetupYtmAsync()
        {
            CoreWebView2 c = Ytm;
            c.Settings.IsStatusBarEnabled = false;
            c.Settings.AreDefaultContextMenusEnabled = false;
            // No dialogs from the page: "Leave site?" is accepted; any other question is answered with Cancel
            c.Settings.AreDefaultScriptDialogsEnabled = false;
            c.ScriptDialogOpening += (s, e) => { try { if (e.Kind == CoreWebView2ScriptDialogKind.Beforeunload) e.Accept(); } catch { } };
#if !DEBUG
            c.Settings.AreDevToolsEnabled = false;
#endif
            string bridge = File.ReadAllText(Path.Combine(AppContext.BaseDirectory, "web", "bridge.js"));
            await c.AddScriptToExecuteOnDocumentCreatedAsync(bridge);
            c.WebMessageReceived += OnYtmMessage;
            c.NewWindowRequested += OnYtmNewWindow;
            c.NavigationStarting += OnYtmNavigationStarting;
            c.ProcessFailed += OnYtmProcessFailed;
            c.Navigate(StartUrl(_goOn || _playAfterUpdate));
            _goOn = _playAfterUpdate = _afterUpdate = false;
        }

        /// <summary>If a song was saved, open YouTube Music directly on it (paused, at the same second).</summary>
        private string StartUrl(bool play = false)
        {
            if ((!_s.Resume && !play && !_afterUpdate) || string.IsNullOrEmpty(_s.LastVideoId)) return YtmUrl;
            string url = YtmUrl + "watch?v=" + Uri.EscapeDataString(_s.LastVideoId);
            if (!string.IsNullOrEmpty(_s.LastList)) url += "&list=" + Uri.EscapeDataString(_s.LastList);
            url += "&mb_resume=" + _s.LastTime.ToString("0.#", CultureInfo.InvariantCulture);
            if (play) url += "&mb_play=1";
            return url;
        }

        // ------------------------------------------------------------------ Messages from the interface

        /// <summary>Handles "name:argument" messages coming from the interface.</summary>
        private void OnShellMessage(object sender, CoreWebView2WebMessageReceivedEventArgs e)
        {
            // Only our own interface may send commands (never a page the shell might have navigated to)
            if (e.Source == null || !e.Source.StartsWith("https://" + ShellHost + "/", StringComparison.OrdinalIgnoreCase)) return;
            string m = ReadMessage(e);
            if (m == null) return;
            int i = m.IndexOf(':');
            string cmd = i < 0 ? m : m.Substring(0, i);
            string arg = i < 0 ? "" : m.Substring(i + 1);

            switch (cmd)
            {
                case "ready":
                    _shellReady = true;
                    SendConfig();
                    if (_lastState != null) PostShell(_lastState);
                    else if (!string.IsNullOrEmpty(_prevStateJson)) PostShell("P" + _prevStateJson);
                    PostShell(_fullScreen ? "W1" : "W0");
                    PostShell("M" + LoadPlaylists());
                    SendUpdate();
                    break;
                case "barh":
                    int v;
                    if (int.TryParse(arg, NumberStyles.Integer, CultureInfo.InvariantCulture, out v) && v >= 60 && v <= 300)
                    {
                        _barDip = v;
                        // A maximized bar stays maximized (ApplyMode restores it to apply the new height)
                        bool maxBar = _mode == "compact" && WindowState == FormWindowState.Maximized && !_fullScreen && !_mini;
                        ApplyMode();
                        if (maxBar) WindowState = FormWindowState.Maximized;
                    }
                    break;
                case "art":
                    ParseArt(arg);
                    UpdateYtmPlacement();
                    break;
                case "pip":
                    _pip = arg == "1";
                    UpdateYtmPlacement();
                    break;
                case "fs":
                    if (arg == "toggle") SetFullScreen(!_fullScreen, _fsKind);
                    else if (arg == "viz") SetFullScreen(true, "viz");
                    else SetFullScreen(arg == "1", "video");
                    break;
                case "minw":    // minimum client width (CSS px) at which all controls fit
                    int mw;
                    if (int.TryParse(arg, NumberStyles.Integer, CultureInfo.InvariantCulture, out mw) && mw > 0 && mw < 5000)
                    {
                        // Never below the base minimum, never wider than the screen (e.g. with a large zoom)
                        int waDip = (int)(Screen.FromControl(this).WorkingArea.Width / ScaleFactor) - 16;
                        mw = Math.Max(MinWidthDip, Math.Min(mw, waDip));
                        if (mw == _minWDip) break;
                        _minWDip = mw;
                        // Below the minimum, or close to it (first start, or the minimum changed): use the minimum exactly
                        float msc = ScaleFactor;
                        int needPx = (int)Math.Round(mw * msc);
                        if (WindowState == FormWindowState.Normal && !_fullScreen && !_mini && ClientSize.Width < needPx + (int)(MagnetDip * msc))
                        {
                            SetClientFitted(needPx, ClientSize.Height);
                            SaveBounds();
                        }
                    }
                    break;
                case "ideal":   // "height" or "height|1" (|1 = apply it even if it was already applied in this mode)
                    int iv;
                    string[] ip = arg.Split('|');
                    bool force = ip.Length > 1 && ip[1] == "1";
                    if (int.TryParse(ip[0], NumberStyles.Integer, CultureInfo.InvariantCulture, out iv) && iv >= 0 && iv < 3000)
                    {
                        _idealDip = iv;
                        if (iv > 0 && (!_idealApplied || force) && _mode != "compact" && WindowState == FormWindowState.Normal && !_fullScreen && !_mini)
                        {
                            _idealApplied = true;
                            SetClientFitted(ClientSize.Width, (int)Math.Round(iv * ScaleFactor));
                        }
                    }
                    break;
                case "nmenu":
                    ShowNativeMenu(arg);
                    break;
                case "colors":
                    ApplyPopupColors(arg);
                    break;
                case "mini":
                    SetMini(arg == "1");
                    break;
                case "drag":
                    if (_mini) { ReleaseCapture(); SendMessage(Handle, 0xA1 /* WM_NCLBUTTONDOWN */, (IntPtr)2 /* HTCAPTION */, IntPtr.Zero); }
                    break;
                case "login":
                    OpenLogin();
                    break;
                case "logout":
                    try { if (Ytm != null) { Ytm.CookieManager.DeleteAllCookies(); Ytm.Navigate(YtmUrl); } } catch { }
                    break;
                case "fsready":
                    if (_cover.Visible && (!_fullScreen || _fsKind == "viz")) RevealSoon();
                    break;
                case "prompt":
                case "confirm":
                    ShowPrompt(arg, cmd == "prompt");
                    break;
                case "cmd":
                    SendYtm(arg);
                    break;
                case "mode":
                    SetMode(arg);
                    break;
                case "set":
                    ApplySetting(arg);
                    break;
                case "open":
                    OpenExternal(arg);
                    break;
                case "copy":   // "Share": the song's link to the clipboard (only YouTube Music links)
                    if (arg.StartsWith("https://music.youtube.com/", StringComparison.Ordinal) && arg.Length < 300)
                        try { Clipboard.SetText(arg); } catch { }
                    break;
                case "share":   // "link <tab> title": the share window of Windows (only YouTube Music links)
                    {
                        string[] sp = arg.Split('\t');
                        if (sp.Length == 2 && sp[0].Length < 300 && sp[0].StartsWith("https://music.youtube.com/", StringComparison.Ordinal))
                        {
                            if (_share == null) _share = new ShareWindow(this);
                            if (!_share.Show(sp[0], sp[1])) PostShell("n");   // not available: the interface copies the link
                        }
                    }
                    break;
                case "hkrec":   // the interface is recording a shortcut: the current ones must reach it as normal keys
                    _hotkeysPaused = arg == "1";
                    ApplyHotkeys();
                    break;
                case "openThemes":
                    Settings.EnsureThemesFolder();
                    try { Directory.CreateDirectory(Settings.ThemesFolder); Process.Start("explorer.exe", "\"" + Settings.ThemesFolder + "\""); } catch { }
                    break;
                case "skins":
                    SendConfig();   // reload the theme list
                    break;
                case "lists":
                    SavePlaylists(arg);
                    break;
                case "reload":
                    if (Ytm != null) Ytm.Navigate(YtmUrl);
                    break;
                case "reset":
                    ResetSettings();
                    break;
                case "update":
                    OnUpdateCommand(arg);
                    break;
                case "quit":
                    Quit();
                    break;
            }
        }

        /// <summary>Parses the artwork rectangle ("x,y,w,h" in CSS px) reported by the interface.</summary>
        private void ParseArt(string arg)
        {
            // "x,y,width,height,radius" in interface px
            string[] p = arg.Split(',');
            float x, y, w, h, rad;
            var ci = CultureInfo.InvariantCulture;
            if (p.Length >= 4 &&
                float.TryParse(p[0], NumberStyles.Float, ci, out x) && float.TryParse(p[1], NumberStyles.Float, ci, out y) &&
                float.TryParse(p[2], NumberStyles.Float, ci, out w) && float.TryParse(p[3], NumberStyles.Float, ci, out h) &&
                w > 0 && h > 0 && w < 1000 && h < 1000)
            {
                _artDip = new RectangleF(x, y, w, h);
                if (p.Length > 4 && float.TryParse(p[4], NumberStyles.Float, ci, out rad) && rad >= 0 && rad < 200) _artRadiusDip = rad;
            }
        }

        // ------------------------------------------------------------------ Messages from YouTube Music

        /// <summary>Handles messages from the bridge; most of them are forwarded to the interface as-is.</summary>
        private void OnYtmMessage(object sender, CoreWebView2WebMessageReceivedEventArgs e)
        {
            if (e.Source == null || !e.Source.StartsWith(YtmUrl, StringComparison.OrdinalIgnoreCase)) return;
            string m = ReadMessage(e);
            if (string.IsNullOrEmpty(m)) return;

            switch (m[0])
            {
                case 'B':   // the page (re)loaded: send it the configuration
                    _ytmView = "";
                    UpdateYtmPlacement();
                    SendYtm("eq|" + _s.Eq);
                    SendYtm("quality|" + _s.VideoQuality);
                    if (_s.Balance != 0) SendYtm("balance|" + _s.Balance);
                    if (_themeCsv != null) SendYtm("colors|" + _themeCsv);
                    PostShell("B");
                    return;
                case 'T':   // "T1|title|artist"  (1 = playing)
                    {
                        string[] tp = m.Substring(1).Split('|');
                        _playing = tp.Length > 0 && tp[0] == "1";
                        _trTitle = tp.Length > 1 ? tp[1] : "";
                        _trArtist = tp.Length > 2 ? tp[2] : "";
                        _nowText = _trTitle.Length == 0 ? "" : (_trArtist.Length > 0 ? _trArtist + " - " + _trTitle : _trTitle);
                        // Window title, as in classic players: shown on the taskbar, its preview and Alt+Tab
                        string title = _nowText.Length == 0 ? "Michiamp" : _nowText + " - Michiamp";
                        if (Text != title) Text = title;
                        UpdateTray();
                        _taskbar.SetPlaying(_playing);
                    }
                    return;
                case 'J':   // the page finished adapting to the full screen size
                    if (_fullScreen && _fsKind == "video") RevealSoon();
                    return;
                case 'R':   // "Rvideo|list|seconds" to resume next time
                    StoreResume(m.Substring(1));
                    return;
                case 'F':   // exit button of the full screen video controls
                    SetFullScreen(!_fullScreen, "video");
                    return;
                case 'D':   // playback stalled while the page is "hidden": wake it up
                    if (_ytmCtl != null) { try { _ytmCtl.IsVisible = false; _ytmCtl.IsVisible = true; } catch { } }
                    return;
                case '!':   // the audio of the page failed and did not come back
                    _goOn = true;           // (after the failure the page says it is paused)
                    Recover(ReloadYtm);
                    return;
                case 'X':   // diagnostics
                    SaveDiagnostic(m.Substring(1));
                    return;
                case 'S':
                    _lastState = m;
                    _dirty = true;
                    UpdateTaskbarProgress();
                    break;
            }
            PostShell(m);
        }

        /// <summary>Writes the diagnostics report to the Desktop and selects it in Explorer.</summary>
        private void SaveDiagnostic(string json)
        {
            try
            {
                string dir = Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory);
                string path = Path.Combine(dir, "Michiamp-diagnostics.txt");
                File.WriteAllText(path, "Michiamp " + Application.ProductVersion + "\r\n" + json, new UTF8Encoding(false));
                PostShell("N" + path);
                Process.Start("explorer.exe", "/select,\"" + path + "\"");
            }
            catch { PostShell("N"); }
        }

        /// <summary>Reads the local playlists (playlists.json) as raw JSON. If the file is damaged it is kept aside
        /// (playlists.damaged.json) and the previous version (.bak) takes its place.</summary>
        private static string LoadPlaylists()
        {
            string path = Settings.PlaylistsPath, bak = path + ".bak";
            if (!File.Exists(path)) return "[]";
            string j = ReadJsonArray(path);
            if (j != null) return j;
            try { File.Copy(path, Path.Combine(Settings.Folder, "playlists.damaged.json"), true); } catch { }
            j = ReadJsonArray(bak);
            if (j == null) return "[]";
            try { File.Copy(bak, path, true); } catch { }
            return j;
        }

        /// <summary>Text of a file that holds a complete JSON array, or null.</summary>
        private static string ReadJsonArray(string path)
        {
            try
            {
                string j = File.ReadAllText(path);
                if (j.Length >= 5000000) return null;
                using (JsonDocument d = JsonDocument.Parse(j))
                    return d.RootElement.ValueKind == JsonValueKind.Array ? j : null;
            }
            catch { return null; }
        }

        /// <summary>Saves the local playlists (playlists.json).</summary>
        private static void SavePlaylists(string json)
        {
            if (json == null || json.Length > 5000000 || !json.TrimStart().StartsWith("[")) return;
            try
            {
                Directory.CreateDirectory(Settings.Folder);
                string tmp = Settings.PlaylistsPath + ".tmp";
                File.WriteAllText(tmp, json, new UTF8Encoding(false));
                if (File.Exists(Settings.PlaylistsPath)) File.Replace(tmp, Settings.PlaylistsPath, Settings.PlaylistsPath + ".bak");   // previous version kept as .bak
                else File.Move(tmp, Settings.PlaylistsPath);
            }
            catch { }
        }

        // Native menu currently open, and data used to detect a click that closed it
        private ContextMenuStrip _openMenu;
        private Timer _menuWatch;
        private string _lastMenuAnchor = "";
        private int _lastMenuClosedAt;

        [DllImport("user32.dll")]
        private static extern short GetAsyncKeyState(int vKey);

        /// <summary>Shows a native context menu described by the interface and returns the picked id.</summary>
        private void ShowNativeMenu(string payload)
        {
            string[] lines = payload.Split('\n');
            if (lines.Length < 2) return;
            string[] head = lines[0].Split(',');
            float x, y;
            var ci = CultureInfo.InvariantCulture;
            if (head.Length < 3 || !float.TryParse(head[0], NumberStyles.Float, ci, out x) || !float.TryParse(head[1], NumberStyles.Float, ci, out y)) return;
            string tag = head[2];
            string anchor = head[0] + "," + head[1];
            // A click on the same button that just closed the menu acts as a toggle: do not reopen it.
            if (anchor == _lastMenuAnchor && unchecked(Environment.TickCount - _lastMenuClosedAt) < 350)
            {
                PostShell("O" + tag + "|");
                return;
            }
            if (_openMenu != null) _openMenu.Close();
            bool picked = false;
            ContextMenuStrip menu = NativeMenu.Build(lines, 1, id => { picked = true; PostShell("O" + tag + "|" + id); });
            MenuTheme.Apply(menu, _s.IsDark);
            menu.Closed += (s, e) =>
            {
                if (_openMenu == menu) { _openMenu = null; _menuWatch.Stop(); }
                _lastMenuAnchor = anchor;
                _lastMenuClosedAt = Environment.TickCount;
                BeginInvoke(new Action(() => { if (!picked) PostShell("O" + tag + "|"); menu.Dispose(); }));
            };
            float sc = ScaleFactor;
            Point pt = _shell.PointToScreen(new Point((int)Math.Round(x * sc), (int)Math.Round(y * sc)));
            // "up": the menu opens above the point (controls at the bottom of the screen)
            if (head.Length > 3 && head[3] == "up") menu.Show(pt, ToolStripDropDownDirection.AboveRight);
            else menu.Show(pt);
            _openMenu = menu;
            // Clicks inside the web views happen in another process, so the menu does not see them and
            // would stay open. Watch the mouse buttons and close it on any click outside the menu.
            if (_menuWatch == null)
            {
                _menuWatch = new Timer { Interval = 30 };
                _menuWatch.Tick += (s, e) => WatchOpenMenu();
            }
            _menuWatch.Start();
        }

        private void WatchOpenMenu()
        {
            ContextMenuStrip menu = _openMenu;
            if (menu == null || !menu.Visible) { _menuWatch.Stop(); return; }
            bool down = (GetAsyncKeyState(0x01) & 0x8000) != 0 || (GetAsyncKeyState(0x02) & 0x8000) != 0;   // VK_LBUTTON, VK_RBUTTON
            if (down && !IsOverMenu(menu, Cursor.Position)) menu.Close(ToolStripDropDownCloseReason.AppClicked);
        }

        /// <summary>True if the point is over the menu or any of its open submenus.</summary>
        private static bool IsOverMenu(ToolStripDropDown dd, Point p)
        {
            if (dd.Visible && dd.Bounds.Contains(p)) return true;
            foreach (ToolStripItem it in dd.Items)
            {
                var mi = it as ToolStripMenuItem;
                if (mi != null && mi.HasDropDownItems && mi.DropDown.Visible && IsOverMenu(mi.DropDown, p)) return true;
            }
            return false;
        }

        /// <summary>Shows a text prompt or a confirmation dialog and returns the answer to the interface.</summary>
        private void ShowPrompt(string payload, bool withInput)
        {
            string[] p = payload.Split('\t');
            if (p.Length < 2) return;
            string tag = p[0], text = p[1], def = p.Length > 2 ? p[2] : "";
            string ok = p.Length > 3 ? p[3] : "OK", cancel = p.Length > 4 ? p[4] : "Cancel";
            using (var f = new PromptForm(text, def, withInput, _s.IsDark, ok, cancel))
            {
                if (_s.AlwaysOnTop || _fullScreen) f.TopMost = true;
                bool accepted = f.ShowDialog(this) == DialogResult.OK;
                string val = !accepted ? "\u0000" : (withInput ? f.Value : "1");
                if (accepted && withInput && val.Length == 0) val = "\u0000";
                PostShell("Z" + tag + "\t" + val);
            }
        }

        /// <summary>Commands from global keys and the tray go through the interface (it knows whether a local list is active).</summary>
        private void Command(string cmd)
        {
            if (_shellReady) PostShell("A" + cmd);
            else SendYtm(cmd);
        }

        /// <summary>Remembers the current song and position so playback can resume next time.</summary>
        private void StoreResume(string data)
        {
            string[] p = data.Split('|');
            if (p.Length < 3 || !Settings.IsValidId(p[0]) || p[0].Length == 0) return;
            double t;
            if (!double.TryParse(p[2], NumberStyles.Float, CultureInfo.InvariantCulture, out t)) t = 0;
            _s.LastVideoId = p[0];
            _s.LastList = Settings.IsValidId(p[1]) ? p[1] : "";
            _s.LastTime = Math.Max(0, t);
            _dirty = true;
        }

        /// <summary>Persists settings and the last player state (runs periodically and on exit).</summary>
        private void SaveSession()
        {
            _dirty = false;
            _s.Save();
            try
            {
                if (_lastState != null && _lastState.Length > 1)
                {
                    Directory.CreateDirectory(Settings.Folder);
                    File.WriteAllText(Settings.LastStatePath, _lastState.Substring(1));
                }
            }
            catch { }
        }

        private static string ReadMessage(CoreWebView2WebMessageReceivedEventArgs e)
        {
            try { return e.TryGetWebMessageAsString(); }
            catch { return null; }
        }

        /// <summary>Sends a message to the interface.</summary>
        private void PostShell(string msg)
        {
            if (!_shellReady || _shell.CoreWebView2 == null) return;
            try { _shell.CoreWebView2.PostWebMessageAsString(msg); } catch { }
        }

        /// <summary>Sends a command to the bridge inside YouTube Music. Format: "command|argument".</summary>
        private void SendYtm(string cmdAndArg)
        {
            if (Ytm == null) return;
            int i = cmdAndArg.IndexOf('|');
            string cmd = i < 0 ? cmdAndArg : cmdAndArg.Substring(0, i);
            string arg = i < 0 ? "" : cmdAndArg.Substring(i + 1);
            string js = "window.__mb&&window.__mb.cmd(" + JsStr(cmd) + "," + JsStr(arg) + ")";
            try { _ = Ytm.ExecuteScriptAsync(js); } catch { }
        }

        /// <summary>Sends the full configuration to the interface as JSON.</summary>
        private void SendConfig()
        {
            var sb = new StringBuilder("C{");
            sb.Append("\"theme\":").Append(JsStr(_s.Theme));
            sb.Append(",\"lang\":").Append(JsStr(_s.Language));
            sb.Append(",\"resolvedLang\":").Append(JsStr(_s.ResolvedLanguage));
            sb.Append(",\"skin\":").Append(JsStr(_s.Skin));
            sb.Append(",\"autoStart\":").Append(Settings.AutoStart ? "true" : "false");
            sb.Append(",\"closeToTray\":").Append(_s.CloseToTray ? "true" : "false");
            sb.Append(",\"alwaysOnTop\":").Append(_s.AlwaysOnTop ? "true" : "false");
            sb.Append(",\"resume\":").Append(_s.Resume ? "true" : "false");
            sb.Append(",\"mediaKeys\":").Append(_s.MediaKeys ? "true" : "false");
            sb.Append(",\"hotkeys\":").Append(_s.Hotkeys ? "true" : "false");
            sb.Append(",\"hotkeyList\":").Append(JsStr(_s.HotkeyList));
            sb.Append(",\"hotkeysBusy\":").Append(JsStr(string.Join(",", _hotkeysBusy)));
            sb.Append(",\"minimizeToTray\":").Append(_s.MinimizeToTray ? "true" : "false");
            sb.Append(",\"balance\":").Append(_s.Balance.ToString(CultureInfo.InvariantCulture));
            sb.Append(",\"updates\":").Append(JsStr(_s.Updates));
            sb.Append(",\"videoQuality\":").Append(JsStr(_s.VideoQuality));
            sb.Append(",\"eq\":").Append(JsStr(_s.Eq));
            sb.Append(",\"zoom\":").Append(_s.Zoom.ToString("0.##", CultureInfo.InvariantCulture));
            sb.Append(",\"version\":").Append(JsStr(Application.ProductVersion));
            sb.Append(",\"skins\":[");
            bool first = true;
            foreach (var kv in Settings.ListSkins())
            {
                if (!first) sb.Append(',');
                first = false;
                sb.Append("{\"id\":").Append(JsStr(kv.Key)).Append(",\"name\":").Append(JsStr(kv.Value)).Append('}');
            }
            sb.Append("]}");
            PostShell(sb.ToString());
        }

        /// <summary>Applies a "key=value" setting changed in the interface.</summary>
        private void ApplySetting(string kv)
        {
            int i = kv.IndexOf('=');
            if (i <= 0) return;
            string k = kv.Substring(0, i);
            string v = kv.Substring(i + 1);
            switch (k)
            {
                case "theme":
                    if (v == "system" || v == "dark" || v == "light") { _s.Theme = v; ApplyTheme(); }
                    break;
                case "lang":
                    if (v == "auto" || Array.IndexOf(Settings.Languages, v) >= 0) { _s.Language = v; UpdateTray(); }
                    break;
                case "minimizeToTray":
                    _s.MinimizeToTray = v == "1";
                    break;
                case "balance":
                    int bal;
                    if (int.TryParse(v, NumberStyles.Integer, CultureInfo.InvariantCulture, out bal) && bal >= -100 && bal <= 100) { _s.Balance = bal; SendYtm("balance|" + bal); }
                    _s.Save();
                    return;
                case "skin":
                    if (Settings.IsValidSkin(v)) _s.Skin = v;
                    break;
                case "autoStart":
                    Settings.AutoStart = v == "1";
                    break;
                case "closeToTray":
                    _s.CloseToTray = v == "1";
                    break;
                case "alwaysOnTop":
                    _s.AlwaysOnTop = v == "1";
                    if (!_fullScreen) TopMost = _s.AlwaysOnTop;
                    break;
                case "resume":
                    _s.Resume = v == "1";
                    break;
                case "mediaKeys":
                    _s.MediaKeys = v == "1";
                    ApplyMediaKeys();
                    break;
                case "hotkeys":
                    _s.Hotkeys = v == "1";
                    ApplyHotkeys();
                    break;
                case "hotkeyList":
                    if (v == "default") v = Settings.DefaultHotkeyList;
                    if (Settings.IsValidHotkeys(v)) _s.HotkeyList = v;
                    _hotkeysPaused = false;
                    ApplyHotkeys();
                    break;
                case "updates":
                    if (Array.IndexOf(Settings.UpdateTimes, v) < 0) return;
                    _s.Updates = v;
                    if (_updater != null && UpdateDue()) CheckUpdates(false);
                    break;
                case "videoQuality":
                    if (Array.IndexOf(Settings.Qualities, v) >= 0) { _s.VideoQuality = v; SendYtm("quality|" + v); }
                    break;
                case "eq":
                    if (Settings.IsValidEq(v)) { _s.Eq = v; SendYtm("eq|" + v); }
                    break;
                case "zoom":
                    double z;
                    if (double.TryParse(v, NumberStyles.Float, CultureInfo.InvariantCulture, out z) && Array.IndexOf(Settings.Zooms, z) >= 0) SetZoom(z);
                    break;
                default:
                    return;
            }
            _s.Save();
            if (k != "eq") SendConfig();
        }

        /// <summary>Restores default settings. Keeps the session, lists, window position,
        /// last song and start-with-Windows.</summary>
        private void ResetSettings()
        {
            var d = new Settings();
            _s.Theme = d.Theme; _s.Language = d.Language; _s.Skin = d.Skin;
            _s.CloseToTray = d.CloseToTray; _s.MinimizeToTray = d.MinimizeToTray; _s.AlwaysOnTop = d.AlwaysOnTop;
            _s.Resume = d.Resume; _s.MediaKeys = d.MediaKeys;
            _s.Hotkeys = d.Hotkeys; _s.HotkeyList = d.HotkeyList;
            _s.Balance = d.Balance; _s.VideoQuality = d.VideoQuality; _s.Eq = d.Eq;
            _s.Updates = d.Updates;
            if (!_fullScreen) TopMost = false;
            ApplyTheme();
            ApplyMediaKeys();
            ApplyHotkeys();
            UpdateTray();
            SendYtm("eq|" + _s.Eq);
            SendYtm("quality|" + _s.VideoQuality);
            SendYtm("balance|" + _s.Balance);
            if (_s.Zoom != d.Zoom) SetZoom(d.Zoom);
            // Window width back to the minimum that shows every control (the same point the resize magnet uses)
            _s.Width = _minWDip;
            if (WindowState == FormWindowState.Normal && !_fullScreen && !_mini)
                SetClientFitted((int)Math.Round(_s.Width * ScaleFactor), ClientSize.Height);
            _s.Save();
            SendConfig();
        }

        // ------------------------------------------------------------------ Modes, size and video

        /// <summary>Switches the visible panel (compact bar, queue, search, lyrics, equalizer, settings, help).</summary>
        private void SetMode(string m)
        {
            if (Array.IndexOf(Modes, m) < 0) return;
            if (_fullScreen) SetFullScreen(false, _fsKind);
            if (_mini) SetMini(false);
            SaveBounds();
            _mode = m;
            _idealDip = 0;
            _idealApplied = false;
            ApplyMode();
        }

        /// <summary>Resizes the window for the current mode (bar only or bar + panel).</summary>
        private void ApplyMode()
        {
            if (_fullScreen || _mini) return;
            float sc = ScaleFactor;
            int barPx = (int)Math.Round(_barDip * sc);

            if (_mode == "compact")
            {
                if (WindowState == FormWindowState.Maximized) WindowState = FormWindowState.Normal;
                SetClientSize(new Size(ClientSize.Width, barPx));
            }
            else if (WindowState == FormWindowState.Normal && ClientSize.Height < barPx + (int)(150 * sc))
            {
                SetClientFitted(ClientSize.Width, (int)Math.Round(_s.ExpandedHeight * sc));
            }
            else if (WindowState == FormWindowState.Maximized && ClientSize.Height < barPx + (int)(150 * sc))
            {
                // Maximized as a bar and a panel was opened: maximize again at full height
                WindowState = FormWindowState.Normal;
                WindowState = FormWindowState.Maximized;
            }
            UpdateYtmPlacement();
        }

        /// <summary>Decides where YouTube Music is shown: full screen, thumbnail over the artwork, or hidden.</summary>
        private void UpdateYtmPlacement()
        {
            if (_ytmHost == null) return;
            float sc = ScaleFactor;
            string view;
            Rectangle r = Rectangle.Empty;
            bool rounded = false;

            if (_fullScreen && _fsKind == "video")
            {
                view = "full";
                r = ClientRectangle;
            }
            else if (_fullScreen)
            {
                view = "solo";      // full screen visualizer: YouTube Music stays behind
            }
            else
            {
                view = "solo";
                if (_pip && !_artDip.IsEmpty)
                {
                    // Whole pixels that fully cover the artwork, so none of its edge shows around the video
                    int l = (int)Math.Floor(_artDip.X * sc), t = (int)Math.Floor(_artDip.Y * sc);
                    r = Rectangle.FromLTRB(l, t, (int)Math.Ceiling(_artDip.Right * sc), (int)Math.Ceiling(_artDip.Bottom * sc));
                    rounded = true;
                }
            }

            if (view != _ytmView)
            {
                _ytmView = view;
                SendYtm("view|" + view);
            }

            Region old = _ytmHost.Region;
            if (r.IsEmpty)
            {
                // "Hidden": behind the interface, window-sized, but still active for the engine.
                _ytmHost.Region = null;
                _ytmHost.Bounds = new Rectangle(0, 0, Math.Max(1, ClientSize.Width), Math.Max(1, ClientSize.Height));
                _ytmHost.SendToBack();
            }
            else
            {
                _ytmHost.Bounds = r;
                _ytmHost.Region = rounded ? RoundedRegion(r.Size, (int)Math.Round(_artRadiusDip * sc)) : null;
                _ytmHost.BringToFront();
            }
            if (old != null) old.Dispose();
            SyncYtmBounds();
            if (_cover.Visible) _cover.BringToFront();
        }

        private void SyncYtmBounds()
        {
            if (_ytmCtl == null) return;
            try { _ytmCtl.Bounds = new Rectangle(0, 0, Math.Max(1, _ytmHost.ClientSize.Width), Math.Max(1, _ytmHost.ClientSize.Height)); } catch { }
        }

        // Rounded corners for the video over the artwork. CreateRoundRectRgn gives the same curve on all four
        // corners (a region built from a GraphicsPath came out uneven, with flat-looking left corners).
        [DllImport("gdi32.dll")]
        private static extern IntPtr CreateRoundRectRgn(int left, int top, int right, int bottom, int widthEllipse, int heightEllipse);

        [DllImport("gdi32.dll")]
        private static extern bool DeleteObject(IntPtr obj);

        private static Region RoundedRegion(Size size, int radius)
        {
            if (radius < 1) return new Region(new Rectangle(Point.Empty, size));   // square artwork (some themes)
            IntPtr h = CreateRoundRectRgn(0, 0, size.Width + 1, size.Height + 1, radius * 2, radius * 2);
            try { return Region.FromHrgn(h); }
            finally { DeleteObject(h); }
        }

        [DllImport("user32.dll")]
        private static extern bool ReleaseCapture();

        [DllImport("user32.dll")]
        private static extern int GetDpiForWindow(IntPtr hWnd);

        [DllImport("user32.dll")]
        private static extern int GetSystemMetricsForDpi(int index, int dpi);

        [DllImport("user32.dll")]
        private static extern bool AdjustWindowRectExForDpi(ref RECT rect, int style, bool menu, int exStyle, int dpi);

        [DllImport("user32.dll", EntryPoint = "GetWindowLongW")]
        private static extern int GetWindowLong(IntPtr hWnd, int index);

        [StructLayout(LayoutKind.Sequential)]
        private struct SIZE { public int cx, cy; }

        /// <summary>Current window content size in interface px (what is kept when changing monitor).</summary>
        /// <summary>Sets the client size and records it as the window size to keep (see _lastCss).</summary>
        private void SetClientSize(Size px)
        {
            _selfSize = true;
            try { if (ClientSize != px) ClientSize = px; }
            finally { _selfSize = false; }
            if (WindowState == FormWindowState.Normal && !_fullScreen && !_mini) _lastCss = CurrentCssSize();
        }

        /// <summary>The size to keep when Windows moves the window (falls back to the current one).</summary>
        private Size KeptCssSize()
        {
            if (_mini || _lastCss.IsEmpty) return CurrentCssSize();
            return new Size(Math.Max(_minWDip, _lastCss.Width), _mode == "compact" ? _barDip : _lastCss.Height);
        }

        private Size CurrentCssSize()
        {
            if (_mini) return new Size(MiniW, MiniH);
            float sc = ScaleFactor;
            int w = Math.Max(_minWDip, (int)Math.Round(ClientSize.Width / sc));
            int h = _mode == "compact" ? _barDip : (int)Math.Round(ClientSize.Height / sc);
            return new Size(w, h);
        }

        [DllImport("user32.dll")]
        private static extern IntPtr SendMessage(IntPtr hWnd, int msg, IntPtr wParam, IntPtr lParam);

        /// <summary>Enters or leaves the mini player (small borderless window).</summary>
        private void SetMini(bool on)
        {
            if (on == _mini) { PostShell(_mini ? "m1" : "m0"); return; }   // already there: just keep the interface in sync
            if (_fullScreen) { _fsFromMini = false; SetFullScreen(false, _fsKind); }   // (no automatic return to the mini player here)
            if (on == _mini) return;
            SuspendLayout();
            if (on)
            {
                _preMiniState = WindowState;
                // The mini player appears where the window is (its visible top left corner); the user moves it from there
                MeasureFrameInsets();
                Point at = WindowState == FormWindowState.Normal ? new Point(Left + _inset.Left, Top + _inset.Top) : Screen.FromControl(this).WorkingArea.Location;
                if (WindowState != FormWindowState.Normal) WindowState = FormWindowState.Normal;
                _preMiniBounds = Bounds;
                SaveBounds();
                _mini = true;
                _shell.ZoomFactor = 1;   // the interface size setting does not apply to the mini player
                FormBorderStyle = FormBorderStyle.None;
                MaximizeBox = false;
                float sc = ScaleFactor;
                var sz = new Size((int)Math.Round(MiniW * sc), (int)Math.Round(MiniH * sc));
                Rectangle wa = Screen.FromPoint(at).WorkingArea;   // kept inside the screen it is on
                Point loc = new Point(Math.Max(wa.Left, Math.Min(at.X, wa.Right - sz.Width)), Math.Max(wa.Top, Math.Min(at.Y, wa.Bottom - sz.Height)));
                Bounds = new Rectangle(loc, sz);
                try { int round = 2; DwmSetWindowAttribute(Handle, 33, ref round, 4); } catch { }
            }
            else
            {
                _mini = false;
                _shell.ZoomFactor = _s.Zoom;
                MaximizeBox = true;
                FormBorderStyle = FormBorderStyle.Sizable;
                Size css = _lastCss;   // normal size in interface px, kept while in the mini player
                _forceBounds = _preMiniBounds;
                Bounds = _preMiniBounds;
                _forceBounds = Rectangle.Empty;
                BeginInvoke(new Action(() => { if (!_mini) ResyncSize(css); }));
                if (_preMiniState == FormWindowState.Maximized) WindowState = _preMiniState;
            }
            ResumeLayout(true);
            if (!on) ApplyMode();
            UpdateYtmPlacement();
            PostShell(on ? "m1" : "m0");
        }

        // Invisible margin between the window rectangle and its visible border (Windows 10/11)
        private Padding _inset = Padding.Empty;
        // Cursor and window position when a move starts (snapping works from them)
        private Point _dragCursor0;
        private Rectangle _dragRect0;

        [DllImport("dwmapi.dll")]
        private static extern int DwmGetWindowAttribute(IntPtr hwnd, int attr, out RECT value, int size);

        [DllImport("user32.dll")]
        private static extern bool GetWindowRect(IntPtr hWnd, out RECT rect);

        /// <summary>Measures the invisible resize border so snapping uses the visible edge.</summary>
        private void MeasureFrameInsets()
        {
            _inset = Padding.Empty;
            try
            {
                RECT wr, fr;
                if (!GetWindowRect(Handle, out wr)) return;
                if (DwmGetWindowAttribute(Handle, 9 /* DWMWA_EXTENDED_FRAME_BOUNDS */, out fr, Marshal.SizeOf(typeof(RECT))) != 0) return;
                _inset = new Padding(Math.Max(0, fr.left - wr.left), Math.Max(0, fr.top - wr.top), Math.Max(0, wr.right - fr.right), Math.Max(0, wr.bottom - fr.bottom));
            }
            catch { }
        }

        /// <summary>Changes the interface size (100-200 %) keeping the window on screen.</summary>
        private void SetZoom(double z)
        {
            if (_fullScreen) SetFullScreen(false, _fsKind);
            if (_mini) { _s.Zoom = z; return; }   // the mini player keeps its size: the new size applies when leaving it
            float oldSc = ScaleFactor;
            int cssW = (int)Math.Round(ClientSize.Width / oldSc);
            _s.Zoom = z;
            _shell.ZoomFactor = z;
            float sc = ScaleFactor;
            if (WindowState == FormWindowState.Normal)
            {
                int h = _mode == "compact" ? (int)Math.Round(_barDip * sc) : (int)Math.Round(ClientSize.Height / oldSc * sc);
                SetClientFitted((int)Math.Round(cssW * sc), h);
            }
            ApplyMode();
            SaveBounds();
        }

        /// <summary>Enters or leaves full screen ("video" shows YouTube Music, "viz" the visualizer).</summary>
        private void SetFullScreen(bool on, string kind)
        {
            string k = kind == "viz" ? "viz" : "video";
            if (on && _fullScreen && k != _fsKind)
            {
                // Already full screen: switch between video and visualizer in place (e.g. V switches to audio)
                _fsKind = k;
                UpdateYtmPlacement();
                PostShell(_fsKind == "viz" ? "W1z" : "W1v");
                if (_fsKind == "video" && _ytmCtl != null) { try { _ytmCtl.MoveFocus(CoreWebView2MoveFocusReason.Programmatic); } catch { } }
                else _shell.Focus();
                return;
            }
            if (on == _fullScreen)
            {
                // Already in that state: tell the interface again, so it can never stay out of sync
                PostShell(_fullScreen ? (_fsKind == "viz" ? "W1z" : "W1v") : "W0");
                return;
            }
            if (on && !Visible) return;
            Screen fsScreen = Screen.FromControl(this);   // full screen opens where the window (or the mini player) is
            if (on && _mini) { _fsFromMini = true; SetMini(false); }
            // Black cover while the window resizes, so misplaced content is never visible.
            _cover.BackColor = on || _fsKind == "video" ? Color.Black : BackColor;
            _cover.Bounds = new Rectangle(Point.Empty, on ? fsScreen.Bounds.Size : ClientSize);
            _cover.Visible = true;
            _cover.BringToFront();
            _cover.Update();
            SuspendLayout();
            if (on)
            {
                _fsKind = kind == "viz" ? "viz" : "video";
                _prevState = WindowState;
                _prevBounds = WindowState == FormWindowState.Normal ? Bounds : RestoreBounds;
                _fullScreen = true;
                if (WindowState != FormWindowState.Normal) WindowState = FormWindowState.Normal;
                FormBorderStyle = FormBorderStyle.None;
                Bounds = fsScreen.Bounds;
                TopMost = true;
            }
            else
            {
                _fullScreen = false;
                FormBorderStyle = FormBorderStyle.Sizable;
                TopMost = _s.AlwaysOnTop;
                Bounds = _prevBounds;
                if (_prevState == FormWindowState.Maximized) WindowState = _prevState;
            }
            ResumeLayout(true);
            if (!on) ApplyMode();
            UpdateYtmPlacement();
            PostShell(on ? (_fsKind == "viz" ? "W1z" : "W1v") : "W0");
            if (on && _fsKind == "video" && _ytmCtl != null) { try { _ytmCtl.MoveFocus(CoreWebView2MoveFocusReason.Programmatic); } catch { } }
            else _shell.Focus();
            _cover.Bounds = ClientRectangle;
            _cover.BringToFront();
            _coverTimer.Stop();
            _coverTimer.Interval = 1500;
            _coverTimer.Start();
            if (!on && _fsFromMini) { _fsFromMini = false; SetMini(true); }   // back to the mini player it came from
        }

        /// <summary>Removes the black cover shortly after the page reports that it finished resizing.</summary>
        private void RevealSoon()
        {
            if (!_cover.Visible) return;
            _coverTimer.Stop();
            _coverTimer.Interval = 70;
            _coverTimer.Start();
        }

        protected override void OnResize(EventArgs e)
        {
            base.OnResize(e);
            // Back to normal from minimized or maximized: Windows may have used another monitor's scale meanwhile
            // (minimized windows are parked off screen), so check the scale and give the window its size back.
            FormWindowState was = _lastWinState;
            _lastWinState = WindowState;
            if (WindowState == FormWindowState.Normal && was != FormWindowState.Normal && IsHandleCreated && !_fullScreen)
            {
                Size css = _mini ? new Size(MiniW, MiniH) : _lastCss;
                BeginInvoke(new Action(() => ResyncSize(css)));
            }
            else if (IsHandleCreated && WindowState == FormWindowState.Normal && !_fullScreen && !_mini && (_inSizeMove || _selfSize))
                _lastCss = CurrentCssSize();
            if (WindowState == FormWindowState.Minimized && _s != null && _s.MinimizeToTray && Visible && !_quitting)
            {
                // Minimize to tray: disappear from the taskbar
                BeginInvoke(new Action(() => { if (WindowState == FormWindowState.Minimized) { Hide(); UpdateTray(); } }));
            }
            if (IsHandleCreated && WindowState == FormWindowState.Normal && !_fullScreen && !_mini)
            {
                int nc = Height - ClientSize.Height;
                if (nc > 0) _nc = nc;
            }
            if (_ytmHost != null) UpdateYtmPlacement();
        }

        /// <summary>After restoring (from the taskbar or the mini player): use the real monitor scale and the
        /// size, in interface px, that the window had.</summary>
        private void ResyncSize(Size css)
        {
            if (!IsHandleCreated || WindowState == FormWindowState.Minimized) return;
            if (_mini) css = new Size(MiniW, MiniH);   // (the state may have changed since this was scheduled)
            try { int d = GetDpiForWindow(Handle); if (d > 0) _dpi = d; } catch { }
            if (WindowState == FormWindowState.Normal && !_fullScreen && !css.IsEmpty)
            {
                float sc = ScaleFactor;
                SetClientSize(new Size((int)Math.Round(css.Width * sc), (int)Math.Round(css.Height * sc)));
            }
            if (WindowState == FormWindowState.Normal) ApplyMode();   // (ApplyMode would un-maximize the compact bar)
            UpdateYtmPlacement();
        }

        protected override void OnResizeEnd(EventArgs e)
        {
            base.OnResizeEnd(e);
            SaveBounds();
        }

#if !MONO_CHECK
        protected override void OnDpiChanged(DpiChangedEventArgs e)
        {
            base.OnDpiChanged(e);
            BeginInvoke(new Action(ApplyMode));
        }
#endif

        [StructLayout(LayoutKind.Sequential)]
        private struct POINT { public int x, y; }

        [StructLayout(LayoutKind.Sequential)]
        private struct RECT { public int left, top, right, bottom; }

        [StructLayout(LayoutKind.Sequential)]
        private struct MINMAXINFO
        {
            public POINT ptReserved, ptMaxSize, ptMaxPosition, ptMinTrackSize, ptMaxTrackSize;
        }

        protected override void WndProc(ref Message m)
        {
            const int WM_GETMINMAXINFO = 0x0024;
            const int WM_HOTKEY = 0x0312;
            const int WM_COMMAND = 0x0111;

            // Taskbar button (re)created: add the previous / play / next buttons under the preview
            if (m.Msg == Taskbar.ButtonCreatedMsg && Taskbar.ButtonCreatedMsg != 0)
            {
                string L = _s.ResolvedLanguage;
                _taskbar.Init(Handle, Strings.Get(L, "prev"), Strings.Get(L, "playPause"), Strings.Get(L, "stop"), Strings.Get(L, "next"));
                _taskbar.SetPlaying(_playing);
            }
            if (m.Msg == WM_COMMAND && ((m.WParam.ToInt64() >> 16) & 0xFFFF) == 0x1800)   // THBN_CLICKED
            {
                switch ((int)(m.WParam.ToInt64() & 0xFFFF))
                {
                    case Taskbar.IdPrev: Command("prev"); return;
                    case Taskbar.IdPlay: Command("playPause"); return;
                    case Taskbar.IdNext: Command("next"); return;
                    case Taskbar.IdStop: Command("stop"); return;
                }
            }

            if (m.Msg == WM_HOTKEY)
            {
                int hk = m.WParam.ToInt32() - HkFirst;
                if (hk >= 0 && hk < _hotkeyActions.Count) { RunHotkey(_hotkeyActions[hk]); return; }
                switch (m.WParam.ToInt32())
                {
                    case HkPlay: Command("playPause"); break;
                    case HkNext: Command("next"); break;
                    case HkPrev: Command("prev"); break;
                    case HkStop: Command("pause"); break;
                }
                return;
            }

            // Moving to a monitor with a different scale: keep the same size in interface pixels, so the
            // window neither grows nor shrinks between monitors. Windows first asks for the new size
            // (WM_GETDPISCALEDSIZE; while dragging it keeps using that size) and then sends WM_DPICHANGED.
            const int WM_DPICHANGED = 0x02E0, WM_GETDPISCALEDSIZE = 0x02E4;
            if (m.Msg == WM_GETDPISCALEDSIZE && !_fullScreen && WindowState == FormWindowState.Normal && _forceBounds.IsEmpty && m.LParam != IntPtr.Zero)
            {
                int nd = (int)((long)m.WParam & 0xFFFF);
                if (nd > 0)
                {
                    _dpiKeep = KeptCssSize();
                    _dpi = nd;   // from now on, size limits (WM_GETMINMAXINFO) use the new monitor
                    float sc = ScaleFactor;
                    var r = new RECT { right = (int)Math.Round(_dpiKeep.Width * sc), bottom = (int)Math.Round(_dpiKeep.Height * sc) };
                    try { AdjustWindowRectExForDpi(ref r, GetWindowLong(Handle, -16), false, GetWindowLong(Handle, -20), nd); } catch { }
                    Marshal.StructureToPtr(new SIZE { cx = r.right - r.left, cy = r.bottom - r.top }, m.LParam, false);
                    m.Result = (IntPtr)1;
                    return;
                }
            }
            if (m.Msg == WM_DPICHANGED && WindowState == FormWindowState.Minimized)
            {
                // Ignored while minimized (the window is off screen): checked again when it is restored
                m.Result = IntPtr.Zero;
                return;
            }
            if (m.Msg == WM_DPICHANGED)
            {
                int newDpi = (int)((long)m.WParam & 0xFFFF);
                Size css = _dpiKeep;
                _dpiKeep = Size.Empty;
                bool keep = (!css.IsEmpty || (newDpi > 0 && newDpi != _dpi)) && !_fullScreen && WindowState == FormWindowState.Normal;
                if (css.IsEmpty) css = KeptCssSize();
                if (newDpi > 0) _dpi = newDpi;
                base.WndProc(ref m);             // moves the window to the rectangle Windows suggests
                if (_fullScreen) Bounds = Screen.FromHandle(Handle).Bounds;   // full screen always covers its whole monitor
                else if (!_forceBounds.IsEmpty) Bounds = _forceBounds;
                else if (keep)
                {
                    float sc = ScaleFactor;
                    SetClientSize(new Size((int)Math.Round(css.Width * sc), (int)Math.Round(css.Height * sc)));
                }
                return;
            }

            const int WM_MOVING = 0x0216;
            const int WM_EXITSIZEMOVE = 0x0232;
            const int WM_ENTERSIZEMOVE = 0x0231;
            if (m.Msg == WM_ENTERSIZEMOVE)
            {
                _inSizeMove = true;
                MeasureFrameInsets();
                _dragCursor0 = Cursor.Position;
                _dragRect0 = Bounds;
            }
            if (m.Msg == WM_EXITSIZEMOVE) _inSizeMove = false;
            if (m.Msg == WM_MOVING && !_fullScreen && WindowState == FormWindowState.Normal && m.LParam != IntPtr.Zero)
            {
                // Snapping: the visible window border sticks to the work area edges and corners
                var rc = (RECT)Marshal.PtrToStructure(m.LParam, typeof(RECT));
                int w = rc.right - rc.left, h = rc.bottom - rc.top;
                // The proposed position always comes from the cursor, never from the previous (snapped) one:
                // some Windows builds move the drag rectangle by the mouse delta from the last position,
                // so a snapped edge kept pulling the window back and it could not be dragged away.
                if ((Control.MouseButtons & MouseButtons.Left) != 0)   // mouse drag (a keyboard move keeps the system position)
                {
                    Point cur = Cursor.Position;
                    if (_dragRect0.Width != w || _dragRect0.Height != h)
                    {
                        // The size changed (restored from maximized, or another monitor scaling): Windows has just
                        // placed the window under the cursor, so continue from there
                        _dragRect0 = new Rectangle(rc.left, rc.top, w, h);
                        _dragCursor0 = cur;
                    }
                    else
                    {
                        rc.left = _dragRect0.Left + cur.X - _dragCursor0.X;
                        rc.top = _dragRect0.Top + cur.Y - _dragCursor0.Y;
                        rc.right = rc.left + w; rc.bottom = rc.top + h;
                    }
                }
                int vl = rc.left + _inset.Left, vt = rc.top + _inset.Top, vr = rc.right - _inset.Right, vb = rc.bottom - _inset.Bottom;
                Rectangle wa = Screen.FromRectangle(Rectangle.FromLTRB(vl, vt, vr, vb)).WorkingArea;
                int snap = (int)(18 * DpiScale);
                if (Math.Abs(vl - wa.Left) < snap) rc.left = wa.Left - _inset.Left;
                else if (Math.Abs(vr - wa.Right) < snap) rc.left = wa.Right + _inset.Right - w;
                if (Math.Abs(vt - wa.Top) < snap) rc.top = wa.Top - _inset.Top;
                else if (Math.Abs(vb - wa.Bottom) < snap) rc.top = wa.Bottom + _inset.Bottom - h;
                rc.right = rc.left + w; rc.bottom = rc.top + h;
                Marshal.StructureToPtr(rc, m.LParam, false);
                base.WndProc(ref m);
                m.Result = (IntPtr)1;
                return;
            }

            const int WM_SIZING = 0x0214;
            if (m.Msg == WM_SIZING && !_fullScreen && !_mini && m.LParam != IntPtr.Zero)
            {
                var rc = (RECT)Marshal.PtrToStructure(m.LParam, typeof(RECT));
                float scs = ScaleFactor;
                int edge = m.WParam.ToInt32();   // 1 left, 2 right, 3 top, 4 top-left, 5 top-right, 6 bottom, 7 bottom-left, 8 bottom-right
                int magnet = (int)(MagnetDip * scs);
                // Width magnet: coming back toward the minimum width, the edge sticks to it
                if (edge != 3 && edge != 6)
                {
                    int ncx = Width - ClientSize.Width;
                    int target = (int)Math.Round(_minWDip * scs) + ncx;
                    if (Math.Abs((rc.right - rc.left) - target) < magnet)
                    {
                        if (edge == 1 || edge == 4 || edge == 7) rc.left = rc.right - target;
                        else rc.right = rc.left + target;
                    }
                }
                // Height magnet: when the height gets close to the ideal one, use it exactly
                if (_idealDip > 0 && _mode != "compact" && edge != 1 && edge != 2)
                {
                    int ideal = (int)Math.Round(_idealDip * scs) + _nc;
                    if (Math.Abs((rc.bottom - rc.top) - ideal) < magnet)
                    {
                        if (edge == 3 || edge == 4 || edge == 5) rc.top = rc.bottom - ideal;
                        else rc.bottom = rc.top + ideal;
                    }
                }
                Marshal.StructureToPtr(rc, m.LParam, false);
                m.Result = (IntPtr)1;
                base.WndProc(ref m);
                return;
            }

            base.WndProc(ref m);
            if (m.Msg == WM_GETMINMAXINFO && !_fullScreen && !_mini && m.LParam != IntPtr.Zero)
            {
                // Size limits: in compact mode the height is fixed (bar only).
                var mmi = (MINMAXINFO)Marshal.PtrToStructure(m.LParam, typeof(MINMAXINFO));
                float sc = ScaleFactor;
                int barPx = (int)Math.Round(_barDip * sc);
                mmi.ptMinTrackSize.x = Math.Max(mmi.ptMinTrackSize.x, (int)Math.Round(_minWDip * sc) + (Width - ClientSize.Width));
                if (_mode == "compact")
                {
                    mmi.ptMinTrackSize.y = barPx + _nc;
                    mmi.ptMaxTrackSize.y = barPx + _nc;
                    // Maximized bar: full width of the monitor the window is on, bar height, at the top of its
                    // work area. Set explicitly because Windows only adapts the maximized size and position to
                    // the current monitor (and its scale) when they are left untouched.
                    try
                    {
                        Screen scr = Screen.FromHandle(Handle);
                        Rectangle wa = scr.WorkingArea, mon = scr.Bounds;
                        int fx = GetSystemMetricsForDpi(32, _dpi) + GetSystemMetricsForDpi(92, _dpi);   // SM_CXSIZEFRAME + SM_CXPADDEDBORDER
                        int fy = GetSystemMetricsForDpi(33, _dpi) + GetSystemMetricsForDpi(92, _dpi);   // SM_CYSIZEFRAME + SM_CXPADDEDBORDER
                        int cap = GetSystemMetricsForDpi(4, _dpi);                                       // SM_CYCAPTION
                        mmi.ptMaxPosition.x = wa.Left - mon.Left - fx;
                        mmi.ptMaxPosition.y = wa.Top - mon.Top - fy;
                        mmi.ptMaxSize.x = wa.Width + 2 * fx;
                        mmi.ptMaxSize.y = barPx + cap + 2 * fy;
                        mmi.ptMaxTrackSize.x = Math.Max(mmi.ptMaxTrackSize.x, mmi.ptMaxSize.x);
                    }
                    catch { mmi.ptMaxSize.y = barPx + _nc; }
                }
                else
                {
                    mmi.ptMinTrackSize.y = barPx + (int)(MinContentDip * sc) + _nc;
                }
                Marshal.StructureToPtr(mmi, m.LParam, false);
            }
        }

        private float ScaleFactor
        {
            get
            {
                // physical px per interface CSS px (monitor DPI × chosen size)
                return _dpi / 96f * (_mini ? 1f : (float)_s.Zoom);   // the mini player keeps its size at any interface size
            }
        }

        /// <summary>Restores the saved window position and size, or centers the window.</summary>
        private void RestoreLocation()
        {
            Rectangle wa = Screen.PrimaryScreen.WorkingArea;
            if (_s.X != int.MinValue && _s.Y != int.MinValue)
            {
                var r = new Rectangle(_s.X, _s.Y, Width, Math.Max(Height, 80));
                foreach (Screen sc in Screen.AllScreens)
                {
                    if (sc.WorkingArea.IntersectsWith(r))
                    {
                        Location = new Point(_s.X, _s.Y);
                        return;
                    }
                }
            }
            Location = new Point(wa.Left + (wa.Width - Width) / 2, wa.Top + (wa.Height - Height) / 3);
        }

        /// <summary>Resizes without leaving the screen (e.g. at 200 %): if it does not fit, it shrinks
        /// to the work area and is then moved inside it.</summary>
        private void SetClientFitted(int w, int h)
        {
            Rectangle wa = Screen.FromControl(this).WorkingArea;
            int ncw = Width - ClientSize.Width, nch = Height - ClientSize.Height;
            w = Math.Min(w, wa.Width - ncw);
            h = Math.Min(h, wa.Height - nch);
            SetClientSize(new Size(w, h));
            KeepOnScreen();
        }

        /// <summary>Moves the window back inside the work area if part of it is outside.</summary>
        private void KeepOnScreen()
        {
            Rectangle wa = Screen.FromControl(this).WorkingArea;
            int top = Top, left = Left;
            if (Bottom > wa.Bottom) top = Math.Max(wa.Top, wa.Bottom - Height);
            if (Right > wa.Right) left = Math.Max(wa.Left, wa.Right - Width);
            if (top < wa.Top) top = wa.Top;
            if (left < wa.Left) left = wa.Left;
            if (top != Top || left != Left) Location = new Point(left, top);
        }

        /// <summary>Remembers the window position and size (normal state only).</summary>
        private void SaveBounds()
        {
            if (!IsHandleCreated || _fullScreen || _mini || WindowState != FormWindowState.Normal || !Visible) return;
            float sc = ScaleFactor;
            _s.X = Left;
            _s.Y = Top;
            _s.Width = Math.Max(_minWDip, (int)Math.Round(ClientSize.Width / sc));
            if (_mode != "compact")
                _s.ExpandedHeight = Math.Max(320, (int)Math.Round(ClientSize.Height / sc));
            _dirty = true;
        }

        // ------------------------------------------------------------------ Global media keys

        private const int HkPlay = 0xB301, HkNext = 0xB001, HkPrev = 0xB101, HkStop = 0xB201;

        [DllImport("user32.dll")]
        private static extern bool RegisterHotKey(IntPtr hWnd, int id, uint fsModifiers, uint vk);

        [DllImport("user32.dll")]
        private static extern bool UnregisterHotKey(IntPtr hWnd, int id);

        /// <summary>Registers or unregisters the global media key hotkeys.</summary>
        private void ApplyMediaKeys()
        {
            if (!IsHandleCreated) return;
            int[] ids = { HkPlay, HkNext, HkPrev, HkStop };
            uint[] vks = { 0xB3, 0xB0, 0xB1, 0xB2 };   // VK_MEDIA_PLAY_PAUSE, NEXT, PREV, STOP
            for (int i = 0; i < ids.Length; i++)
            {
                try { UnregisterHotKey(Handle, ids[i]); } catch { }
                if (_s.MediaKeys)
                {
                    try { RegisterHotKey(Handle, ids[i], 0x4000 /* MOD_NOREPEAT */, vks[i]); } catch { }
                }
            }
        }

        // ------------------------------------------------------------------ Global shortcuts chosen by the user

        private const int HkFirst = 0xB400;
        private readonly List<string> _hotkeyActions = new List<string>();   // registered ones; the position gives the id
        private readonly List<string> _hotkeysBusy = new List<string>();     // the ones another app already has
        private bool _hotkeysPaused;

        [DllImport("user32.dll")]
        private static extern IntPtr GetForegroundWindow();

        /// <summary>Registers the shortcuts of the settings, and notes the ones that Windows refuses.</summary>
        private void ApplyHotkeys()
        {
            if (!IsHandleCreated) return;
            for (int i = 0; i < _hotkeyActions.Count; i++) UnregisterHotKey(Handle, HkFirst + i);
            _hotkeyActions.Clear();
            _hotkeysBusy.Clear();
            if (!_s.Hotkeys || _hotkeysPaused) return;
            foreach (string item in _s.HotkeyList.Split(new[] { ',' }, StringSplitOptions.RemoveEmptyEntries))
            {
                string[] p = item.Split(':', '-');   // action:modifiers-key
                uint mods = uint.Parse(p[1], CultureInfo.InvariantCulture), vk = uint.Parse(p[2], CultureInfo.InvariantCulture);
                if (mods == 0 || mods > 15 || vk == 0 || vk > 255) continue;
                if (!p[0].StartsWith("vol", StringComparison.Ordinal)) mods |= 0x4000;   // MOD_NOREPEAT: only the volume repeats while held
                if (RegisterHotKey(Handle, HkFirst + _hotkeyActions.Count, mods, vk)) _hotkeyActions.Add(p[0]);
                else _hotkeysBusy.Add(p[0]);
            }
        }

        private void RunHotkey(string action)
        {
            if (action != "show") { Command(action); return; }
            // In front: hides. Behind other windows, minimized or in the tray: comes to the front
            if (Visible && WindowState != FormWindowState.Minimized && GetForegroundWindow() == Handle) HideToTray();
            else ShowFromTray();
        }

        // ------------------------------------------------------------------ YouTube Music: navigation

        /// <summary>True for the hosts allowed inside the app (YouTube Music and Google sign-in).</summary>
        private static readonly System.Text.RegularExpressions.Regex GoogleHostRx =
            new System.Text.RegularExpressions.Regex(@"^([a-z0-9-]+\.)*google\.(com|[a-z]{2}|com\.[a-z]{2}|co\.[a-z]{2})$");

        private static bool IsAllowedHost(string url)
        {
            Uri u;
            if (!Uri.TryCreate(url, UriKind.Absolute, out u)) return false;
            if (u.Scheme != "https") return false;
            string h = u.Host.ToLowerInvariant();
            if (h == "youtube.com" || h.EndsWith(".youtube.com")) return true;
            if (h.EndsWith(".gstatic.com") || h.EndsWith(".googleusercontent.com")) return true;
            // google.com and its country domains (google.com.pe, google.co.uk, google.de...), including subdomains
            return GoogleHostRx.IsMatch(h);
        }

        private void OnYtmNavigationStarting(object sender, CoreWebView2NavigationStartingEventArgs e)
        {
            // Only YouTube Music and the Google sign-in stay inside the app; everything else opens in the browser.
            if (!IsAllowedHost(e.Uri))
            {
                e.Cancel = true;
                OpenExternal(e.Uri);
            }
        }

        private void OnYtmNewWindow(object sender, CoreWebView2NewWindowRequestedEventArgs e)
        {
            e.Handled = true;
            if (e.Uri != null && e.Uri.StartsWith(YtmUrl, StringComparison.OrdinalIgnoreCase))
                Ytm.Navigate(e.Uri);
            else
                OpenExternal(e.Uri);
        }

        private void OnYtmProcessFailed(object sender, CoreWebView2ProcessFailedEventArgs e)
        {
            if (e.ProcessFailedKind == CoreWebView2ProcessFailedKind.BrowserProcessExited) Recover(RestartWebViews, true);
            else if (e.ProcessFailedKind == CoreWebView2ProcessFailedKind.RenderProcessExited) Recover(ReloadYtm);
            else if (e.ProcessFailedKind == CoreWebView2ProcessFailedKind.RenderProcessUnresponsive)
            {
                // Told every few seconds while the page does not answer. Once can be a busy moment; twice in a row, it is stuck
                bool again = (DateTime.UtcNow - _stuckAt).TotalSeconds < 45;
                _stuckAt = again ? DateTime.MinValue : DateTime.UtcNow;
                if (again) Recover(ReloadYtm);
            }
        }

        private void OnShellProcessFailed(object sender, CoreWebView2ProcessFailedEventArgs e)
        {
            if (e.ProcessFailedKind == CoreWebView2ProcessFailedKind.BrowserProcessExited) Recover(RestartWebViews, true);
            else if (e.ProcessFailedKind == CoreWebView2ProcessFailedKind.RenderProcessExited) Recover(ReloadShell);
        }

        // ---- Recovery when a part of WebView2 closes unexpectedly
        private readonly List<DateTime> _failures = new List<DateTime>();
        private DateTime _stuckAt;
        private bool _restarting;
        private bool _goOn;                 // music was playing when everything closed: it goes on afterwards

        /// <summary>Runs a repair out of the event that told the failure. Soon the first times; if it keeps failing, once every 30 s.</summary>
        private async void Recover(Action repair, bool all = false)
        {
            if (_quitting || IsDisposed) return;
            if (_restarting) return;            // everything is about to start again: it covers the rest
            if (all) _restarting = true;        // (both web views tell the same failure)
            DateTime now = DateTime.UtcNow;
            _failures.RemoveAll(t => (now - t).TotalMinutes > 2);
            _failures.Add(now);
            await Task.Delay(_failures.Count <= 4 ? 300 : 30000);
            if (_quitting || IsDisposed || (_restarting && !all)) return;
            _restarting = false;
            try { repair(); } catch { }
        }

        /// <summary>YouTube Music again, on the last song and second; it goes on playing if it was.</summary>
        private void ReloadYtm()
        {
            if (Ytm == null) return;
            Ytm.Navigate(StartUrl(_playing || _goOn));
            _goOn = false;
        }

        private void ReloadShell()
        {
            ResetShellState();
            _shell.CoreWebView2.Navigate("https://" + ShellHost + "/index.html");
        }

        /// <summary>The interface starts as the bar only, so the window goes back to that too.</summary>
        private void ResetShellState()
        {
            if (_fullScreen) SetFullScreen(false, _fsKind);
            if (_mini) SetMini(false);
            _shellReady = false;
            _pip = false;
            _hotkeysPaused = false;
            ApplyHotkeys();
            SetMode("compact");
        }

        /// <summary>The whole WebView2 closed: both web views are made again.</summary>
        private void RestartWebViews()
        {
            if (_loginForm != null) _loginForm.Close();
            if (_playing) _goOn = true;
            CoreWebView2Controller old = _ytmCtl;
            _ytmCtl = null;
            _env = null;
            ResetShellState();
            WebView2 oldShell = _shell;
            CreateShell();
            Controls.Remove(oldShell);
            try { oldShell.Dispose(); } catch { }
            try { if (old != null) old.Close(); } catch { }
            _ = _shell.Handle;                  // also when the window is in the tray
            ApplyThemeColors();
            _ytmHost.SendToBack();
            _ = InitAsync();
        }

        /// <summary>Opens a link in the default browser.</summary>
        private static void OpenExternal(string url)
        {
            Uri u;
            if (string.IsNullOrEmpty(url) || !Uri.TryCreate(url, UriKind.Absolute, out u)) return;
            if (u.Scheme != "https" && u.Scheme != "http") return;
            try { Process.Start(new ProcessStartInfo(u.AbsoluteUri) { UseShellExecute = true }); } catch { }
        }

        // ------------------------------------------------------------------ Theme

        /// <summary>Applies the light/dark/system theme to the window and the web views.</summary>
        private void ApplyTheme()
        {
            ApplyColorScheme();
            ApplyThemeColors();
            ApplyTitleBarTheme();
        }

        private void ApplyColorScheme()
        {
            if (_shell == null || _shell.CoreWebView2 == null) return;
            CoreWebView2PreferredColorScheme cs = CoreWebView2PreferredColorScheme.Auto;
            if (_s.Theme == "dark") cs = CoreWebView2PreferredColorScheme.Dark;
            else if (_s.Theme == "light") cs = CoreWebView2PreferredColorScheme.Light;
            try { _shell.CoreWebView2.Profile.PreferredColorScheme = cs; } catch { }
        }

        private void ApplyThemeColors()
        {
            // Must match --bg in web/style.css to avoid a flash on startup.
            Color bg = _s.IsDark ? Color.FromArgb(0x14, 0x14, 0x18) : Color.FromArgb(0xF5, 0xF5, 0xF7);
            BackColor = bg;
            if (_shell != null) _shell.DefaultBackgroundColor = bg;
        }

        [DllImport("dwmapi.dll")]
        private static extern int DwmSetWindowAttribute(IntPtr hwnd, int attr, ref int attrValue, int attrSize);

        private void ApplyTitleBarTheme()
        {
            if (!IsHandleCreated) return;
            try
            {
                int dark = _s.IsDark ? 1 : 0;
                DwmSetWindowAttribute(Handle, 20 /* DWMWA_USE_IMMERSIVE_DARK_MODE */, ref dark, 4);
            }
            catch { }
        }

        private void OnUserPreferenceChanged(object sender, UserPreferenceChangedEventArgs e)
        {
            if (e.Category == UserPreferenceCategory.General && _s.Theme == "system" && IsHandleCreated)
                BeginInvoke(new Action(ApplyTheme));
        }

        // ------------------------------------------------------------------ System tray

        /// <summary>Creates the tray icon and its menu (player commands, show/hide, quit).</summary>
        private void BuildTray()
        {
            _menu = new ContextMenuStrip();
            _menu.ShowImageMargin = false;
            _miPlay = new ToolStripMenuItem();
            _miPlay.Click += (s, e) => Command("playPause");
            _miStop = new ToolStripMenuItem();
            _miStop.Click += (s, e) => Command("stop");
            _miPrev = new ToolStripMenuItem();
            _miPrev.Click += (s, e) => Command("prev");
            _miNext = new ToolStripMenuItem();
            _miNext.Click += (s, e) => Command("next");
            _miShow = new ToolStripMenuItem();
            _miShow.Click += (s, e) => ToggleWindow();
            _miUpdate = new ToolStripMenuItem();
            _miUpdate.Click += (s, e) => { ShowFromTray(); InstallUpdate(); };
            _miQuit = new ToolStripMenuItem();
            _miQuit.Click += (s, e) => Quit();
            _menu.Items.AddRange(new ToolStripItem[] { _miPlay, _miStop, _miPrev, _miNext, new ToolStripSeparator(), _miShow, _miUpdate, _miQuit });
            _menu.Opening += (s, e) =>
            {
                UpdateTray();
                MenuTheme.Apply(_menu, TrayMenuColors());
            };

            _tray = new NotifyIcon();
            _tray.Icon = LoadIcon(SystemInformation.SmallIconSize);
            _tray.Text = "Michiamp";
            _tray.ContextMenuStrip = _menu;
            _tray.MouseClick += (s, e) => { if (e.Button == MouseButtons.Left) ToggleWindow(); };
            _tray.BalloonTipClicked += OnBalloonClicked;
            _tray.Visible = true;
            UpdateTray();
        }

        private float DpiScale { get { return _dpi / 96f; } }

        /// <summary>Refreshes the tray menu texts and tooltip.</summary>
        private void UpdateTray()
        {
            if (_tray == null) return;
            string L = _s.ResolvedLanguage;
            _miShow.Text = Strings.Get(L, Visible && WindowState != FormWindowState.Minimized ? "hide" : "show");
            _miQuit.Text = Strings.Get(L, "quit");
            UpdateTrayUpdate(L);
            _miPlay.Text = Strings.Get(L, "playPause");
            _miStop.Text = Strings.Get(L, "stop");
            _miPrev.Text = Strings.Get(L, "prev");
            _miNext.Text = Strings.Get(L, "next");
            _miStop.Enabled = _miPrev.Enabled = _miNext.Enabled = _trTitle.Length > 0;
            _taskbar.SetTexts(Strings.Get(L, "prev"), Strings.Get(L, "playPause"), Strings.Get(L, "stop"), Strings.Get(L, "next"));
            // Standard Windows tooltip: the current song
            string tip = string.IsNullOrEmpty(_nowText) ? "Michiamp" : "Michiamp\n" + _nowText;
            try { _tray.Text = Truncate(tip, 63); } catch { }
        }

        // ------------------------------------------------------------------ Taskbar progress

        private static readonly System.Text.RegularExpressions.Regex TimeRx = new System.Text.RegularExpressions.Regex("\"time\":([0-9.]+)");
        private static readonly System.Text.RegularExpressions.Regex DurRx = new System.Text.RegularExpressions.Regex("\"dur\":([0-9.]+)");

        /// <summary>Shows the song progress on the taskbar button (at most twice per second).</summary>
        private void UpdateTaskbarProgress()
        {
            if ((DateTime.UtcNow - _taskbarAt).TotalMilliseconds < 500) return;
            _taskbarAt = DateTime.UtcNow;
            string st = _lastState ?? "";
            double t = 0, d = 0;
            var mt = TimeRx.Match(st); var md = DurRx.Match(st);
            if (mt.Success) double.TryParse(mt.Groups[1].Value, NumberStyles.Float, CultureInfo.InvariantCulture, out t);
            if (md.Success) double.TryParse(md.Groups[1].Value, NumberStyles.Float, CultureInfo.InvariantCulture, out d);
            _taskbar.SetProgress(t, d, !string.IsNullOrEmpty(_trTitle));
        }

        private Color _thBg = Color.Empty, _thFg, _thAccent;
        private string _themeCsv;
        /// <summary>Receives the theme colors from the interface for the native menus.</summary>
        private void ApplyPopupColors(string csv)
        {
            _themeCsv = csv;
            string[] c = csv.Split(',');
            Func<int, Color, Color> col = (i, d) => { try { return c.Length > i && c[i].Trim().StartsWith("#") ? ColorTranslator.FromHtml(c[i].Trim()) : d; } catch { return d; } };
            _thBg = col(0, Color.FromArgb(0x1d, 0x1d, 0x23));
            _thFg = col(1, Color.FromArgb(0xf2, 0xf2, 0xf5));
            _thAccent = col(3, Color.FromArgb(0x9b, 0x8c, 0xff));
            SendYtm("colors|" + csv);   // accent color for the full screen video controls
        }

        private MenuColors TrayMenuColors()
        {
            return _thBg.IsEmpty ? new MenuColors(_s.IsDark) : new MenuColors(_thBg, _thFg, _thAccent);
        }

        // ------------------------------------------------------------------ Google sign-in (separate window)

        private const string LoginUrl = "https://accounts.google.com/ServiceLogin?service=youtube&passive=true&continue=" +
            "https%3A%2F%2Fwww.youtube.com%2Fsignin%3Faction_handle_signin%3Dtrue%26app%3Ddesktop%26next%3Dhttps%253A%252F%252Fmusic.youtube.com%252F";

        private ShareWindow _share;

        /// <summary>Opens the Google sign-in in a separate window that shares the YouTube Music session.</summary>
        private async void OpenLogin()
        {
            if (_env == null) return;
            if (_loginForm != null && !_loginForm.IsDisposed) { _loginForm.Activate(); return; }
            float sc = DpiScale;
            var f = new Form();
            f.Text = Strings.Get(_s.ResolvedLanguage, "signIn");
            f.Icon = Icon;
            f.StartPosition = FormStartPosition.CenterScreen;
            f.ClientSize = new Size((int)(480 * sc), (int)(680 * sc));
            f.MinimizeBox = false;
            f.BackColor = _s.IsDark ? Color.FromArgb(0x14, 0x14, 0x18) : Color.White;
            var wv = new WebView2();
            wv.Dock = DockStyle.Fill;
            wv.DefaultBackgroundColor = f.BackColor;
            f.Controls.Add(wv);
            // Address bar: always shows which site is really on screen (only to read, it cannot be typed in)
            var address = new Label();
            address.Dock = DockStyle.Top;
            address.Height = (int)(34 * sc);
            address.Padding = new Padding((int)(12 * sc), 0, (int)(12 * sc), 0);
            address.TextAlign = ContentAlignment.MiddleLeft;
            address.AutoEllipsis = true;
            address.UseMnemonic = false;
            address.Font = new Font("Segoe UI", 9.5f * sc * 96f / 72f, FontStyle.Regular, GraphicsUnit.Pixel);
            address.BackColor = _s.IsDark ? Color.FromArgb(0x24, 0x24, 0x2B) : Color.FromArgb(0xEC, 0xEC, 0xF0);
            address.ForeColor = _s.IsDark ? Color.FromArgb(0xE8, 0xE8, 0xEE) : Color.FromArgb(0x20, 0x20, 0x26);
            f.Controls.Add(address);
            _loginForm = f;
            bool signedIn = false;
            f.FormClosed += (s, e) =>
            {
                _loginForm = null;
                if (!signedIn) return;   // closed without signing in: nothing changed, the music keeps playing
                // Signed in: reload YouTube Music with the new session, back on the same song and position
                try { SaveSession(); if (Ytm != null) Ytm.Navigate(StartUrl()); } catch { }
            };
            f.Show(this);
            try
            {
                int dark = _s.IsDark ? 1 : 0;
                DwmSetWindowAttribute(f.Handle, 20, ref dark, 4);
                await wv.EnsureCoreWebView2Async(_env);
                wv.CoreWebView2.Settings.AreDevToolsEnabled = false;
                // Links that ask for another window: Google's stay here, the rest (help, terms...) open in the browser.
                // Moving on to another site in this window is allowed: company accounts sign in on their own page.
                wv.CoreWebView2.NewWindowRequested += (s, e) =>
                {
                    e.Handled = true;
                    if (IsAllowedHost(e.Uri)) wv.CoreWebView2.Navigate(e.Uri); else OpenExternal(e.Uri);
                };
                wv.CoreWebView2.NavigationStarting += (s, e) =>
                {
                    if (!e.Uri.StartsWith("https://", StringComparison.OrdinalIgnoreCase) && e.Uri != "about:blank") e.Cancel = true;
                };
                wv.CoreWebView2.SourceChanged += (s, e) =>
                {
                    // When Google returns to YouTube Music the session is saved: close.
                    Uri u;
                    if (!Uri.TryCreate(wv.CoreWebView2.Source, UriKind.Absolute, out u)) return;
                    if (u.Host == "music.youtube.com") { signedIn = true; f.Close(); return; }
                    if (u.Host.Length == 0) return;
                    f.Text = Strings.Get(_s.ResolvedLanguage, "signIn") + " - " + u.Host;
                    address.Text = "\U0001F512  https://" + u.Host + u.AbsolutePath;
                };
                wv.CoreWebView2.Navigate(LoginUrl);
            }
            catch { f.Close(); }
        }

        /// <summary>Shows or hides the main window (tray icon left click).</summary>
        private void ToggleWindow()
        {
            if (Visible && WindowState != FormWindowState.Minimized) HideToTray();
            else ShowFromTray();
        }

        public void ShowFromTray()
        {
            Show();
            if (WindowState == FormWindowState.Minimized) WindowState = FormWindowState.Normal;
            Activate();
            UpdateTray();
        }

        /// <summary>Hides the window but keeps the music playing.</summary>
        private void HideToTray()
        {
            if (_fullScreen) SetFullScreen(false, _fsKind);
            SaveBounds();
            SaveSession();
            Hide();
            UpdateTray();
            if (!_s.TrayHintShown)
            {
                _s.TrayHintShown = true;
                _s.Save();
                _updBalloon = false;
                _tray.ShowBalloonTip(3000, "Michiamp", Strings.Get(_s.ResolvedLanguage, "trayHint"), ToolTipIcon.Info);
            }
        }

        /// <summary>Exits the application for real (not just to the tray).</summary>
        private void Quit()
        {
            _quitting = true;
            Close();
        }

        protected override void OnFormClosing(FormClosingEventArgs e)
        {
            if (!_quitting && e.CloseReason == CloseReason.UserClosing && _s.CloseToTray)
            {
                e.Cancel = true;
                HideToTray();
                return;
            }
            if (_fullScreen) SetFullScreen(false, _fsKind);
            SaveBounds();
            SaveSession();
            base.OnFormClosing(e);
        }

        protected override void OnFormClosed(FormClosedEventArgs e)
        {
            SystemEvents.UserPreferenceChanged -= OnUserPreferenceChanged;
            _saveTimer.Stop();
            _coverTimer.Stop();
            if (_updTimer != null) _updTimer.Stop();
            if (_updCancel != null) _updCancel.Cancel();
            _taskbar.Dispose();
            try { if (_ytmCtl != null) _ytmCtl.Close(); } catch { }
            if (_tray != null)
            {
                _tray.Visible = false;
                _tray.Dispose();
            }
            base.OnFormClosed(e);
        }

        // ------------------------------------------------------------------ Utilities

        /// <summary>Loads the app icon at the requested size. It is embedded in the exe, so it works in
        /// single-file builds too; the loose Assets\app.ico file is only a fallback.</summary>
        private static Icon LoadIcon(Size size)
        {
            try
            {
                using (Stream st = typeof(MainForm).Assembly.GetManifestResourceStream("Michiamp.app.ico"))
                {
                    if (st != null) return size.IsEmpty ? new Icon(st) : new Icon(st, size);
                }
            }
            catch { }
            try
            {
                string p = Path.Combine(AppContext.BaseDirectory, "Assets", "app.ico");
                if (File.Exists(p)) return size.IsEmpty ? new Icon(p) : new Icon(p, size);
            }
            catch { }
            try
            {
                Icon exeIcon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
                if (exeIcon != null) return exeIcon;
            }
            catch { }
            return SystemIcons.Application;
        }

        private static string Truncate(string s, int max)
        {
            if (s == null) return "";
            return s.Length <= max ? s : s.Substring(0, max - 1) + "…";
        }

        /// <summary>Safe JavaScript/JSON string literal.</summary>
        internal static string JsStr(string s)
        {
            var sb = new StringBuilder(s == null ? 2 : s.Length + 2);
            sb.Append('"');
            if (s != null)
            {
                foreach (char c in s)
                {
                    switch (c)
                    {
                        case '\\': sb.Append("\\\\"); break;
                        case '"': sb.Append("\\\""); break;
                        case '\n': sb.Append("\\n"); break;
                        case '\r': sb.Append("\\r"); break;
                        case '\t': sb.Append("\\t"); break;
                        case (char)0x2028: sb.Append("\\u2028"); break;
                        case (char)0x2029: sb.Append("\\u2029"); break;
                        case '<': sb.Append("\\u003c"); break;
                        default:
                            if (c < 0x20) sb.Append("\\u").Append(((int)c).ToString("x4"));
                            else sb.Append(c);
                            break;
                    }
                }
            }
            sb.Append('"');
            return sb.ToString();
        }
    }
}
