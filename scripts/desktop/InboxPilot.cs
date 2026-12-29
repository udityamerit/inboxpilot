// InboxPilot desktop app for Windows (InboxPilot.exe).
//
// Shows InboxPilot in its own window, like any other Windows app, instead of a browser tab. The window is Microsoft Edge
// WebView2, which is part of Windows 11 and most Windows 10 PCs. The app starts the bundled local service
// (runtime\node.exe src\server.mjs --desktop) without a console window and stops it when the app quits.
//
// Built with the C# compiler that ships with Windows (.NET Framework 4.x), like the installer; see
// scripts\package-windows.ps1. The WebView2 SDK files sit in runtime\webview2.
//
// Command line:
//   InboxPilot.exe                 open the window (or bring the open one to the front)
//   InboxPilot.exe --background    start without a window, with a tray icon (used by Start with Windows)
//   InboxPilot.exe inboxpilot://…  link from the browser, such as the page shown after Google sign-in
//   InboxPilot.exe --devtools      allow the developer tools and browser shortcut keys, for troubleshooting
//
// Only one copy runs per Windows sign-in. Opening InboxPilot again brings the open window to the front.
// Links to other sites (Google sign-in, Gmail, GitHub, API key pages) open in the default browser.
// Service output goes to %LOCALAPPDATA%\InboxPilot\logs\service.log, except the line with the session secret.
//
// The session secret: the local service accepts requests only with a secret it makes at each start. It writes the secret
// to its output pipe, which only this app reads, and this app gives it to its own window and to no other page.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Linq;
using System.Net;
using System.Reflection;
using System.Runtime.CompilerServices;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Windows.Forms;
using Microsoft.Win32;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;
using InboxPilotShared;

namespace InboxPilotDesktop
{
    static class Native
    {
        public const int ASFW_ANY = -1;
        public const int SW_RESTORE = 9;
        public const int WM_DPICHANGED = 0x02E0;

        [StructLayout(LayoutKind.Sequential)]
        public struct FLASHWINFO { public uint cbSize; public IntPtr hwnd; public uint dwFlags; public uint uCount; public uint dwTimeout; }

        [StructLayout(LayoutKind.Sequential)]
        public struct RECT { public int Left, Top, Right, Bottom; }

        [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hWnd);
        [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
        [DllImport("user32.dll")] public static extern bool AllowSetForegroundWindow(int processId);
        [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr hWnd, int command);
        [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr hWnd);
        [DllImport("user32.dll")] public static extern bool FlashWindowEx(ref FLASHWINFO info);
        [DllImport("user32.dll")] static extern uint GetDpiForWindow(IntPtr hWnd);
        [DllImport("user32.dll")] static extern IntPtr MonitorFromRect(ref RECT rect, uint flags);
        [DllImport("dwmapi.dll")] static extern int DwmSetWindowAttribute(IntPtr hWnd, int attribute, ref int value, int size);

        // A dark or a light title bar. The number for it is 20, and was 19 in the first versions of Windows 10 that had it.
        public static void DarkTitle(IntPtr window, bool dark)
        {
            int value = dark ? 1 : 0;
            try { if (DwmSetWindowAttribute(window, 20, ref value, 4) != 0) DwmSetWindowAttribute(window, 19, ref value, 4); } catch { }
        }
        [DllImport("shcore.dll")] static extern int GetDpiForMonitor(IntPtr monitor, int type, out uint dpiX, out uint dpiY);

        // WinForms on .NET Framework reports 96 DPI unless an app.config opts in to per-monitor DPI, so the scale
        // (1 at 100%, 2 at 200%) comes from Windows itself.
        public static float ScaleOf(Control control)
        {
            try
            {
                if (control.IsHandleCreated)
                {
                    var dpi = GetDpiForWindow(control.Handle);
                    if (dpi > 0) return dpi / 96f;
                }
            }
            catch (EntryPointNotFoundException) { }
            return ScaleAt(control.Bounds);
        }

        // The scale of the display that shows most of these screen bounds.
        public static float ScaleAt(Rectangle bounds)
        {
            try
            {
                var rect = new RECT { Left = bounds.Left, Top = bounds.Top, Right = bounds.Right, Bottom = bounds.Bottom };
                var monitor = MonitorFromRect(ref rect, 2);
                uint dpiX, dpiY;
                if (monitor != IntPtr.Zero && GetDpiForMonitor(monitor, 0, out dpiX, out dpiY) == 0 && dpiX > 0) return dpiX / 96f;
            }
            catch (DllNotFoundException) { }
            catch (EntryPointNotFoundException) { }
            using (var graphics = Graphics.FromHwnd(IntPtr.Zero)) return graphics.DpiX / 96f;
        }

        // Flashes the taskbar button until the window is brought forward, when Windows does not let it take the focus.
        public static void Flash(IntPtr window)
        {
            var info = new FLASHWINFO { hwnd = window, dwFlags = 0x2 | 0xC, uCount = 5, dwTimeout = 0 };
            info.cbSize = (uint)Marshal.SizeOf(info);
            FlashWindowEx(ref info);
        }
    }

    static class Paths
    {
        public static readonly string AppFolder = Path.GetDirectoryName(Assembly.GetExecutingAssembly().Location);
        public static readonly string LocalFolder = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "InboxPilot");
        public static readonly string WebViewData = Path.Combine(LocalFolder, "WebView2");
        public static readonly string LogFile = Path.Combine(LocalFolder, "logs", "service.log");
        public static readonly string WebView2Sdk = Path.Combine(AppFolder, "runtime", "webview2");
        public static readonly string Server = Path.Combine(AppFolder, "src", "server.mjs");

