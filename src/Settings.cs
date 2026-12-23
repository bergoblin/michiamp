using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Text.RegularExpressions;
using Microsoft.Win32;

namespace Michiamp
{
    /// <summary>Simple settings stored in %APPDATA%\Michiamp\settings.ini (Store version: see StoreApp.DataFolder)</summary>
    internal sealed class Settings
    {
        public const string DefaultEq = "0|0|0,0,0,0,0,0,0,0,0,0|flat";
        public static readonly string[] Qualities = { "auto", "hd1080", "hd720", "large", "medium", "small", "tiny" };

        public string Theme = "system";      // system | dark | light
        public string Language = "auto";     // auto | one of Languages
        public static readonly string[] Languages = { "es", "en", "pt", "fr", "de", "it", "ru", "ja", "zh", "ko" };
        public bool MinimizeToTray = false;
        public int Balance = 0;
        public string Skin = "";             // "" | builtin:file.css | user:file.css
        public bool CloseToTray = false;
        public bool AlwaysOnTop = false;
        public bool TrayHintShown = false;
        public bool Resume = true;           // on startup, continue where playback left off
        public bool MediaKeys = true;        // global media keys
        public bool Hotkeys = false;         // global shortcuts chosen by the user
        public const string DefaultHotkeyList = "playPause:3-80,next:3-39,prev:3-37,stop:3-35,volUp:3-38,volDown:3-40,like:3-76,show:3-77";
        public string HotkeyList = DefaultHotkeyList;   // action:modifiers-key (modifiers: 1 Alt, 2 Ctrl, 4 Shift, 8 Win)
        public string VideoQuality = "auto";
        public static readonly string[] UpdateTimes = { "daily", "weekly", "monthly", "never" };
        public string Updates = "daily";     // how often it looks for a new version
        public DateTime UpdateLast = DateTime.MinValue;   // last time it did (UTC)
        public string UpdateFound = "";      // newer version available
        public string UpdateSeen = "";       // version whose notice was already shown in the window
        public string UpdateTold = "";       // version already told with a Windows notification
        public string Eq = DefaultEq;        // on|preamp|10 bands|preset
        public double Zoom = 1.0;            // interface size: 1, 1.25, 1.5, 2
        public static readonly double[] Zooms = { 1.0, 1.25, 1.5, 2.0 };
        public int X = int.MinValue, Y = int.MinValue;
        public const int DefaultWidth = 570;  // first start: close to the minimum width, which the interface then measures exactly
        public int Width = DefaultWidth;      // logical px (96 dpi)
        public int ExpandedHeight = 600;      // logical px (96 dpi)

        // Last song (to resume)
        public string LastVideoId = "";
        public string LastList = "";
        public double LastTime = 0;

        private const string RunKey = @"Software\Microsoft\Windows\CurrentVersion\Run";
        private const string RunValue = "Michiamp";

        public static string Folder
        {
            get { return StoreApp.DataFolder(true); }
        }

        public static string ThemesFolder
        {
            get { return Path.Combine(Folder, "themes"); }
        }

        public static string LastStatePath
        {
            get { return Path.Combine(Folder, "last.json"); }
        }

        public static string PlaylistsPath
        {
            get { return Path.Combine(Folder, "playlists.json"); }
        }

        private static string FilePath
        {
            get { return Path.Combine(Folder, "settings.ini"); }
        }

        private static readonly Regex IdRx = new Regex("^[A-Za-z0-9_-]{0,64}$");
        private static readonly Regex EqRx = new Regex(@"^[01]\|-?\d+(\.\d+)?\|(-?\d+(\.\d+)?,){9}-?\d+(\.\d+)?\|[a-z0-9_-]{0,24}$");
        private static readonly Regex SkinRx = new Regex(@"^((builtin|user):[^\\/:*?""<>|]+\.css)?$");

        private static readonly Regex VersionRx = new Regex(@"^\d{1,4}(\.\d{1,4}){2,3}$");
        private static readonly Regex HotkeysRx = new Regex(@"^([a-zA-Z]{2,12}:\d{1,2}-\d{1,3}(,(?!$)|$)){0,16}$");

        public static bool IsValidHotkeys(string v) { return v != null && HotkeysRx.IsMatch(v); }
        public static bool IsValidEq(string v) { return v != null && EqRx.IsMatch(v); }
        public static bool IsValidSkin(string v) { return v != null && SkinRx.IsMatch(v); }
        public static bool IsValidId(string v) { return v != null && IdRx.IsMatch(v); }

