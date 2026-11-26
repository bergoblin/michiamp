using System;
using System.Collections.Generic;
using System.Drawing;
using System.Runtime.InteropServices;
using System.Windows.Forms;

namespace Michiamp
{
    /// <summary>Colors for native menus (unlike HTML menus, they are not clipped by the window size).</summary>
    internal sealed class MenuColors : ProfessionalColorTable
    {
        public MenuColors(bool dark)
        {
            UseSystemColors = false;
            Bg = dark ? Color.FromArgb(0x1d, 0x1d, 0x23) : Color.FromArgb(0xff, 0xff, 0xff);
            Fg = dark ? Color.FromArgb(0xf2, 0xf2, 0xf5) : Color.FromArgb(0x17, 0x17, 0x1c);
            Sel = dark ? Color.FromArgb(0x35, 0x31, 0x5c) : Color.FromArgb(0xe6, 0xe2, 0xfb);
            Line = dark ? Color.FromArgb(0x2c, 0x2c, 0x34) : Color.FromArgb(0xde, 0xde, 0xe5);
        }

        /// <summary>Colors taken from the selected theme.</summary>
        public MenuColors(Color bg, Color fg, Color accent)
        {
            UseSystemColors = false;
            Bg = bg; Fg = fg;
            Sel = TrayPlayer.Mix(bg, accent, 0.28);
            Line = TrayPlayer.Mix(bg, fg, 0.14);
        }

        public Color Bg { get; private set; }
        public Color Fg { get; private set; }
        public Color Sel { get; private set; }
        public Color Line { get; private set; }

        public override Color ToolStripDropDownBackground { get { return Bg; } }
        public override Color MenuBorder { get { return Line; } }
        public override Color MenuItemBorder { get { return Sel; } }
        public override Color MenuItemSelected { get { return Sel; } }
        public override Color MenuItemSelectedGradientBegin { get { return Sel; } }
        public override Color MenuItemSelectedGradientEnd { get { return Sel; } }
        public override Color MenuItemPressedGradientBegin { get { return Sel; } }
        public override Color MenuItemPressedGradientEnd { get { return Sel; } }
        public override Color ImageMarginGradientBegin { get { return Bg; } }
        public override Color ImageMarginGradientMiddle { get { return Bg; } }
        public override Color ImageMarginGradientEnd { get { return Bg; } }
        public override Color SeparatorDark { get { return Line; } }
        public override Color SeparatorLight { get { return Bg; } }
        public override Color CheckBackground { get { return Sel; } }
        public override Color CheckSelectedBackground { get { return Sel; } }
        public override Color CheckPressedBackground { get { return Sel; } }
    }

    internal static class MenuTheme
    {
        public static void Apply(ToolStrip menu, bool dark)
        {
            Apply(menu, new MenuColors(dark));
        }

        public static void Apply(ToolStrip menu, MenuColors colors)
        {
            menu.Renderer = new ToolStripProfessionalRenderer(colors) { RoundedEdges = false };
            menu.BackColor = colors.Bg;
            menu.ForeColor = colors.Fg;
            menu.Font = new Font("Segoe UI", 9.75f);
            ApplyItems(menu.Items, colors);
        }

        private static void ApplyItems(ToolStripItemCollection items, MenuColors colors)
        {
            foreach (ToolStripItem it in items)
            {
                if (it is ToolStripControlHost) continue;
                it.ForeColor = colors.Fg;
                it.Padding = new Padding(4, 3, 4, 3);
                var mi = it as ToolStripMenuItem;
                if (mi != null && mi.HasDropDownItems)
                {
                    mi.DropDown.BackColor = colors.Bg;
                    mi.DropDown.ForeColor = colors.Fg;
                    ApplyItems(mi.DropDownItems, colors);
                }
            }
        }
    }

    /// <summary>Small dialog that asks for text or a confirmation (app style).</summary>
    internal sealed class PromptForm : Form
    {
        private readonly TextBox _box;