        // Programs keep the folder they start in for as long as they run, and pass it on to the programs they start
        // (the service, Ollama, a browser opened for sign-in). Started outside the app folder, none of them keeps it
        // in use, so an update can replace it.
        public static string WorkFolder
        {
            get
            {
                var home = Environment.GetFolderPath(Environment.SpecialFolder.UserProfile);
                return !string.IsNullOrEmpty(home) && Directory.Exists(home) ? home : Path.GetTempPath();
            }
        }

        // The bundled runtime, or Node.js from PATH in a source checkout.
        public static string Node
        {
            get
            {
                var bundled = Path.Combine(AppFolder, "runtime", "node.exe");
                return File.Exists(bundled) ? bundled : "node.exe";
            }
        }

        public static string ProcessArchitecture
        {
            get
            {
                // Windows reports the architecture this process runs as (AMD64 for x64 emulation on Arm).
                var arch = Environment.GetEnvironmentVariable("PROCESSOR_ARCHITECTURE") ?? "";
                if (string.Equals(arch, "ARM64", StringComparison.OrdinalIgnoreCase)) return "arm64";
                return IntPtr.Size == 8 ? "x64" : "x86";
            }
        }
    }

    static class Colors
    {
        // The page tells which theme it shows; the window starts in the one it had last.
        public static bool Dark;
        public static Color Background { get { return Dark ? Color.FromArgb(17, 26, 31) : Color.FromArgb(243, 246, 248); } }
        public static Color Muted { get { return Dark ? Color.FromArgb(155, 176, 186) : Color.FromArgb(88, 112, 123); } }
    }

    static class Log
    {
        static readonly object Gate = new object();

        public static void Start()
        {
            try
            {
                Directory.CreateDirectory(Path.GetDirectoryName(Paths.LogFile));
                // Keep one previous log so a problem can still be reported after the next start.
                var info = new FileInfo(Paths.LogFile);
                if (info.Exists && info.Length > 1024 * 1024)
                {
                    var old = Path.Combine(info.DirectoryName, "service.old.log");
                    if (File.Exists(old)) File.Delete(old);
                    File.Move(Paths.LogFile, old);
                }
            }
            catch { }
        }