        public static Settings Load()
        {
            var s = new Settings();
            try
            {
                if (!File.Exists(FilePath)) return s;
                var d = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
                foreach (var line in File.ReadAllLines(FilePath))
                {
                    int i = line.IndexOf('=');
                    if (i > 0) d[line.Substring(0, i).Trim()] = line.Substring(i + 1).Trim();
                }
                string v;
                if (d.TryGetValue("theme", out v) && (v == "system" || v == "dark" || v == "light")) s.Theme = v;
                if (d.TryGetValue("language", out v) && (v == "auto" || Array.IndexOf(Languages, v) >= 0)) s.Language = v;
                s.MinimizeToTray = ReadBool(d, "minimizeToTray", s.MinimizeToTray);
                s.Balance = Math.Max(-100, Math.Min(100, ReadInt(d, "balance", 0)));
                if (d.TryGetValue("skin", out v) && IsValidSkin(v)) s.Skin = v;
                if (s.Skin == "builtin:winamp.css") s.Skin = "builtin:classic-amp.css";   // theme renamed before the first public release
                if (d.TryGetValue("videoQuality", out v) && Array.IndexOf(Qualities, v) >= 0) s.VideoQuality = v;
                if (d.TryGetValue("eq", out v) && IsValidEq(v)) s.Eq = v;
                s.CloseToTray = ReadBool(d, "closeToTray", s.CloseToTray);
                s.AlwaysOnTop = ReadBool(d, "alwaysOnTop", s.AlwaysOnTop);
                s.TrayHintShown = ReadBool(d, "trayHintShown", s.TrayHintShown);
                s.Resume = ReadBool(d, "resume", s.Resume);
                s.MediaKeys = ReadBool(d, "mediaKeys", s.MediaKeys);
                s.Hotkeys = ReadBool(d, "hotkeys", s.Hotkeys);
                if (d.TryGetValue("hotkeyList", out v) && IsValidHotkeys(v)) s.HotkeyList = v;
                s.X = ReadInt(d, "x", s.X);
                s.Y = ReadInt(d, "y", s.Y);
                s.Width = Math.Max(460, ReadInt(d, "width", s.Width));
                s.ExpandedHeight = Math.Max(320, ReadInt(d, "expandedHeight", s.ExpandedHeight));
                if (d.TryGetValue("lastVideoId", out v) && IsValidId(v)) s.LastVideoId = v;
                if (d.TryGetValue("lastList", out v) && IsValidId(v)) s.LastList = v;
                if (d.TryGetValue("updates", out v) && Array.IndexOf(UpdateTimes, v) >= 0) s.Updates = v;
                if (d.TryGetValue("updateFound", out v) && VersionRx.IsMatch(v)) s.UpdateFound = v;
                if (d.TryGetValue("updateSeen", out v) && VersionRx.IsMatch(v)) s.UpdateSeen = v;
                if (d.TryGetValue("updateTold", out v) && VersionRx.IsMatch(v)) s.UpdateTold = v;
                DateTime last;
                if (d.TryGetValue("updateLast", out v) && DateTime.TryParseExact(v, "s", CultureInfo.InvariantCulture, DateTimeStyles.AssumeUniversal | DateTimeStyles.AdjustToUniversal, out last)) s.UpdateLast = last;
                double z;
                if (d.TryGetValue("zoom", out v) && double.TryParse(v, NumberStyles.Float, CultureInfo.InvariantCulture, out z) && Array.IndexOf(Zooms, z) >= 0) s.Zoom = z;
                double t;
                if (d.TryGetValue("lastTime", out v) && double.TryParse(v, NumberStyles.Float, CultureInfo.InvariantCulture, out t) && t >= 0) s.LastTime = t;
            }
            catch { }
            return s;
        }

        private static bool ReadBool(Dictionary<string, string> d, string key, bool def)
        {
            string v;
            return d.TryGetValue(key, out v) ? v == "1" : def;
        }

        private static int ReadInt(Dictionary<string, string> d, string key, int def)
        {
            string v; int r;
            if (d.TryGetValue(key, out v) && int.TryParse(v, NumberStyles.Integer, CultureInfo.InvariantCulture, out r)) return r;
            return def;
        }

        public void Save()
        {
            try
            {
                Directory.CreateDirectory(Folder);
                var ci = CultureInfo.InvariantCulture;
                var lines = new[]
                {
                    "theme=" + Theme,
                    "language=" + Language,
                    "skin=" + Skin,
                    "closeToTray=" + B(CloseToTray),
                    "alwaysOnTop=" + B(AlwaysOnTop),
                    "trayHintShown=" + B(TrayHintShown),
                    "resume=" + B(Resume),
                    "mediaKeys=" + B(MediaKeys),
                    "hotkeys=" + B(Hotkeys),
                    "hotkeyList=" + HotkeyList,
                    "minimizeToTray=" + B(MinimizeToTray),
                    "balance=" + Balance.ToString(ci),
                    "videoQuality=" + VideoQuality,
                    "updates=" + Updates,
                    "updateLast=" + UpdateLast.ToString("s", ci),
                    "updateFound=" + UpdateFound,
                    "updateSeen=" + UpdateSeen,
                    "updateTold=" + UpdateTold,
                    "eq=" + Eq,
                    "zoom=" + Zoom.ToString("0.##", ci),
                    "x=" + X.ToString(ci),
                    "y=" + Y.ToString(ci),
                    "width=" + Width.ToString(ci),
                    "expandedHeight=" + ExpandedHeight.ToString(ci),
                    "lastVideoId=" + LastVideoId,
                    "lastList=" + LastList,
                    "lastTime=" + LastTime.ToString("0.#", ci),
                };
                // Write to a temporary file first so a crash or power loss never leaves a half-written file
                string tmp = FilePath + ".tmp";
                File.WriteAllLines(tmp, lines);
                if (File.Exists(FilePath)) File.Replace(tmp, FilePath, null);
                else File.Move(tmp, FilePath);
            }
            catch { }
        }