        public string Value { get { return _box == null ? "" : _box.Text.Trim(); } }

        [DllImport("dwmapi.dll")]
        private static extern int DwmSetWindowAttribute(IntPtr hwnd, int attr, ref int attrValue, int attrSize);

        private readonly bool _dark;

        public PromptForm(string text, string def, bool withInput, bool dark, string okText, string cancelText)
        {
            _dark = dark;
            Text = "Michiamp";
            FormBorderStyle = FormBorderStyle.FixedDialog;
            StartPosition = FormStartPosition.CenterParent;
            MinimizeBox = false;
            MaximizeBox = false;
            ShowInTaskbar = false;
            AutoScaleMode = AutoScaleMode.Dpi;
            AutoScaleDimensions = new SizeF(96f, 96f);
            Font = new Font("Segoe UI", 10f);

            Color bg = dark ? Color.FromArgb(0x1d, 0x1d, 0x23) : Color.White;
            Color fg = dark ? Color.FromArgb(0xf2, 0xf2, 0xf5) : Color.FromArgb(0x17, 0x17, 0x1c);
            Color field = dark ? Color.FromArgb(0x14, 0x14, 0x18) : Color.FromArgb(0xf5, 0xf5, 0xf7);
            Color accent = dark ? Color.FromArgb(0x9b, 0x8c, 0xff) : Color.FromArgb(0x6a, 0x58, 0xe8);
            BackColor = bg;
            ForeColor = fg;

            int y = 16;
            var lbl = new Label { Text = text, AutoSize = false, Left = 16, Top = y, Width = 348, Height = 44, ForeColor = fg };
            Controls.Add(lbl);
            y += 48;
            if (withInput)
            {
                _box = new TextBox { Left = 16, Top = y, Width = 348, Text = def ?? "", BackColor = field, ForeColor = fg, BorderStyle = BorderStyle.FixedSingle, MaxLength = 80 };
                Controls.Add(_box);
                y += 40;
            }
            var ok = new Button { Text = okText, DialogResult = DialogResult.OK, Left = 264, Top = y, Width = 100, Height = 32, FlatStyle = FlatStyle.Flat, BackColor = accent, ForeColor = Color.White };
            ok.FlatAppearance.BorderSize = 0;
            var cancel = new Button { Text = cancelText, DialogResult = DialogResult.Cancel, Left = 156, Top = y, Width = 100, Height = 32, FlatStyle = FlatStyle.Flat, BackColor = bg, ForeColor = fg };
            cancel.FlatAppearance.BorderColor = dark ? Color.FromArgb(0x3a, 0x3a, 0x44) : Color.FromArgb(0xd0, 0xd0, 0xd8);
            Controls.Add(ok);
            Controls.Add(cancel);
            AcceptButton = ok;
            CancelButton = cancel;
            ClientSize = new Size(380, y + 48);
        }

        protected override void OnHandleCreated(EventArgs e)
        {
            base.OnHandleCreated(e);
            try { int v = _dark ? 1 : 0; DwmSetWindowAttribute(Handle, 20, ref v, 4); } catch { }
        }

        protected override void OnShown(EventArgs e)
        {
            base.OnShown(e);
            if (_box != null) { _box.Focus(); _box.SelectAll(); }
        }
    }