        public static void Write(string line)
        {
            try { lock (Gate) File.AppendAllText(Paths.LogFile, DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss") + "  " + line + Environment.NewLine, Encoding.UTF8); }
            catch { }
        }

    }

    static class Resources
    {
        public static Icon AppIcon(int size)
        {
            try
            {
                using (var stream = Assembly.GetExecutingAssembly().GetManifestResourceStream("app.ico"))
                    return stream == null ? SystemIcons.Application : new Icon(stream, size, size);
            }
            catch { return SystemIcons.Application; }
        }
    }

    static class Browser
    {
        // Sites open in the default browser. Only web and mail links are passed on; anything else is ignored.
        public static void Open(string address)
        {
            Uri uri;
            if (!Uri.TryCreate(address, UriKind.Absolute, out uri)) return;
            if (uri.Scheme != Uri.UriSchemeHttps && uri.Scheme != Uri.UriSchemeHttp && uri.Scheme != Uri.UriSchemeMailto) return;
            try { Process.Start(new ProcessStartInfo(uri.AbsoluteUri) { UseShellExecute = true }); }
            catch (Exception error) { Log.Write("Could not open " + uri.Scheme + " link: " + error.Message); }
        }
    }

    // inboxpilot:// links bring the app to the front, for example from the browser after Google sign-in.
    // The installer registers the link; this also does so for a portable copy, or when the registered app was moved or removed.
    static class LinkHandler
    {
        const string Key = @"Software\Classes\inboxpilot";

        public static void EnsureRegistered()
        {
            try
            {
                var exe = Assembly.GetExecutingAssembly().Location;
                using (var command = Registry.CurrentUser.OpenSubKey(Key + @"\shell\open\command"))
                {
                    var current = command == null ? null : command.GetValue("") as string;
                    var match = current == null ? null : Regex.Match(current, "^\"([^\"]+)\"");
                    if (match != null && match.Success && File.Exists(match.Groups[1].Value)) return;
                }
                using (var root = Registry.CurrentUser.CreateSubKey(Key))
                {
                    root.SetValue("", "URL:InboxPilot");
                    root.SetValue("URL Protocol", "");
                    using (var icon = root.CreateSubKey("DefaultIcon")) icon.SetValue("", "\"" + exe + "\",0");
                    using (var command = root.CreateSubKey(@"shell\open\command")) command.SetValue("", "\"" + exe + "\" \"%1\"");
                }
                Log.Write("Registered inboxpilot:// links for " + exe);
            }
            catch (Exception error) { Log.Write("Could not register inboxpilot:// links: " + error.Message); }
        }
    }

    // The local service: started here, or one that is already running for this Windows account (for example from an
    // older Start with Windows task), which is then left running when the app quits.
    sealed class Service
    {
        static readonly Regex ReadyLine = new Regex(@"InboxPilot is (already )?running at (http://127\.0\.0\.1:\d+)");
        readonly Control ui;
        Process process;
        bool ready, stopping;
        string problem;
        public string Url { get; private set; }
        public string Token { get; private set; }
        public bool Owned { get; private set; }
        // An update on its way: "downloading" or "installing", or "none". Closing InboxPilot stops a download.
        public string Update { get; private set; }
        public string UpdateVersion { get; private set; }
        public event Action<string> Ready = delegate { };
        public event Action<string> Failed = delegate { };
        public event Action Stopped = delegate { };
        // A notice for the person, such as an important email or a coming interview: title, text, the application it is
        // about (its id, or empty), and whether that application can still be cancelled.
        public event Action<string, string, string, bool, string> Notice = delegate { };

        public Service(Control ui) { this.ui = ui; Update = "none"; UpdateVersion = ""; }

        public void Start()
        {
            ready = false;
            stopping = false;
            Url = null;
            Token = null;
            Owned = false;
            Update = "none";
            problem = null;
            if (!File.Exists(Paths.Server))
            {
                Log.Write("Missing: " + Paths.Server);
                Failed("Some InboxPilot files are missing. Install InboxPilot again; your data is kept.");
                return;
            }
            var start = new ProcessStartInfo(Paths.Node, "\"" + Paths.Server + "\" --desktop")
            {
                WorkingDirectory = Paths.WorkFolder,
                UseShellExecute = false,
                CreateNoWindow = true,
                RedirectStandardInput = true,
                RedirectStandardOutput = true,
                RedirectStandardError = true,
                StandardOutputEncoding = Encoding.UTF8,
                StandardErrorEncoding = Encoding.UTF8,
            };
            Log.Write("Starting the local service");
            try
            {
                var current = new Process { StartInfo = start, EnableRaisingEvents = true };
                current.OutputDataReceived += (sender, e) => OnLine(current, e.Data);
                current.ErrorDataReceived += (sender, e) => OnLine(current, e.Data);
                // Waiting here lets the last output lines (such as "already running at") arrive before the exit is handled.
                current.Exited += (sender, e) => { try { current.WaitForExit(); } catch { } Post(() => OnExit(current)); };
                process = current;
                current.Start();
                current.BeginOutputReadLine();
                current.BeginErrorReadLine();
            }
            catch (Exception error)
            {
                Log.Write("Could not start the local service: " + error.Message);
                Failed(null);
                return;
            }
            // The service reports its address once its encrypted data is open; that normally takes a few seconds.
            var started = process;
            var timer = new System.Windows.Forms.Timer { Interval = 90000 };
            timer.Tick += delegate
            {
                timer.Dispose();
                if (ready || stopping || started != process) return;
                Log.Write("The local service did not report its address in time");
                Stop();
                Failed("InboxPilot took too long to start. Close other apps or restart your PC, then open InboxPilot again.");
            };
            timer.Start();
        }

        void OnLine(Process source, string line)
        {
            if (line == null) return;
            // The session secret is kept, never written to the log.
            if (line.StartsWith("session:", StringComparison.Ordinal))
            {
                var secret = line.Substring(8).Trim();
                if (Regex.IsMatch(secret, "^[a-f0-9]{64}$")) Post(() => { if (source == process) Token = secret; });
                return;
            }
            // Why the service could not start, in words for the person who uses InboxPilot.
            if (line.StartsWith("problem:", StringComparison.Ordinal))
            {
                var words = Decode(line.Substring(8));
                if (words.Length > 0) { Log.Write(words); Post(() => { if (source == process) problem = words; }); }
                return;
            }
            if (line.StartsWith("update:", StringComparison.Ordinal))
            {
                var parts = line.Substring(7).Split(':');
                if (parts.Length == 2 && (parts[0] == "downloading" || parts[0] == "installing" || parts[0] == "none"))
                {
                    var version = Decode(parts[1]);
                    Post(() => { if (source == process) { Update = parts[0]; UpdateVersion = version; } });
                }
                return;
            }
            // Notices are shown, never logged.
            if (line.StartsWith("notice:", StringComparison.Ordinal))
            {
                // title, text, and for an application its id and whether it can still be cancelled; for something else the
                // place that shows it.
                var parts = line.Substring(7).Split(':');
                if (parts.Length >= 2 && parts.Length <= 4)
                {
                    var place = parts.Length == 3 && Regex.IsMatch(parts[2], "^[a-z]{2,20}(?:-[0-9a-f-]{32,36})?$") ? parts[2] : "";
                    string title = Decode(parts[0]), text = Decode(parts[1]), application = parts.Length == 4 && Regex.IsMatch(parts[2], "^[0-9a-f-]{36}$") ? parts[2] : "";
                    var cancel = application.Length > 0 && parts[3] == "cancel";
                    if (title.Length > 0 && text.Length > 0) Post(() => Notice(title, text, application, cancel, place));
                }
                return;
            }
            Log.Write(line);
            var match = ReadyLine.Match(line);
            if (!match.Success) return;
            Post(() =>
            {
                if (ready || source != process) return;
                ready = true;
                Url = match.Groups[2].Value;
                Owned = !match.Groups[1].Success;
                Ready(Url);
            });
        }

        // The service sends words for people as base64, so any language and any line break arrives whole.
        static string Decode(string value)
        {
            try { var words = Encoding.UTF8.GetString(Convert.FromBase64String(value.Trim())); return words.Length > 400 ? words.Substring(0, 400) : words; }
            catch (FormatException) { return ""; }
        }

        void OnExit(Process source)
        {
            int code = -1;
            try { code = source.ExitCode; } catch { }
            Log.Write("The local service exited with code " + code);
            if (stopping || source != process) return;
            Update = "none";
            if (!ready) { Failed(problem); return; }
            if (Owned) Stopped();
        }

        void Post(Action action)
        {
            try { if (ui.IsHandleCreated && !ui.IsDisposed) ui.BeginInvoke(action); }
            catch (InvalidOperationException) { }
        }

        // Closing stdin asks the service to finish open work and exit; it is ended if it has not after a few seconds.
        public void Stop()
        {
            stopping = true;
            var current = process;
            if (current == null) return;
            try
            {
                if (current.HasExited) return;
                try { current.StandardInput.Close(); } catch { }
                if (!current.WaitForExit(6000)) { current.Kill(); current.WaitForExit(2000); Log.Write("Ended the local service"); }
            }
            catch (Exception error) { Log.Write("Could not stop the local service: " + error.Message); }
        }
    }

    // Shown while the service and the window start, and when something needs attention.
    sealed class Splash : Control
    {
        readonly Icon icon;
        string message = "Starting InboxPilot…";

        public Splash(Icon icon)
        {
            this.icon = icon;
            SetStyle(ControlStyles.AllPaintingInWmPaint | ControlStyles.OptimizedDoubleBuffer | ControlStyles.UserPaint | ControlStyles.ResizeRedraw, true);
            BackColor = Colors.Background;
            Dock = DockStyle.Fill;
        }

        public string Message
        {
            get { return message; }
            set { message = value; Invalidate(); }
        }

        protected override void OnPaint(PaintEventArgs e)
        {
            base.OnPaint(e);
            var scale = Native.ScaleOf(this);
            int size = (int)(72 * scale), gap = (int)(18 * scale);
            var x = (ClientSize.Width - size) / 2;
            var y = ClientSize.Height / 2 - size;
            using (var sized = new Icon(icon, size, size))
            using (var bitmap = sized.ToBitmap())
            {
                e.Graphics.InterpolationMode = System.Drawing.Drawing2D.InterpolationMode.HighQualityBicubic;
                e.Graphics.DrawImage(bitmap, x, y, size, size);
            }
            using (var font = new Font("Segoe UI", 15f * scale, GraphicsUnit.Pixel))
            {
                var area = new Rectangle((int)(24 * scale), y + size + gap, Math.Max(1, ClientSize.Width - (int)(48 * scale)), (int)(120 * scale));
                TextRenderer.DrawText(e.Graphics, message, font, area, Colors.Muted, TextFormatFlags.HorizontalCenter | TextFormatFlags.Top | TextFormatFlags.WordBreak);
            }
        }
    }

    sealed class MainWindow : Form
    {
        const string SettingsKey = @"Software\InboxPilot\Desktop";
        static readonly HashSet<string> MenuItemsKept = new HashSet<string>(StringComparer.OrdinalIgnoreCase)
        {
            "undo", "redo", "cut", "copy", "paste", "pasteAndMatchStyle", "selectAll", "emoji", "copyLinkLocation", "copyImage", "copyImageLocation",
        };
        readonly bool devtools;
        readonly WebView2 web;
        readonly Splash splash;
        bool webStarted, webReady, pageShown;
        string appUrl, appToken, sessionScriptId, waiting;
        public bool CloseToTray;
        public bool Quitting;
        // Asked before the window is closed for good by the person who uses it. Never asked when Windows shuts down.
        public Func<bool> MayClose = () => true;
        public event Action Hidden = delegate { };
        public event Action OpenInBrowserInstead = delegate { };

        public MainWindow(bool devtools)
        {
            this.devtools = devtools;
            try { using (var key = Registry.CurrentUser.OpenSubKey(SettingsKey)) Colors.Dark = key != null && Equals(key.GetValue("Theme"), "dark"); } catch { }
            HandleCreated += delegate { Native.DarkTitle(Handle, Colors.Dark); };
            SuspendLayout();
            Text = "InboxPilot";
            Icon = Resources.AppIcon(32);
            BackColor = Colors.Background;
            StartPosition = FormStartPosition.Manual;
            web = new WebView2 { Dock = DockStyle.Fill, DefaultBackgroundColor = Colors.Background, Visible = false };
            splash = new Splash(Resources.AppIcon(256));
            Controls.Add(web);
            Controls.Add(splash);
            splash.BringToFront();
            RestorePlacement();
            ResumeLayout(false);
        }

        public void Status(string message)
        {
            splash.Message = message;
            if (!pageShown) return;
            pageShown = false;
            splash.Visible = true;
            splash.BringToFront();
        }

        public void ShowApp(string url, string token)
        {
            appUrl = url;
            appToken = token;
            if (webReady) LoadApp();
            else if (Visible) StartWebView();
        }

        // Gives the session secret to InboxPilot's page, and only to it: the script runs in each page this window loads,
        // but sets the value only at the app's own address (the window never loads other sites anyway).
        async void LoadApp()
        {
            var core = web.CoreWebView2;
            try
            {
                if (sessionScriptId != null) { core.RemoveScriptToExecuteOnDocumentCreated(sessionScriptId); sessionScriptId = null; }
                if (appToken != null && Regex.IsMatch(appToken, "^[a-f0-9]{64}$"))
                {
                    var origin = new Uri(appUrl).GetLeftPart(UriPartial.Authority);
                    sessionScriptId = await core.AddScriptToExecuteOnDocumentCreatedAsync(
                        "if (location.origin === '" + origin + "' && window === window.top) Object.defineProperty(window, 'inboxpilotSession', { value: '" + appToken + "' });");
                }
                else Log.Write("The local service did not provide a session; the window cannot connect to it");
            }
            catch (Exception error) { Log.Write("Could not prepare the window's session: " + error.Message); }
            core.Navigate(appUrl);
        }

        protected override void OnShown(EventArgs e)
        {
            base.OnShown(e);
            StartWebView();
        }

        // Brings the window forward. Windows lets an app take the focus only in some situations; otherwise the taskbar button flashes.
        public void ShowOnTop()
        {
            if (!Visible) Show();
            if (Native.IsIconic(Handle)) Native.ShowWindow(Handle, Native.SW_RESTORE);
            Activate();
            Native.SetForegroundWindow(Handle);
            if (Native.GetForegroundWindow() != Handle) Native.Flash(Handle);
        }

        public void Notify(string message)
        {
            // Opened from a notice before the page was there: the page is told once it is.
            if (!pageShown && message != "activated") { waiting = message; return; }
            if (!webReady) return;
            try { web.CoreWebView2.PostWebMessageAsString(message); } catch { }
        }

        async void StartWebView()
        {
            if (webStarted) return;
            webStarted = true;
            try
            {
                var environment = await CoreWebView2Environment.CreateAsync(null, Paths.WebViewData, new CoreWebView2EnvironmentOptions());
                await web.EnsureCoreWebView2Async(environment);
                var core = web.CoreWebView2;
                var settings = core.Settings;
                settings.AreDevToolsEnabled = devtools;
                settings.AreBrowserAcceleratorKeysEnabled = devtools;
                settings.IsStatusBarEnabled = false;
                // The page has its own question windows; the browser's, which show its address, never open.
                settings.AreDefaultScriptDialogsEnabled = false;
                Try(() => settings.IsPasswordAutosaveEnabled = false);
                Try(() => settings.IsGeneralAutofillEnabled = false);
                Try(() => settings.IsSwipeNavigationEnabled = false);
                core.NewWindowRequested += OnNewWindowRequested;
                core.NavigationStarting += OnNavigationStarting;
                core.NavigationCompleted += OnNavigationCompleted;
                core.WebMessageReceived += OnWebMessageReceived;
                core.ProcessFailed += OnProcessFailed;
                core.PermissionRequested += OnPermissionRequested;
                Try(() => { core.ContextMenuRequested += OnContextMenuRequested; });
                webReady = true;
                if (appUrl != null) LoadApp();
            }
            catch (WebView2RuntimeNotFoundException)
            {
                Log.Write("The WebView2 Runtime is not installed");
                var download = MessageWindow.Ask(this, "One Windows part is missing",
                    "InboxPilot needs a free part from Microsoft to show its window. Download it, install it, then open InboxPilot again. Or use InboxPilot in your browser for now.",
                    "Download", "Use my browser");
                if (download) { Browser.Open("https://go.microsoft.com/fwlink/p/?LinkId=2124703"); Quitting = true; Close(); }
                else OpenInBrowserInstead();
            }
            catch (Exception error)
            {
                Log.Write("Could not create the window: " + error);
                MessageWindow.Tell(this, "InboxPilot could not open its window", "Restart your PC, then open InboxPilot again. If this keeps happening, install the latest InboxPilot; your data is kept.");
                Quitting = true;
                Close();
            }
        }

        static void Try(Action action)
        {
            try { action(); } catch (Exception error) { Log.Write("WebView2 setting not available: " + error.Message); }
        }

        bool IsAppAddress(string address)
        {
            Uri uri, app;
            if (appUrl == null || !Uri.TryCreate(address, UriKind.Absolute, out uri) || !Uri.TryCreate(appUrl, UriKind.Absolute, out app)) return false;
            if (uri.Scheme == "about") return true;
            // Files the app saves (exports, LaTeX) are blob: addresses of the app page itself.
            if (uri.Scheme == "blob") return address.Length > 5 && IsAppAddress(address.Substring(5));
            return uri.Scheme == Uri.UriSchemeHttp && (uri.Host == "127.0.0.1" || uri.Host == "localhost") && uri.Port == app.Port;
        }

        // The microphone is for InboxPilot's own page only, and only after its microphone button is chosen. Everything else
        // a page can ask for (camera, location, notifications...) is refused, without a browser prompt.
        void OnPermissionRequested(object sender, CoreWebView2PermissionRequestedEventArgs e)
        {
            var allowed = e.PermissionKind == CoreWebView2PermissionKind.Microphone && e.IsUserInitiated && IsAppAddress(e.Uri) && e.Uri.StartsWith("http", StringComparison.Ordinal);
            // The page writes to the clipboard when Copy is chosen; reading it is not needed.
            e.State = allowed ? CoreWebView2PermissionState.Allow : CoreWebView2PermissionState.Deny;
            Try(() => e.SavesInProfile = false);
        }

        void OnNavigationStarting(object sender, CoreWebView2NavigationStartingEventArgs e)
        {
            if (IsAppAddress(e.Uri)) return;
            e.Cancel = true;
            Browser.Open(e.Uri);
        }

        void OnNewWindowRequested(object sender, CoreWebView2NewWindowRequestedEventArgs e)
        {
            e.Handled = true;
            if (!IsAppAddress(e.Uri)) Browser.Open(e.Uri);
        }

        void OnNavigationCompleted(object sender, CoreWebView2NavigationCompletedEventArgs e)
        {
            if (!e.IsSuccess)
            {
                // A link sent to the browser, or a download, also ends here; the page that is showing stays as it is.
                if (pageShown || e.WebErrorStatus == CoreWebView2WebErrorStatus.OperationCanceled) return;
                Log.Write("The page did not load: " + e.WebErrorStatus);
                Status("InboxPilot could not load its page. Close InboxPilot and open it again.");
                return;
            }
            pageShown = true;
            web.Visible = true;
            splash.Visible = false;
            if (waiting == null) return;
            var message = waiting;
            waiting = null;
            Notify(message);
        }

        void OnWebMessageReceived(object sender, CoreWebView2WebMessageReceivedEventArgs e)
        {
            string message;
            try { message = e.TryGetWebMessageAsString(); } catch { return; }
            if (message == "focus") ShowOnTop();
            if (message == "theme:dark" || message == "theme:light") ShowTheme(message == "theme:dark");
        }

        void ShowTheme(bool dark)
        {
            if (Colors.Dark == dark) return;
            Colors.Dark = dark;
            BackColor = splash.BackColor = web.DefaultBackgroundColor = Colors.Background;
            Native.DarkTitle(Handle, dark);
            try { using (var key = Registry.CurrentUser.CreateSubKey(SettingsKey)) key.SetValue("Theme", dark ? "dark" : "light"); } catch { }
        }

        void OnProcessFailed(object sender, CoreWebView2ProcessFailedEventArgs e)
        {
            Log.Write("The window's browser process failed: " + e.ProcessFailedKind);
            if (e.ProcessFailedKind == CoreWebView2ProcessFailedKind.BrowserProcessExited)
            {
                Status("InboxPilot stopped working. Close it and open it again.");
                return;
            }
            try { web.CoreWebView2.Reload(); } catch { }
        }

        // Keeps the editing commands (cut, copy, paste, spelling); browser commands such as Back, Print or Save as are left out.
        void OnContextMenuRequested(object sender, CoreWebView2ContextMenuRequestedEventArgs e)
        {
            if (devtools) return;
            var items = e.MenuItems;
            for (int index = items.Count - 1; index >= 0; index--)
            {
                var item = items[index];
                if (item.Kind == CoreWebView2ContextMenuItemKind.Separator) continue;
                var name = item.Name ?? "";
                if (!MenuItemsKept.Contains(name) && name.IndexOf("spell", StringComparison.OrdinalIgnoreCase) < 0) items.RemoveAt(index);
            }
            for (int index = items.Count - 1; index >= 0; index--)
            {
                var separator = items[index].Kind == CoreWebView2ContextMenuItemKind.Separator;
                var redundant = index == 0 || index == items.Count - 1 || items[index - 1].Kind == CoreWebView2ContextMenuItemKind.Separator;
                if (separator && redundant) items.RemoveAt(index);
            }
            if (items.Count == 0) e.Handled = true;
        }

        protected override void WndProc(ref Message m)
        {
            // Moving to a display with another scale: take the size Windows suggests, so the window keeps its look.
            if (m.Msg == Native.WM_DPICHANGED)
            {
                var rect = (Native.RECT)Marshal.PtrToStructure(m.LParam, typeof(Native.RECT));
                SetMinimumSize(((int)m.WParam & 0xFFFF) / 96f);
                SetBounds(rect.Left, rect.Top, rect.Right - rect.Left, rect.Bottom - rect.Top);
                splash.Invalidate();
            }
            base.WndProc(ref m);
        }

        protected override void OnFormClosing(FormClosingEventArgs e)
        {
            SavePlacement();
            if (CloseToTray && !Quitting && e.CloseReason == CloseReason.UserClosing)
            {
                e.Cancel = true;
                Hide();
                Hidden();
                return;
            }
            // Only for the person's own choice: Windows shutting down, setup and Task Manager are never held up.
            if (!Quitting && e.CloseReason == CloseReason.UserClosing && !MayClose())
            {
                e.Cancel = true;
                return;
            }
            base.OnFormClosing(e);
        }

        // Sizes are in physical pixels, so they grow with the display's scale (1 at 100%, 2 at 200%).
        void SetMinimumSize(float scale)
        {
            MinimumSize = new Size((int)(760 * scale), (int)(520 * scale));
        }

        void RestorePlacement()
        {
            var area = Screen.PrimaryScreen.WorkingArea;
            var scale = Native.ScaleAt(area);
            var size = new Size(Math.Min((int)(1320 * scale), area.Width * 9 / 10), Math.Min((int)(880 * scale), area.Height * 9 / 10));
            var bounds = new Rectangle(area.Left + (area.Width - size.Width) / 2, area.Top + (area.Height - size.Height) / 2, size.Width, size.Height);
            var maximized = false;
            try
            {
                using (var key = Registry.CurrentUser.OpenSubKey(SettingsKey))
                {
                    var saved = key == null ? null : key.GetValue("Bounds") as string;
                    var parts = saved == null ? new int[0] : saved.Split(',').Select(part => { int value; return int.TryParse(part, out value) ? value : int.MinValue; }).ToArray();
                    if (parts.Length == 4 && parts.All(value => value != int.MinValue))
                    {
                        var candidate = new Rectangle(parts[0], parts[1], parts[2], parts[3]);
                        var candidateScale = Native.ScaleAt(candidate);
                        // Use the saved place only while it is still on a connected display and not below the minimum size there.
                        if (candidate.Width >= (int)(760 * candidateScale) && candidate.Height >= (int)(520 * candidateScale)
                            && Screen.AllScreens.Any(screen => screen.WorkingArea.IntersectsWith(new Rectangle(candidate.Left + 40, candidate.Top, Math.Max(1, candidate.Width - 80), 40))))
                        {
                            bounds = candidate;
                            scale = candidateScale;
                        }
                    }
                    maximized = key != null && Equals(key.GetValue("Maximized"), 1);
                }
            }
            catch { }
            SetMinimumSize(scale);
            Bounds = bounds;
            if (maximized) WindowState = FormWindowState.Maximized;
        }

        void SavePlacement()
        {
            try
            {
                if (WindowState == FormWindowState.Minimized) return;
                var bounds = WindowState == FormWindowState.Normal ? Bounds : RestoreBounds;
                using (var key = Registry.CurrentUser.CreateSubKey(SettingsKey))
                {
                    key.SetValue("Bounds", bounds.X + "," + bounds.Y + "," + bounds.Width + "," + bounds.Height);
                    key.SetValue("Maximized", WindowState == FormWindowState.Maximized ? 1 : 0, RegistryValueKind.DWord);
                }
            }
            catch { }
        }
    }

    sealed class DesktopApp : ApplicationContext
    {
        readonly MainWindow window;
        readonly Service service;
        readonly NotifyIcon tray;
        bool quitting, trayTipShown, windowClosed, trayForNotice, asking;
        string noticeAbout = "activated";
        int restarts;
        DateTime lastRestart = DateTime.MinValue;

        public DesktopApp(bool background, bool devtools)
        {
            window = new MainWindow(devtools) { CloseToTray = background };
            // The window's handle carries messages from the service and from other copies of the app to this thread.
            var handle = window.Handle;
            window.FormClosed += delegate { windowClosed = true; Quit(); };
            window.MayClose = MayClose;
            window.Hidden += OnHidden;
            window.OpenInBrowserInstead += OnOpenInBrowserInstead;

            var menu = new ContextMenuStrip();
            var open = new ToolStripMenuItem("Open InboxPilot", null, delegate { Show(); }) { Font = new Font(menu.Font, FontStyle.Bold) };
            menu.Items.Add(open);
            menu.Items.Add(new ToolStripSeparator());
            menu.Items.Add(new ToolStripMenuItem("Quit InboxPilot", null, delegate { if (MayClose()) Quit(); }));
            tray = new NotifyIcon { Icon = Resources.AppIcon(SystemInformation.SmallIconSize.Width), Text = "InboxPilot", ContextMenuStrip = menu, Visible = background };
            tray.MouseClick += (sender, e) => { if (e.Button == MouseButtons.Left) Show(); };

            service = new Service(window);
            service.Ready += url => window.ShowApp(url, service.Token);
            service.Failed += OnServiceFailed;
            service.Stopped += OnServiceStopped;
            service.Notice += OnNotice;
            // Choosing a notice opens InboxPilot. Without a window open to the tray, the icon leaves again with the notice.
            tray.BalloonTipClicked += delegate { Open(noticeAbout); HideTrayAfterNotice(); };
            tray.BalloonTipClosed += delegate { HideTrayAfterNotice(); };
            service.Start();
            if (!background) window.Show();
        }

        // Important emails, reminders and updates: a Windows notification with InboxPilot's own name and icon.
        // An application about to go out gets a card with Open and Cancel instead.
        void OnNotice(string title, string text, string application, bool cancel, string place)
        {
            if (quitting) return;
            var about = application.Length > 0 ? "application:" + application : place.Length > 0 ? "show:" + place : "activated";
            if (cancel && NoticeWindow.MayShow())
            {
                NoticeWindow.Display(title, text, () => Open(about), done => CancelApplication(application, done));
                return;
            }
            noticeAbout = about;
            if (!tray.Visible) { trayForNotice = true; tray.Visible = true; }
            tray.ShowBalloonTip(8000, title.Length > 60 ? title.Substring(0, 60) : title, text.Length > 250 ? text.Substring(0, 250) : text, ToolTipIcon.None);
        }

        // Opens InboxPilot on what the notice was about.
        void Open(string about)
        {
            Show();
            window.Notify(about);
        }

        // Cancel on the card: the same as Cancel in InboxPilot. Nothing is sent and its draft is deleted from Gmail.
        void CancelApplication(string application, Action<string, string> done)
        {
            string url = service.Url, token = service.Token;
            ThreadPool.QueueUserWorkItem(delegate
            {
                var cancelled = false;
                try { Request(url + "/api/drafts/discard", token, "{\"id\":\"" + application + "\"}", 20000); cancelled = true; }
                catch (Exception error) { Log.Write("Could not cancel an application from its notice: " + error.Message); }
                Post(() =>
                {
                    if (cancelled) done("Cancelled", "Nothing was sent.");
                    else done("Not cancelled", "InboxPilot could not cancel it. Open InboxPilot to see where it stands.");
                    window.Notify("activated");
                });
            });
        }

        // Asks the service in this PC for something, with the secret only this app and the page know.
        static string Request(string url, string token, string json, int timeout)
        {
            var request = (HttpWebRequest)WebRequest.Create(url);
            request.Method = "POST";
            request.ContentType = "application/json";
            request.Headers["X-App-Token"] = token ?? "";
            request.Timeout = timeout;
            request.AllowAutoRedirect = false;
            request.Proxy = null;
            var body = Encoding.UTF8.GetBytes(json);
            request.ContentLength = body.Length;
            using (var stream = request.GetRequestStream()) stream.Write(body, 0, body.Length);
            using (var response = (HttpWebResponse)request.GetResponse())
            using (var reader = new StreamReader(response.GetResponseStream(), Encoding.UTF8)) return reader.ReadToEnd();
        }

        void HideTrayAfterNotice()
        {
            if (trayForNotice && window.Visible && !quitting) tray.Visible = false;
            trayForNotice = false;
        }

        public void Show()
        {
            if (quitting) return;
            window.ShowOnTop();
        }

        // Runs an action on the window's thread; used for signals from other copies of the app.
        public void Post(Action action)
        {
            try { if (!quitting && window.IsHandleCreated && !window.IsDisposed) window.BeginInvoke(action); }
            catch (InvalidOperationException) { }
        }

        // Another copy was started (Start menu, taskbar, or an inboxpilot:// link from the browser).
        public void Activate()
        {
            Show();
            window.Notify("activated");
        }

        void OnHidden()
        {
            tray.Visible = true;
            if (trayTipShown) return;
            trayTipShown = true;
            noticeAbout = "activated";
            tray.ShowBalloonTip(6000, "InboxPilot is still running", "Your scheduled scans keep running. Open InboxPilot or quit it from this icon.", ToolTipIcon.Info);
        }

        void OnOpenInBrowserInstead()
        {
            window.CloseToTray = true;
            window.Hide();
            tray.Visible = true;
            if (service.Url != null) OpenInBrowser(service.Url, service.Token);
            else service.Ready += url => OpenInBrowser(url, service.Token);
        }

        // A browser cannot receive the session secret directly, so the service makes a one-time link that the page exchanges for it.
        static void OpenInBrowser(string url, string token)
        {
            ThreadPool.QueueUserWorkItem(delegate
            {
                var target = url;
                try
                {
                    var match = Regex.Match(Request(url + "/api/session/link", token, "{}", 5000), "\"url\"\\s*:\\s*\"(http://127\\.0\\.0\\.1:\\d+/#claim=[A-Za-z0-9_-]+)\"");
                    if (match.Success) target = match.Groups[1].Value;
                }
                catch (Exception error) { Log.Write("Could not get a link for the browser: " + error.Message); }
                Browser.Open(target);
            });
        }

        void OnServiceFailed(string message)
        {
            if (quitting) return;
            if (string.IsNullOrEmpty(message)) message = "Restart your PC, then open InboxPilot again. If this keeps happening, install the latest InboxPilot; your data is kept.";
            window.Status("InboxPilot could not start.");
            if (!window.Visible) window.Show();
            MessageWindow.Tell(window, "InboxPilot could not start", message);
            Quit();
        }

        // The service stopped by itself: start it again, unless that keeps happening.
        void OnServiceStopped()
        {
            if (quitting) return;
            if (DateTime.Now - lastRestart > TimeSpan.FromMinutes(10)) restarts = 0;
            if (++restarts > 3) { OnServiceFailed(null); return; }
            lastRestart = DateTime.Now;
            window.Status("InboxPilot is starting again…");
            service.Start();
        }

        // Closing InboxPilot stops the download of an update, so it says so first. True when InboxPilot may close.
        bool MayClose()
        {
            if (quitting || service.Update == "none") return true;
            // The question is open already.
            if (asking) return false;
            asking = true;
            try
            {
                if (window.Visible) window.ShowOnTop();
                var owner = window.Visible ? window : null;
                bool stay;
                if (service.Update == "installing")
                    stay = MessageWindow.Ask(owner, "The update is being installed",
                        "You do not need to close InboxPilot. It closes by itself in a moment and opens again with version " + service.UpdateVersion + ".",
                        "Keep it open", "Close anyway", closingIsYes: true);
                else
                    stay = MessageWindow.Ask(owner, "The update is still downloading",
                        "Version " + service.UpdateVersion + " is not installed yet. Keep InboxPilot open until it is done, or close it now and continue the next time you open it.",
                        "Keep it open", "Close anyway", closingIsYes: true);
                return !stay || quitting;
            }
            finally { asking = false; }
        }

        public void Quit()
        {
            if (quitting) return;
            quitting = true;
            NoticeWindow.CloseAll();
            tray.Visible = false;
            window.Quitting = true;
            if (window.Visible) window.Hide();
            service.Stop();
            tray.Dispose();
            if (!windowClosed && !window.IsDisposed) window.Close();
            ExitThread();
        }
    }

    static class Program
    {
        const string MutexName = "Local\\InboxPilot.Desktop";
        const string ActivateName = "Local\\InboxPilot.Desktop.Activate";

        [STAThread]
        static int Main(string[] args)
        {
            var background = args.Any(arg => string.Equals(arg, "--background", StringComparison.OrdinalIgnoreCase));
            var devtools = args.Any(arg => string.Equals(arg, "--devtools", StringComparison.OrdinalIgnoreCase));
            // Shortcuts and Start with Windows open InboxPilot in its own folder.
            try { Directory.SetCurrentDirectory(Paths.WorkFolder); } catch { }
            bool created;
            using (var mutex = new Mutex(true, MutexName, out created))
            {
                if (!created)
                {
                    // Already open: bring that window forward. Start with Windows does nothing when the app is already running.
                    if (background || SignalRunningCopy()) return 0;
                    // The other copy was closing: wait for it, then start normally.
                    try { if (!mutex.WaitOne(10000)) return 0; }
                    catch (AbandonedMutexException) { }
                }
                try
                {
                    AppDomain.CurrentDomain.AssemblyResolve += ResolveWebView2;
                    Application.EnableVisualStyles();
                    Application.SetCompatibleTextRenderingDefault(false);
                    Log.Start();
                    return Run(background, devtools);
                }
                catch (Exception error)
                {
                    Log.Write("InboxPilot stopped: " + error);
                    MessageWindow.Tell(null, "InboxPilot could not start", "Restart your PC, then open InboxPilot again. If this keeps happening, install the latest InboxPilot; your data is kept.");
                    return 1;
                }
                finally
                {
                    try { mutex.ReleaseMutex(); } catch { }
                }
            }
        }

        static bool SignalRunningCopy()
        {
            for (int attempt = 0; attempt < 30; attempt++)
            {
                EventWaitHandle signal;
                if (EventWaitHandle.TryOpenExisting(ActivateName, out signal))
                {
                    using (signal)
                    {
                        // This copy was just opened by the person, so Windows lets it pass the right to come forward to the open window.
                        Native.AllowSetForegroundWindow(Native.ASFW_ANY);
                        signal.Set();
                    }
                    return true;
                }
                Thread.Sleep(100);
            }
            return false;
        }

        // WebView2's .NET files are loaded from runtime\webview2 rather than the app folder, so it holds only InboxPilot.exe.
        static Assembly ResolveWebView2(object sender, ResolveEventArgs args)
        {
            var name = new AssemblyName(args.Name).Name;
            if (!name.StartsWith("Microsoft.Web.WebView2", StringComparison.OrdinalIgnoreCase)) return null;
            var path = Path.Combine(Paths.WebView2Sdk, name + ".dll");
            return File.Exists(path) ? Assembly.LoadFrom(path) : null;
        }

        // Kept apart from Main so the WebView2 types load only after ResolveWebView2 is in place.
        [MethodImpl(MethodImplOptions.NoInlining)]
        static int Run(bool background, bool devtools)
        {
            var loader = Path.Combine(Paths.WebView2Sdk, Paths.ProcessArchitecture);
            if (File.Exists(Path.Combine(loader, "WebView2Loader.dll"))) CoreWebView2Environment.SetLoaderDllFolderPath(loader);
            LinkHandler.EnsureRegistered();
            using (var activate = new EventWaitHandle(false, EventResetMode.AutoReset, ActivateName))
            {
                var app = new DesktopApp(background, devtools);
                var registration = ThreadPool.RegisterWaitForSingleObject(activate, delegate
                {
                    app.Post(app.Activate);
                }, null, -1, false);
                Application.Run(app);
                registration.Unregister(null);
            }
            return 0;
        }
    }
}
