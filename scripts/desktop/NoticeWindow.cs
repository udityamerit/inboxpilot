// The notice shown while an application waits to go out: a small card of InboxPilot's own above the clock, with Open and
// Cancel. A plain Windows notification has no buttons of its own for an app that is not in the Store. The card never takes
// the keyboard, leaves by itself, and stays as long as the pointer is on it.
using System;
using System.Collections.Generic;
using System.Drawing;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Windows.Forms;

namespace InboxPilotDesktop
{
    sealed class NoticeWindow : Form
    {
        static readonly Color Ink = Color.FromArgb(0x17, 0x3F, 0x50), Body = Color.FromArgb(0x3D, 0x58, 0x66), Edge = Color.FromArgb(0xBF, 0xCF, 0xD7), Accent = Color.FromArgb(0x28, 0x73, 0x6B);
        static readonly List<NoticeWindow> Cards = new List<NoticeWindow>();
        const int SecondsShown = 20;
        readonly Label heading, text;
        readonly Button open, cancel;
        readonly Timer timer = new Timer { Interval = 1000 };
        int left = SecondsShown;

        [DllImport("shell32.dll")] static extern int SHQueryUserNotificationState(out int state);
        [DllImport("user32.dll")] static extern bool SetWindowPos(IntPtr window, IntPtr after, int x, int y, int width, int height, uint flags);

        // A full-screen game, film or presentation is not covered by the card; Windows keeps a plain notification for later.
        public static bool MayShow()
        {
            int state;
            try { return SHQueryUserNotificationState(out state) != 0 || !(state == 2 || state == 3 || state == 4); }
            catch (Exception) { return true; }
        }

        // `onCancel` receives a function to call with the words to show once the cancelling is done.
        public static void Display(string title, string words, Action onOpen, Action<Action<string, string>> onCancel)
        {
            float scale;
            using (var graphics = Graphics.FromHwnd(IntPtr.Zero)) scale = Math.Max(1f, graphics.DpiX / 96f);
            var window = new NoticeWindow(title, words, onOpen, onCancel, scale);
            Cards.Add(window);
            Arrange();
            window.Show();
        }

        public static void CloseAll() { foreach (var window in Cards.ToArray()) window.Close(); }

        // The newest card is the lowest; older ones move up.
        static void Arrange()
        {
            var area = Screen.PrimaryScreen.WorkingArea;
            var bottom = area.Bottom - 14;
            for (var index = Cards.Count - 1; index >= 0; index--)
            {
                var window = Cards[index];
                bottom -= window.Height;
                window.Location = new Point(area.Right - window.Width - 14, Math.Max(area.Top, bottom));
                bottom -= 10;
            }
        }

        NoticeWindow(string title, string words, Action onOpen, Action<Action<string, string>> onCancel, float scale)
        {
            Func<int, int> px = value => (int)Math.Round(value * scale);
            Text = "InboxPilot";
            FormBorderStyle = FormBorderStyle.None;
            StartPosition = FormStartPosition.Manual;
            ShowInTaskbar = false;
            AutoScaleMode = AutoScaleMode.None;
            BackColor = Color.White;
            AccessibleRole = AccessibleRole.Alert;
            AccessibleName = title;

            int width = px(372), pad = px(20), y = px(16);
            using (var stream = Assembly.GetExecutingAssembly().GetManifestResourceStream("app.ico"))
                if (stream != null) Controls.Add(new PictureBox { Image = new Icon(stream, 32, 32).ToBitmap(), SizeMode = PictureBoxSizeMode.Zoom, Bounds = new Rectangle(pad, y, px(18), px(18)) });
            Controls.Add(new Label { Text = "InboxPilot", Font = new Font("Segoe UI", 12f * scale, GraphicsUnit.Pixel), ForeColor = Body, AutoSize = true, Location = new Point(pad + px(23), y + px(1)) });
            y += px(29);

            heading = Words(title, new Font("Segoe UI Semibold", 15.5f * scale, GraphicsUnit.Pixel), Ink, pad, width - pad * 2, ref y);
            y += px(5);
            text = Words(words, new Font("Segoe UI", 13.5f * scale, GraphicsUnit.Pixel), Body, pad, width - pad * 2, ref y);
            y += px(15);

            open = Choice("Open", true, scale);
            cancel = Choice("Cancel", false, scale);
            open.SetBounds(width - pad - px(92), y, px(92), px(34));
            cancel.SetBounds(open.Left - px(10) - px(92), y, px(92), px(34));
            ClientSize = new Size(width, y + px(34) + px(18));
            open.Click += delegate { Close(); onOpen(); };
            cancel.Click += delegate
            {
                cancel.Enabled = open.Enabled = false;
                left = 60;
                onCancel((done, detail) =>
                {
                    if (IsDisposed) return;
                    heading.Text = done;
                    text.Text = detail;
                    cancel.Visible = false;
                    open.Enabled = true;
                    left = 5;
                });
            };
            Paint += (sender, e) =>
            {
                using (var pen = new Pen(Edge)) e.Graphics.DrawRectangle(pen, 0, 0, ClientSize.Width - 1, ClientSize.Height - 1);
                using (var brush = new SolidBrush(Accent)) e.Graphics.FillRectangle(brush, 0, 0, ClientSize.Width, px(3));
            };
            timer.Tick += delegate { if (!Bounds.Contains(Cursor.Position) && --left <= 0) Close(); };
            timer.Start();
            FormClosed += delegate { timer.Dispose(); Cards.Remove(this); Arrange(); };
        }

        Label Words(string value, Font font, Color color, int x, int width, ref int y)
        {
            var size = TextRenderer.MeasureText(value, font, new Size(width - (int)font.Size, int.MaxValue), TextFormatFlags.WordBreak | TextFormatFlags.NoPrefix);
            var height = Math.Min(size.Height, font.Height * 4);
            var label = new Label { Text = value, Font = font, ForeColor = color, UseMnemonic = false, AutoEllipsis = true, Bounds = new Rectangle(x, y, width, height + 2) };
            Controls.Add(label);
            y += height + 2;
            return label;
        }

        Button Choice(string label, bool main, float scale)
        {
            var button = new Button { Text = label, Font = new Font("Segoe UI Semibold", 13.5f * scale, GraphicsUnit.Pixel), FlatStyle = FlatStyle.Flat, UseMnemonic = false, ForeColor = main ? Color.White : Ink, BackColor = main ? Ink : Color.White, Cursor = Cursors.Hand };
            button.FlatAppearance.BorderColor = main ? Ink : Edge;
            Controls.Add(button);
            return button;
        }

        // Shown without taking the keyboard from the program in use, above other windows and not in Alt+Tab.
        protected override bool ShowWithoutActivation { get { return true; } }
        protected override CreateParams CreateParams
        {
            get { var made = base.CreateParams; made.ExStyle |= 0x08000000 | 0x00000080 | 0x00000008; made.ClassStyle |= 0x00020000; return made; }
        }
        protected override void OnShown(EventArgs e)
        {
            base.OnShown(e);
            SetWindowPos(Handle, new IntPtr(-1), 0, 0, 0, 0, 0x0001 | 0x0002 | 0x0010);
        }
    }
}