    /// <summary>Native menu described as text: first line "x,y,tag", then "level\tid\tflags\tlabel".
    /// flags: c = checked, d = disabled, s = separator, h = header.</summary>
    internal static class NativeMenu
    {
        public static ContextMenuStrip Build(string[] lines, int start, Action<string> onPick)
        {
            var menu = new ContextMenuStrip();
            var parents = new List<ToolStripItemCollection> { menu.Items };
            ToolStripMenuItem last = null;
            for (int i = start; i < lines.Length; i++)
            {
                string[] p = lines[i].Split('\t');
                if (p.Length < 4) continue;
                int level;
                if (!int.TryParse(p[0], out level)) level = 0;
                string id = p[1], flags = p[2], label = p[3];
                while (parents.Count > level + 1) parents.RemoveAt(parents.Count - 1);
                if (level > 0 && parents.Count == level && last != null) parents.Add(last.DropDownItems);
                ToolStripItemCollection target = parents[Math.Min(level, parents.Count - 1)];
                if (flags.Contains("s")) { target.Add(new ToolStripSeparator()); continue; }
                var item = new ToolStripMenuItem(label.Replace("&", "&&"));
                item.Checked = flags.Contains("c");
                item.Enabled = !flags.Contains("d");
                if (flags.Contains("h")) { item.Enabled = false; item.Font = new Font("Segoe UI", 8.25f, FontStyle.Bold); }
                if (id.Length > 0)
                {
                    string captured = id;
                    item.Click += (s, e) => onPick(captured);
                }
                target.Add(item);
                last = item;
            }
            return menu;
        }
    }
}

namespace Michiamp
{
    using System.Net.Http;
    using System.Threading.Tasks;

    /// <summary>Compact player shown at the top of the tray icon menu (right click).</summary>
    internal sealed class TrayPlayer : Control
    {
        public Color Bg = Color.FromArgb(0x1d, 0x1d, 0x23), Fg = Color.FromArgb(0xf2, 0xf2, 0xf5), Fg2 = Color.FromArgb(0xa5, 0xa5, 0xb0), Accent = Color.FromArgb(0x9b, 0x8c, 0xff);
        public event Action<string> Command;

        private readonly float _k;
        private readonly PictureBox _art;
        private readonly Label _title, _artist;
        private readonly GlyphButton _prev, _play, _next;
        private readonly Font _small;
        private string _artUrl = "";
        private double _time, _dur;
        private bool _seeking;
        private static readonly HttpClient Http = new HttpClient();

        private int S(double v) { return (int)Math.Round(v * _k); }

        public TrayPlayer(float scale)
        {
            _k = scale;
            SetStyle(ControlStyles.AllPaintingInWmPaint | ControlStyles.OptimizedDoubleBuffer | ControlStyles.UserPaint | ControlStyles.ResizeRedraw, true);
            Size = new Size(S(248), S(92));
            Font = new Font("Segoe UI", 9f);
            _small = new Font("Segoe UI", 7.5f);

            // Row 1: small artwork + title and artist
            _art = new PictureBox { Left = S(8), Top = S(8), Width = S(36), Height = S(36), SizeMode = PictureBoxSizeMode.Zoom };
            _title = new Label { Left = S(52), Top = S(8), Width = S(188), Height = S(18), AutoEllipsis = true, Font = new Font("Segoe UI Semibold", 9f) };
            _artist = new Label { Left = S(52), Top = S(26), Width = S(188), Height = S(16), AutoEllipsis = true, Font = new Font("Segoe UI", 8.25f) };
            // Row 2: previous · play · next
            string iconFont = FontExists("Segoe Fluent Icons") ? "Segoe Fluent Icons" : "Segoe MDL2 Assets";
            _prev = new GlyphButton(this, "\uE892", iconFont, false) { Width = S(26), Height = S(26) };
            _play = new GlyphButton(this, "\uE768", iconFont, true) { Width = S(28), Height = S(28) };
            _next = new GlyphButton(this, "\uE893", iconFont, false) { Width = S(26), Height = S(26) };
            int gap = S(10), x = (Width - (_prev.Width + _play.Width + _next.Width + gap * 2)) / 2;
            foreach (var b in new[] { _prev, _play, _next })
            {
                b.Location = new Point(x, b == _play ? S(46) : S(47));
                x += b.Width + gap;
            }
            _prev.Click += (s, e) => Fire("prev");
            _play.Click += (s, e) => Fire("playPause");
            _next.Click += (s, e) => Fire("next");
            Controls.AddRange(new Control[] { _art, _title, _artist, _prev, _play, _next });
            ApplyColors();
        }

        private void Fire(string cmd) { var h = Command; if (h != null) h(cmd); }

