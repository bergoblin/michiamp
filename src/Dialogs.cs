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
            Sel = Mix(bg, accent, 0.28);
            Line = Mix(bg, fg, 0.14);
        }

        private static Color Mix(Color a, Color b, double t)
        {
            return Color.FromArgb((int)(a.R + (b.R - a.R) * t), (int)(a.G + (b.G - a.G) * t), (int)(a.B + (b.B - a.B) * t));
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
            text = text.Replace('\u2028', '\n');
            int h;   // as tall as the text needs, measured at 100 % (the form is scaled afterwards)
            using (var f = new Font("Segoe UI", 10f * 96f / 72f, GraphicsUnit.Pixel))
                h = Math.Max(44, TextRenderer.MeasureText(text, f, new Size(340, 0), TextFormatFlags.WordBreak).Height + 6);
            var lbl = new Label { Text = text, AutoSize = false, Left = 16, Top = y, Width = 348, Height = h, ForeColor = fg };
            Controls.Add(lbl);
            y += h + 4;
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