        private static string B(bool b) { return b ? "1" : "0"; }

        // ---- Themes (skins) ----

        /// <summary>Theme list as (id, name): built-in ones in web\themes and the user's in %APPDATA%\Michiamp\themes.</summary>
        public static List<KeyValuePair<string, string>> ListSkins()
        {
            var list = new List<KeyValuePair<string, string>>();
            AddSkins(list, Path.Combine(AppContext.BaseDirectory, "web", "themes"), "builtin:");
            AddSkins(list, ThemesFolder, "user:");
            return list;
        }

        private static void AddSkins(List<KeyValuePair<string, string>> list, string dir, string prefix)
        {
            try
            {
                if (!Directory.Exists(dir)) return;
                var files = Directory.GetFiles(dir, "*.css");
                Array.Sort(files, StringComparer.OrdinalIgnoreCase);
                foreach (var f in files)
                {
                    string file = Path.GetFileName(f);
                    if (file.StartsWith("_")) continue;
                    list.Add(new KeyValuePair<string, string>(prefix + file, SkinName(f)));
                }
            }
            catch { }
        }

        private static string SkinName(string path)
        {
            try
            {
                using (var r = new StreamReader(path))
                {
                    for (int i = 0; i < 5; i++)
                    {
                        string line = r.ReadLine();
                        if (line == null) break;
                        var m = Regex.Match(line, @"name:\s*(.+?)\s*(\*/|$)");
                        if (m.Success) return m.Groups[1].Value;
                    }
                }
            }
            catch { }
            return Path.GetFileNameWithoutExtension(path);
        }

        /// <summary>Creates the user themes folder with a sample template (first time only).</summary>
        public static void EnsureThemesFolder()
        {
            try
            {
                string tpl = Path.Combine(AppContext.BaseDirectory, "web", "themes", "_template.css");
                if (Directory.Exists(ThemesFolder))
                {
                    // Early versions created this template with Spanish comments. If the user never changed
                    // it (same CSS once comments are removed), replace it with the current English template.
                    string mine = Path.Combine(ThemesFolder, "my-theme.css");
                    if (File.Exists(mine) && File.Exists(tpl))
                    {
                        string a = File.ReadAllText(mine), b = File.ReadAllText(tpl);
                        if (a != b && CssWithoutComments(a) == CssWithoutComments(b)) File.WriteAllText(mine, b);
                    }
                    return;
                }
                Directory.CreateDirectory(ThemesFolder);
                if (File.Exists(tpl)) File.Copy(tpl, Path.Combine(ThemesFolder, "my-theme.css"), false);
            }
            catch { }
        }

        /// <summary>CSS without comments or whitespace, to compare two theme files by what they actually do.</summary>
        private static string CssWithoutComments(string css)
        {
            css = Regex.Replace(css, @"/\*.*?\*/", "", RegexOptions.Singleline);
            return Regex.Replace(css, @"\s+", "");
        }

        // ---- Start with Windows (registry HKCU\...\Run; the Store version uses a startup task) ----

        public static bool AutoStart
        {
            get
            {
                if (StoreApp.IsPackaged) return StoreApp.AutoStart;
                try
                {
                    using (var k = Registry.CurrentUser.OpenSubKey(RunKey, false))
                        return k != null && k.GetValue(RunValue) != null;
                }
                catch { return false; }
            }
            set
            {
                if (StoreApp.IsPackaged) { StoreApp.AutoStart = value; return; }
                try
                {
                    using (var k = Registry.CurrentUser.CreateSubKey(RunKey))
                    {
                        if (value) k.SetValue(RunValue, "\"" + System.Windows.Forms.Application.ExecutablePath + "\" --tray");
                        else k.DeleteValue(RunValue, false);
                    }
                }
                catch { }
            }
        }

        /// <summary>Effective language ("auto" resolves to the Windows language).</summary>
        public string ResolvedLanguage
        {
            get
            {
                if (Language != "auto") return Language;
                string two = CultureInfo.CurrentUICulture.TwoLetterISOLanguageName;
                return Array.IndexOf(Languages, two) >= 0 ? two : "en";
            }
        }

        /// <summary>True when the effective theme is dark.</summary>
        public bool IsDark
        {
            get
            {
                if (Theme == "dark") return true;
                if (Theme == "light") return false;
                try
                {
                    using (var k = Registry.CurrentUser.OpenSubKey(@"Software\Microsoft\Windows\CurrentVersion\Themes\Personalize", false))
                    {
                        object v = k == null ? null : k.GetValue("AppsUseLightTheme");
                        if (v is int) return (int)v == 0;
                    }
                }
                catch { }
                return true;
            }
        }
    }
}