        private static bool FontExists(string name)
        {
            try { using (var f = new Font(name, 10f)) return f.Name == name; } catch { return false; }
        }

        internal static Color Mix(Color a, Color b, double t)
        {
            return Color.FromArgb((int)(a.R + (b.R - a.R) * t), (int)(a.G + (b.G - a.G) * t), (int)(a.B + (b.B - a.B) * t));
        }

        public void ApplyColors()
        {
            BackColor = Bg;
            _title.ForeColor = Fg; _artist.ForeColor = Fg2;
            _title.BackColor = Bg; _artist.BackColor = Bg;
            _art.BackColor = Mix(Bg, Fg, 0.08);
            foreach (var b in new[] { _prev, _play, _next }) { b.BackColor = Bg; b.Invalidate(); }
            Invalidate();
        }

        public void SetTrack(string title, string artist, string art, bool playing, string nothing)
        {
            _title.Text = string.IsNullOrEmpty(title) ? nothing : title;
            _artist.Text = artist ?? "";
            _play.Glyph = playing ? "\uE769" : "\uE768";
            if (art != _artUrl)
            {
                _artUrl = art ?? "";
                _art.Image = null;
                if (IsImageHost(_artUrl)) LoadArt(_artUrl);
            }
        }

        public void SetProgress(double time, double dur)
        {
            if (_seeking) return;
            if (Math.Abs(time - _time) < 0.05 && Math.Abs(dur - _dur) < 0.05) return;
            _time = time; _dur = dur;
            Invalidate(BarArea());
        }

        private static string Fmt(double s)
        {
            if (s < 0 || double.IsNaN(s)) s = 0;
            int t = (int)s;
            return t >= 3600 ? string.Format("{0}:{1:00}:{2:00}", t / 3600, t / 60 % 60, t % 60) : string.Format("{0}:{1:00}", t / 60, t % 60);
        }

        // Row 3: times and progress bar (click or drag to seek)
        private Rectangle BarArea() { return new Rectangle(0, S(76), Width, Height - S(76)); }
        private int X0 { get { return S(8) + S(34) + S(4); } }
        private int X1 { get { return Width - S(8) - S(34) - S(4); } }

        protected override void OnPaint(PaintEventArgs e)
        {
            base.OnPaint(e);
            var g = e.Graphics;
            int y = S(84), h = Math.Max(3, S(3));
            var left = new Rectangle(S(8), y - S(7), S(34), S(14));
            var right = new Rectangle(Width - S(8) - S(34), y - S(7), S(34), S(14));
            TextRenderer.DrawText(g, Fmt(_time), _small, left, Fg2, TextFormatFlags.HorizontalCenter | TextFormatFlags.VerticalCenter | TextFormatFlags.NoPadding);
            TextRenderer.DrawText(g, _dur > 0 ? Fmt(_dur) : "0:00", _small, right, Fg2, TextFormatFlags.HorizontalCenter | TextFormatFlags.VerticalCenter | TextFormatFlags.NoPadding);
            using (var br = new SolidBrush(Mix(Bg, Fg, 0.16))) g.FillRectangle(br, X0, y - h / 2, X1 - X0, h);
            if (_dur > 0)
            {
                int w = (int)((X1 - X0) * Math.Max(0, Math.Min(1, _time / _dur)));
                using (var br = new SolidBrush(Accent)) g.FillRectangle(br, X0, y - h / 2, w, h);
                g.SmoothingMode = System.Drawing.Drawing2D.SmoothingMode.AntiAlias;
                int r = S(4);
                using (var br = new SolidBrush(Fg)) g.FillEllipse(br, X0 + w - r, y - r, r * 2, r * 2);
            }
        }

        private bool OnBar(Point p) { return p.Y >= S(74) && p.X >= X0 - S(4) && p.X <= X1 + S(4) && _dur > 0; }
        private double FracAt(int x) { return Math.Max(0, Math.Min(1, (x - X0) / (double)Math.Max(1, X1 - X0))); }

