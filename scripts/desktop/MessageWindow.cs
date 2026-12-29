// InboxPilot's own message window, used by the desktop app and by setup in place of the plain Windows message box. It has
// one heading, one or two short sentences and one or two buttons. Technical details go to the log, never here.
using System;
using System.Drawing;
using System.Reflection;
using System.Windows.Forms;

namespace InboxPilotShared
{
    sealed class MessageWindow : Form
    {
        static readonly Color Ink = Color.FromArgb(0x17, 0x3F, 0x50), Body = Color.FromArgb(0x3D, 0x58, 0x66), Danger = Color.FromArgb(0xA0, 0x3A, 0x2C), Line = Color.FromArgb(0xBF, 0xCF, 0xD7);

        MessageWindow(string heading, string text, string yes, string no, bool danger, bool closingIsYes, float scale)
        {
            Func<int, int> px = value => (int)Math.Round(value * scale);
            Text = "InboxPilot";
            FormBorderStyle = FormBorderStyle.FixedDialog;
            MaximizeBox = MinimizeBox = false;
            ShowInTaskbar = true;
            AutoScaleMode = AutoScaleMode.None;
            BackColor = Color.White;
            using (var stream = Assembly.GetExecutingAssembly().GetManifestResourceStream("app.ico")) if (stream != null) Icon = new Icon(stream, 32, 32);

            int width = px(440), pad = px(28), y = px(26);
            var headingFont = new Font("Segoe UI Semibold", 18f * scale, GraphicsUnit.Pixel);
            var bodyFont = new Font("Segoe UI", 14.5f * scale, GraphicsUnit.Pixel);
            foreach (var part in new[] { Tuple.Create(heading, headingFont, Ink, 10), Tuple.Create(text, bodyFont, Body, 24) })
            {
                var size = TextRenderer.MeasureText(part.Item1, part.Item2, new Size(width - pad * 2, int.MaxValue), TextFormatFlags.WordBreak | TextFormatFlags.NoPrefix);
                Controls.Add(new Label { Text = part.Item1, Font = part.Item2, ForeColor = part.Item3, UseMnemonic = false, Bounds = new Rectangle(pad, y, width - pad * 2, size.Height + px(4)) });
                y += size.Height + px(part.Item4);
            }
            int right = width - pad, height = px(38);
            Func<string, bool, DialogResult, Button> add = (label, main, result) =>
            {
                var buttonFont = new Font("Segoe UI Semibold", 14f * scale, GraphicsUnit.Pixel);
                var button = new Button { Text = label, Font = buttonFont, FlatStyle = FlatStyle.Flat, UseMnemonic = false, DialogResult = result, ForeColor = main ? Color.White : Ink, BackColor = main ? (danger ? Danger : Ink) : Color.White };
                button.FlatAppearance.BorderColor = main ? button.BackColor : Line;
                var size = Math.Max(px(96), TextRenderer.MeasureText(label, buttonFont).Width + px(30));
                button.Bounds = new Rectangle(right - size, y, size, height);
                right -= size + px(10);
                Controls.Add(button);
                return button;
            };
            var accept = add(yes, true, DialogResult.OK);
            var cancel = no == null ? accept : add(no, false, DialogResult.No);
            CancelButton = closingIsYes ? accept : cancel;
            // Enter never deletes anything by accident.
            var first = danger ? cancel : accept;
            AcceptButton = first;
            Shown += delegate { first.Focus(); Activate(); };
            ClientSize = new Size(width, y + height + px(24));
        }

        // `closingIsYes`: Esc and the window's own X answer yes, for a question whose yes changes nothing. Windows closing the
        // question at its end does the same.
        static bool Open(IWin32Window owner, string heading, string text, string yes, string no, bool danger, bool closingIsYes = false)
        {
            float scale;
            using (var graphics = Graphics.FromHwnd(owner == null ? IntPtr.Zero : owner.Handle)) scale = Math.Max(1f, graphics.DpiX / 96f);
            using (var window = new MessageWindow(heading, text, yes, no, danger, closingIsYes, scale))
            {
                window.StartPosition = owner == null ? FormStartPosition.CenterScreen : FormStartPosition.CenterParent;
                var answer = owner == null ? window.ShowDialog() : window.ShowDialog(owner);
                return closingIsYes ? answer != DialogResult.No : answer == DialogResult.OK;
            }
        }

        public static void Tell(IWin32Window owner, string heading, string text) { Open(owner, heading, text, "OK", null, false); }
        public static bool Ask(IWin32Window owner, string heading, string text, string yes, string no, bool danger = false, bool closingIsYes = false) { return Open(owner, heading, text, yes, no, danger, closingIsYes); }
    }
}
