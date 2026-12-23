using System;
using System.Globalization;
using System.IO;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using System.Windows.Forms;
using Timer = System.Windows.Forms.Timer;

namespace Michiamp
{
    /// <summary>Updates: when to look for them, the notice and the installation. Updater.cs does the work with the files.</summary>
    internal sealed partial class MainForm
    {
        private Updater _updater;               // null: Store version (the Store updates it) or a build without a key
        private Timer _updTimer;
        private string _updState = "idle";      // idle | checking | ready | down | install | fail | nocheck
        private int _updPercent;
        private CancellationTokenSource _updCancel;
        private bool _updChecking, _updAsked;   // a check is running; the user is waiting for it
        private bool _updBalloon;               // the notification on screen is the one of the new version
        private bool _afterUpdate, _playAfterUpdate;
        private ToolStripMenuItem _miUpdate;
        private bool _updTest;                  // --update-from: tests with the files of a folder

        private static Version Current { get { return Updater.Parse(Application.ProductVersion); } }

        /// <summary>The installer left its uninstaller next to the app. The portable version only tells about the update.</summary>
        private static bool Installed { get { return File.Exists(Path.Combine(AppContext.BaseDirectory, "unins000.exe")); } }

        private bool HasUpdate { get { return _updater != null && _s.UpdateFound.Length > 0; } }

        private void InitUpdates(string[] args)
        {
            string from = null;
            foreach (string a in args)
            {
                if (a == "--updated") _afterUpdate = true;
                else if (a == "--play") _playAfterUpdate = true;
                else if (a == "--update-failed") { _afterUpdate = true; _updState = "fail"; }
                else if (a.StartsWith("--update-from=", StringComparison.Ordinal)) from = a.Substring(14);
            }
            // Without a signature that matches the key nothing is installed, so a folder is as safe as GitHub
            _updTest = !string.IsNullOrEmpty(from);
            if (UpdateKey.Public.Length == 0 || StoreApp.IsPackaged) return;
            _updater = new Updater(Path.Combine(StoreApp.DataFolder(false), "Updates"), _updTest ? from : null, UpdateKey.Public, UpdateKey.Reserve);
            if (_s.UpdateFound.Length > 0 && Updater.Parse(_s.UpdateFound) <= Current) _s.UpdateFound = "";   // already installed
            _updTimer = new Timer();
            _updTimer.Interval = _updTest ? 3000 : 15000;       // let the music start first
            _updTimer.Tick += (s, e) =>
            {
                _updTimer.Interval = 30 * 60000;
                if (_updCancel == null) _updater.Clean();
                if (_updTest || UpdateDue()) CheckUpdates(false);
            };
            _updTimer.Start();
        }

        private bool UpdateDue()
        {
            int days = _s.Updates == "daily" ? 1 : _s.Updates == "weekly" ? 7 : _s.Updates == "monthly" ? 30 : 0;
            if (days == 0) return false;
            double past = (DateTime.UtcNow - _s.UpdateLast).TotalHours;
            return past < 0 || past >= days * 24 - 2;           // (2 h less: "daily" is not a bit later every day)
        }

        private void OnUpdateCommand(string arg)
        {
            switch (arg)
            {
                case "check": CheckUpdates(true); break;
                case "go": InstallUpdate(); break;
                case "cancel": if (_updCancel != null) _updCancel.Cancel(); break;
                case "seen":                                    // the notice was closed, or it was there long enough
                    if (_updState == "fail") _updState = _s.UpdateFound.Length > 0 ? "ready" : "idle";
                    _s.UpdateSeen = _s.UpdateFound;
                    _s.Save();
                    SendUpdate();
                    break;
                case "notes":
                    OpenExternal(Updater.Project + (_s.UpdateFound.Length > 0 ? "/releases/tag/v" + _s.UpdateFound : "/releases/latest"));
                    break;
            }
        }

        private void SetUpdate(string state)
        {
            _updState = state;
            if (_quitting || IsDisposed) return;
            SendUpdate();
            UpdateTray();
        }