        protected override void OnMouseDown(MouseEventArgs e)
        {
            base.OnMouseDown(e);
            if (e.Button != MouseButtons.Left || !OnBar(e.Location)) return;
            _seeking = true; Capture = true;
            _time = FracAt(e.X) * _dur; Invalidate(BarArea());
        }

        protected override void OnMouseMove(MouseEventArgs e)
        {
            base.OnMouseMove(e);
            Cursor = OnBar(e.Location) || _seeking ? Cursors.Hand : Cursors.Default;
            if (_seeking) { _time = FracAt(e.X) * _dur; Invalidate(BarArea()); }
        }

        protected override void OnMouseUp(MouseEventArgs e)
        {
            base.OnMouseUp(e);
            if (!_seeking) return;
            _seeking = false; Capture = false;
            Fire("seek:" + FracAt(e.X).ToString("0.0000", System.Globalization.CultureInfo.InvariantCulture));
        }

        /// <summary>Artwork is only downloaded from Google's image servers.</summary>
        private static bool IsImageHost(string url)
        {
            Uri u;
            if (!Uri.TryCreate(url, UriKind.Absolute, out u) || u.Scheme != "https") return false;
            string h = u.Host.ToLowerInvariant();
            return h.EndsWith(".ytimg.com") || h.EndsWith(".googleusercontent.com") || h.EndsWith(".ggpht.com");
        }

        private async void LoadArt(string url)
        {
            try
            {
                byte[] data = await Http.GetByteArrayAsync(url);
                if (url != _artUrl || IsDisposed) return;
                using (var ms = new System.IO.MemoryStream(data)) _art.Image = new Bitmap(Image.FromStream(ms));
            }
            catch { }
        }

        protected override void Dispose(bool disposing)
        {
            if (disposing) _small.Dispose();
            base.Dispose(disposing);
        }
    }

    /// <summary>Glyph button; the primary one (play) is a circle filled with the theme accent color.</summary>
    internal sealed class GlyphButton : Control
    {
        private readonly TrayPlayer _owner;
        private readonly bool _primary;
        private string _glyph;
        private bool _hover;

        public GlyphButton(TrayPlayer owner, string glyph, string font, bool primary)
        {
            _owner = owner; _glyph = glyph; _primary = primary;
            Font = new Font(font, primary ? 10f : 10.5f);
            Cursor = Cursors.Hand;
            SetStyle(ControlStyles.AllPaintingInWmPaint | ControlStyles.OptimizedDoubleBuffer | ControlStyles.UserPaint | ControlStyles.ResizeRedraw, true);
        }

        public string Glyph { get { return _glyph; } set { if (_glyph != value) { _glyph = value; Invalidate(); } } }

        protected override void OnMouseEnter(EventArgs e) { _hover = true; Invalidate(); base.OnMouseEnter(e); }
        protected override void OnMouseLeave(EventArgs e) { _hover = false; Invalidate(); base.OnMouseLeave(e); }

        protected override void OnPaint(PaintEventArgs e)
        {
            var g = e.Graphics;
            g.SmoothingMode = System.Drawing.Drawing2D.SmoothingMode.AntiAlias;
            g.TextRenderingHint = System.Drawing.Text.TextRenderingHint.AntiAliasGridFit;
            g.Clear(_owner.Bg);
            Color fg;
            if (_primary)
            {
                Color fill = _hover ? TrayPlayer.Mix(_owner.Accent, _owner.Fg, 0.18) : _owner.Accent;
                using (var br = new SolidBrush(fill)) g.FillEllipse(br, 1, 1, Width - 3, Height - 3);
                fg = _owner.Bg;
            }
            else fg = _hover ? _owner.Accent : _owner.Fg;
            TextRenderer.DrawText(g, _glyph, Font, ClientRectangle, fg, TextFormatFlags.HorizontalCenter | TextFormatFlags.VerticalCenter | TextFormatFlags.NoPadding);
        }
    }
}