        /// <summary>Tells the interface how the update goes ("u{...}").</summary>
        private void SendUpdate()
        {
            var ci = CultureInfo.InvariantCulture;
            var sb = new StringBuilder("u{\"state\":").Append(JsStr(_updater == null ? "off" : _updState));
            sb.Append(",\"now\":").Append(JsStr(Application.ProductVersion.Split('+')[0]));
            sb.Append(",\"found\":").Append(JsStr(_s.UpdateFound));
            sb.Append(",\"seen\":").Append(_s.UpdateFound == _s.UpdateSeen ? "true" : "false");
            sb.Append(",\"portable\":").Append(Installed ? "false" : "true");
            sb.Append(",\"percent\":").Append(_updPercent.ToString(ci));
            sb.Append(",\"last\":").Append(_s.UpdateLast == DateTime.MinValue ? "0" :
                ((long)(_s.UpdateLast - new DateTime(1970, 1, 1, 0, 0, 0, DateTimeKind.Utc)).TotalMilliseconds).ToString(ci));
            PostShell(sb.Append('}').ToString());
        }

        /// <summary>Asks for the newest version. By itself (not asked by the user) it says nothing if it fails.</summary>
        private async void CheckUpdates(bool asked)
        {
            if (_updater == null || _updCancel != null || _updState == "install") return;
            if (_updState == "fail" && !asked) return;          // that notice first
            if (asked) { _updAsked = true; SetUpdate("checking"); }
            if (_updChecking) return;
            _updChecking = true;
            bool ok = false;
            try
            {
                Updater.Release r = await _updater.LatestAsync(CancellationToken.None);
                Found(r);
                ok = true;
            }
            catch { }
            _updChecking = false;
            if (_quitting || IsDisposed) return;
            if (_updCancel == null && _updState != "install")   // (not if the user already pressed Update)
                SetUpdate(!ok && _updAsked ? "nocheck" : HasUpdate ? "ready" : "idle");
            _updAsked = false;
            if (ok) TellInTray();
        }

        private void Found(Updater.Release r)
        {
            _s.UpdateFound = r.Version > Current ? r.Text : "";
            _s.UpdateLast = DateTime.UtcNow;
            _s.Save();
        }

        /// <summary>With the window in the tray nobody would see the notice: a Windows notification, once per version.</summary>
        private void TellInTray()
        {
            if (!HasUpdate || Visible || _tray == null || _s.UpdateFound == _s.UpdateTold || _s.UpdateFound == _s.UpdateSeen) return;
            _s.UpdateTold = _s.UpdateFound;
            _s.Save();
            _updBalloon = true;
            _tray.ShowBalloonTip(5000, "Michiamp", string.Format(Strings.Get(_s.ResolvedLanguage, "updateReady"), _s.UpdateFound), ToolTipIcon.Info);
        }

        private void OnBalloonClicked(object sender, EventArgs e)
        {
            if (!_updBalloon) return;
            _updBalloon = false;
            ShowFromTray();
        }

        /// <summary>Downloads the newest version, closes Michiamp and installs it. The portable version opens its page.</summary>
        private async void InstallUpdate()
        {
            if (_updater == null || _updCancel != null || _updState == "install") return;
            if (!Installed) { OnUpdateCommand("notes"); OnUpdateCommand("seen"); return; }
            _updPercent = 0;
            var cancel = _updCancel = new CancellationTokenSource();
            SetUpdate("down");
            try
            {
                Updater.Release r = await _updater.LatestAsync(cancel.Token);     // signed data, and the newest there is
                Found(r);
                if (!HasUpdate) { SetUpdate("idle"); return; }
                SendUpdate();
                string setup = await Task.Run(() => _updater.DownloadAsync(r, done => ShowDownload((int)(done * 100 / r.Size), cancel), cancel.Token));
                if (_quitting || IsDisposed || cancel.IsCancellationRequested) { _updater.Clean(); SetUpdate("ready"); return; }
                SetUpdate("install");
                await Task.Delay(700);                          // time to read it
                Updater.Install(setup, r, _playing ? "/PLAY=1" : "");
                Quit();
            }
            catch
            {
                SetUpdate(cancel.IsCancellationRequested ? "ready" : "fail");
            }
            finally
            {
                _updCancel = null;
                cancel.Dispose();
            }
        }

        private void ShowDownload(int percent, CancellationTokenSource cancel)
        {
            try
            {
                BeginInvoke(new Action(() =>
                {
                    if (percent == _updPercent || _updCancel != cancel || _updState != "down") return;
                    _updPercent = percent;
                    SendUpdate();
                }));
            }
            catch { }     // the window is closing
        }

        private void UpdateTrayUpdate(string language)
        {
            _miUpdate.Visible = HasUpdate;
            _miUpdate.Enabled = _updState == "ready" || _updState == "idle" || _updState == "nocheck" || _updState == "fail";
            if (HasUpdate) _miUpdate.Text = string.Format(Strings.Get(language, "updateTo"), _s.UpdateFound);
        }
    }
}
