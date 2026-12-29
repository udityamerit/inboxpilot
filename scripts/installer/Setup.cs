// InboxPilot setup and uninstaller for Windows.
//
// One source file builds both programs with the C# compiler that ships with Windows (.NET Framework 4.x),
// so no build tools need to be installed. The setup carries the portable app package (payload.zip) and the
// uninstaller (uninstall.exe) as resources; the uninstaller is the same program built without them.
// Everything installs for the current Windows account only, so no administrator rights are needed.
// Personal data (profile, resumes, drafts, settings) lives in %LOCALAPPDATA%\InboxPilot Data (in %APPDATA%\OllamaMail
// before 0.4; the app moves it on its first start): setup never touches it, and the uninstaller deletes it only
// when the person ticks the box and confirms. The desktop app's window data
// (WebView2 cache, window position, logs) is in %LOCALAPPDATA%\InboxPilot and is removed with the app.
// Shortcuts open InboxPilot.exe, the desktop app (scripts\desktop\InboxPilot.cs); setup also registers inboxpilot:// links,
// which bring the app back after Google sign-in in the browser.
//
// Command line, for scripted installs and tests:
//   setup         /S  silent    /D=<folder>  install folder    /NODESKTOP  no desktop shortcut    /LAUNCH  open after a silent install
//                 /UPDATE  silent update started by the app itself: keeps the desktop shortcut only if there is one,
//                          and with /LAUNCH opens InboxPilot again even when the update fails (the previous version stays)
//                 /BACKGROUND  with /LAUNCH, open InboxPilot in the notification area instead of a window
// After an update that opens InboxPilot, setup keeps the previous version until the new one has answered that it works
// (Trial, and src\start-check.mjs in the app). Without that answer the previous version comes back and is opened (exit code 1).
//   uninstaller   /S  silent (personal data is kept)
// Exit codes: 0 done, 1 failed, 2 closed before finishing, 3 another setup is already running.
// Steps and errors are written to %TEMP%\InboxPilot-setup.log.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Management;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Security.Principal;
using System.Text.RegularExpressions;
using System.Threading;
using System.Windows.Forms;
using Microsoft.Win32;

using InboxPilotShared;

namespace InboxPilotSetup
{
    sealed class UserError : Exception
    {
        public UserError(string message) : base(message) { }
    }

    sealed class Options
    {
        public bool Silent, NoDesktop, Launch, Update, Background;
        public string Folder;

        public static Options Parse(string[] args)
        {
            var options = new Options();
            foreach (var raw in args)
            {
                var arg = raw.Trim();
                var upper = arg.ToUpperInvariant();
                if (upper == "/S" || upper == "/SILENT") options.Silent = true;
                else if (upper == "/NODESKTOP") options.NoDesktop = true;
                else if (upper == "/LAUNCH") options.Launch = true;
                else if (upper == "/UPDATE") { options.Update = true; options.Silent = true; }
                else if (upper == "/BACKGROUND") options.Background = true;
                else if (upper.StartsWith("/D=")) options.Folder = arg.Substring(3).Trim('"');
            }
            return options;
        }
    }

    static class Log
    {
        public static readonly string FilePath = Path.Combine(Path.GetTempPath(), "InboxPilot-setup.log");
        static readonly object Gate = new object();

        public static void Write(string message)
        {
            try { lock (Gate) File.AppendAllText(FilePath, DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss") + "  " + message + Environment.NewLine); }
            catch { }
        }
    }

    static class App
    {
        public const string Name = "InboxPilot";
        public const string LauncherName = "Start InboxPilot.cmd";
        public const string DesktopName = "InboxPilot.exe";
        public const string LinkKey = @"Software\Classes\inboxpilot";
        public const string SettingsKey = @"Software\InboxPilot";
        public const string UninstallerName = "Uninstall InboxPilot.exe";
        public const string IconName = "InboxPilot.ico";
        public const string MarkerName = ".inboxpilot-install";
        public const string TaskName = "InboxPilot";
        public const string UninstallKey = @"Software\Microsoft\Windows\CurrentVersion\Uninstall\InboxPilot";
        static readonly Regex PackageName = new Regex("\"name\"\\s*:\\s*\"(inboxpilot-local|ollama-mail-local)\"");
        static readonly Regex PackageVersion = new Regex("\"version\"\\s*:\\s*\"([^\"]+)\"");

        public static string Version
        {
            get
            {
                var attributes = Assembly.GetExecutingAssembly().GetCustomAttributes(typeof(AssemblyInformationalVersionAttribute), false);
                return attributes.Length > 0 ? ((AssemblyInformationalVersionAttribute)attributes[0]).InformationalVersion : "";
            }
        }

        public static string DefaultFolder
        {
            get { return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Programs", Name); }
        }

        // Personal data: the folder used from 0.4, and the one used before it, which the app empties on its first start.
        public static string[] DataFolders
        {
            get
            {
                return new[]
                {
                    Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "InboxPilot Data"),
                    Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData), "OllamaMail"),
                };
            }
        }

        // A folder is InboxPilot's own data only when it holds its database, its vault or the encrypted files from before 0.4.
        public static bool IsDataFolder(string folder)
        {
            if (!Directory.Exists(folder)) return false;
            return new[] { "inboxpilot.db", "vault.json", "state.enc", "key.dpapi" }.Any(name => File.Exists(Path.Combine(folder, name)));
        }

        // The desktop app's window data: WebView2 cache and storage, and its service log.
        public static string WindowDataFolder
        {
            get { return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), Name); }
        }

        // What the shortcuts open: the desktop app, or the launcher in copies from before 0.3.0.
        public static string Entry(string folder)
        {
            var desktop = Path.Combine(folder, DesktopName);
            return File.Exists(desktop) ? desktop : Path.Combine(folder, LauncherName);
        }

        // Any copy of the app, including a portable ZIP folder: used only to find running copies to close.
        public static bool IsPackageFolder(string folder)
        {
            try
            {
                var package = Path.Combine(folder, "package.json");
                return File.Exists(package) && PackageName.IsMatch(File.ReadAllText(package));
            }
            catch { return false; }
        }

        // A copy this setup installed. Only such a folder is ever replaced or deleted, so a portable copy,
        // a source checkout or an unrelated folder is never removed by mistake.
        public static bool IsInstalledCopy(string folder)
        {
            return IsPackageFolder(folder)
                && (File.Exists(Path.Combine(folder, DesktopName)) || File.Exists(Path.Combine(folder, LauncherName)))
                && File.Exists(Path.Combine(folder, MarkerName))
                && !Directory.Exists(Path.Combine(folder, ".git"));
        }

        public static string InstalledVersion(string folder)
        {
            try
            {
                var match = PackageVersion.Match(File.ReadAllText(Path.Combine(folder, "package.json")));
                return match.Success ? match.Groups[1].Value : "";
            }
            catch { return ""; }
        }

        public static bool IsEmptyOrMissing(string folder)
        {
            return !Directory.Exists(folder) || !Directory.EnumerateFileSystemEntries(folder).Any();
        }

        public static string Normalize(string path)
        {
            return Path.GetFullPath(path).TrimEnd('\\');
        }

        public static bool SamePath(string a, string b)
        {
            return string.Equals(Normalize(a), Normalize(b), StringComparison.OrdinalIgnoreCase);
        }

        public static bool IsInside(string path, string folder)
        {
            if (string.IsNullOrEmpty(path)) return false;
            try { return Normalize(path).StartsWith(Normalize(folder) + "\\", StringComparison.OrdinalIgnoreCase); }
            catch { return false; }
        }

        public static Icon LoadIcon(int size)
        {
            try
            {
                using (var stream = Assembly.GetExecutingAssembly().GetManifestResourceStream("app.ico"))
                    return stream == null ? null : new Icon(stream, size, size);
            }
            catch { return null; }
        }

        public static void Launch(string folder, bool background = false)
        {
            var entry = Entry(folder);
            var start = new ProcessStartInfo(entry) { WorkingDirectory = folder, UseShellExecute = true };
            if (background && entry.EndsWith(DesktopName, StringComparison.OrdinalIgnoreCase)) start.Arguments = "--background";
            Process.Start(start);
        }

        public static bool TryDelete(string path)
        {
            for (int attempt = 0; attempt < 5; attempt++)
            {
                try
                {
                    if (File.Exists(path)) { File.SetAttributes(path, FileAttributes.Normal); File.Delete(path); }
                    else if (Directory.Exists(path))
                    {
                        foreach (var file in Directory.EnumerateFiles(path, "*", SearchOption.AllDirectories))
                        {
                            var attributes = File.GetAttributes(file);
                            if ((attributes & FileAttributes.ReadOnly) != 0) File.SetAttributes(file, attributes & ~FileAttributes.ReadOnly);
                        }
                        Directory.Delete(path, true);
                    }
                    return true;
                }
                catch (IOException) { }
                catch (UnauthorizedAccessException) { }
                Thread.Sleep(400);
            }
            return false;
        }
    }

    // InboxPilot's service runs as the bundled runtime\node.exe. The desktop app (InboxPilot.exe) starts it and stops it
    // when it closes; copies before 0.3.0 were opened from a launcher, whose cmd.exe window is then the parent.
    static class RunningCopies
    {
        // Services: { process ID, parent process ID }.
        public static List<int[]> Find(string onlyFolder)
        {
            return Search("node.exe", executable =>
            {
                var runtime = Path.GetDirectoryName(executable);
                return string.Equals(Path.GetFileName(runtime), "runtime", StringComparison.OrdinalIgnoreCase) ? Path.GetDirectoryName(runtime) : null;
            }, onlyFolder);
        }

        // Desktop app windows: { process ID, parent process ID }.
        public static List<int[]> FindApps(string onlyFolder)
        {
            return Search(App.DesktopName, Path.GetDirectoryName, onlyFolder);
        }

        public static bool Any()
        {
            return FindApps(null).Count > 0 || Find(null).Count > 0;
        }

        static List<int[]> Search(string name, Func<string, string> packageFolder, string onlyFolder)
        {
            var found = new List<int[]>();
            try
            {
                using (var searcher = new ManagementObjectSearcher("SELECT ProcessId, ParentProcessId, ExecutablePath FROM Win32_Process WHERE Name = '" + name + "'"))
                using (var results = searcher.Get())
                {
                    foreach (ManagementObject process in results)
                    {
                        var executable = process["ExecutablePath"] as string;
                        if (string.IsNullOrEmpty(executable)) continue;
                        var folder = packageFolder(executable);
                        if (folder == null || !App.IsPackageFolder(folder)) continue;
                        if (onlyFolder != null && !App.SamePath(folder, onlyFolder)) continue;
                        found.Add(new[] { Convert.ToInt32(process["ProcessId"]), Convert.ToInt32(process["ParentProcessId"]) });
                    }
                }
            }
            catch (Exception error) { Log.Write("Could not list running programs: " + error.Message); }
            return found;
        }

        // Closes the desktop app first: its service then saves its work and exits by itself. Services still running after
        // a few seconds, and services opened from a launcher, are ended.
        public static void Stop(string onlyFolder)
        {
            var apps = FindApps(onlyFolder);
            foreach (var app in apps) Kill(app[0]);
            for (int wait = 0; apps.Count > 0 && wait < 30 && Find(onlyFolder).Count > 0; wait++) Thread.Sleep(250);
            foreach (var copy in Find(onlyFolder))
            {
                // Close the launcher window first, so it does not stop at "Press any key" when the app exits.
                if (IsLauncher(copy[1])) Kill(copy[1]);
                Kill(copy[0]);
            }
        }

        static bool IsLauncher(int processId)
        {
            try
            {
                using (var searcher = new ManagementObjectSearcher("SELECT Name, CommandLine FROM Win32_Process WHERE ProcessId = " + processId))
                using (var results = searcher.Get())
                {
                    foreach (ManagementObject process in results)
                    {
                        var name = process["Name"] as string;
                        var command = (process["CommandLine"] as string) ?? "";
                        if (string.Equals(name, "cmd.exe", StringComparison.OrdinalIgnoreCase)
                            && (command.IndexOf("Start InboxPilot.cmd", StringComparison.OrdinalIgnoreCase) >= 0
                                || command.IndexOf("Start Ollama Mail.cmd", StringComparison.OrdinalIgnoreCase) >= 0)) return true;
                    }
                }
            }
            catch { }
            return false;
        }

        static void Kill(int processId)
        {
            try
            {
                using (var process = Process.GetProcessById(processId))
                {
                    process.Kill();
                    process.WaitForExit(5000);
                }
                Log.Write("Closed process " + processId);
            }
            catch (Exception error) { Log.Write("Could not close process " + processId + ": " + error.Message); }
        }
    }

    static class Shortcuts
    {
        public static string StartMenu
        {
            get { return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Programs), App.Name + ".lnk"); }
        }

        public static string Desktop
        {
            get { return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory), App.Name + ".lnk"); }
        }

        public static void Create(string path, string folder)
        {
            dynamic shell = Activator.CreateInstance(Type.GetTypeFromProgID("WScript.Shell"));
            try
            {
                dynamic link = shell.CreateShortcut(path);
                link.TargetPath = App.Entry(folder);
                link.WorkingDirectory = folder;
                link.IconLocation = Path.Combine(folder, App.IconName) + ",0";
                link.Description = "Open InboxPilot";
                link.Save();
            }
            finally { Marshal.FinalReleaseComObject(shell); }
        }

        // Removes a shortcut only when it opens something inside the given folder.
        public static void RemoveIfInside(string path, string folder)
        {
            if (!File.Exists(path)) return;
            dynamic shell = Activator.CreateInstance(Type.GetTypeFromProgID("WScript.Shell"));
            try
            {
                string target = shell.CreateShortcut(path).TargetPath;
                if (App.IsInside(target, folder)) { File.Delete(path); Log.Write("Removed shortcut " + path); }
            }
            finally { Marshal.FinalReleaseComObject(shell); }
        }
    }

    // The "Start with Windows" setting is a Task Scheduler task that runs after sign-in: the desktop app in the background
    // (InboxPilot.exe --background, a tray icon without a window), or the service itself in copies before 0.3.0.
    static class StartupTask
    {
        static dynamic RootFolder()
        {
            dynamic service = Activator.CreateInstance(Type.GetTypeFromProgID("Schedule.Service"));
            service.Connect();
            return service.GetFolder("\\");
        }

        static dynamic Find(dynamic folder)
        {
            try { return folder.GetTask(App.TaskName); }
            catch (Exception) { return null; }
        }

        // Points an existing task at this copy, so the setting keeps working after an update or a move.
        public static bool Retarget(string installFolder)
        {
            dynamic folder = RootFolder();
            dynamic task = Find(folder);
            if (task == null) return false;
            dynamic definition = task.Definition;
            var desktop = Path.Combine(installFolder, App.DesktopName);
            foreach (dynamic action in definition.Actions)
            {
                if ((int)action.Type != 0) continue;
                if (File.Exists(desktop))
                {
                    action.Path = desktop;
                    action.Arguments = "--background";
                }
                else
                {
                    action.Path = Path.Combine(installFolder, "runtime", "node.exe");
                    action.Arguments = "\"" + Path.Combine(installFolder, "src", "server.mjs") + "\"";
                }
                action.WorkingDirectory = installFolder;
            }
            folder.RegisterTaskDefinition(App.TaskName, definition, 6, WindowsIdentity.GetCurrent().Name, null, 3);
            return true;
        }

        public static void RemoveIfInside(string installFolder)
        {
            dynamic folder = RootFolder();
            dynamic task = Find(folder);
            if (task == null) return;
            foreach (dynamic action in task.Definition.Actions)
            {
                if ((int)action.Type == 0 && App.IsInside((string)action.Path, installFolder))
                {
                    folder.DeleteTask(App.TaskName, 0);
                    Log.Write("Removed the Start with Windows task");
                    return;
                }
            }
        }
    }

    // inboxpilot:// links open the desktop app; the page shown after Google sign-in uses one to bring the app back.
    static class Links
    {
        public static void Register(string folder)
        {
            var desktop = Path.Combine(folder, App.DesktopName);
            if (!File.Exists(desktop)) return;
            using (var root = Registry.CurrentUser.CreateSubKey(App.LinkKey))
            {
                root.SetValue("", "URL:InboxPilot");
                root.SetValue("URL Protocol", "");
                using (var icon = root.CreateSubKey("DefaultIcon")) icon.SetValue("", "\"" + desktop + "\",0");
                using (var command = root.CreateSubKey(@"shell\open\command")) command.SetValue("", "\"" + desktop + "\" \"%1\"");
            }
        }

        // Removes the link only when it opens this copy, so a portable copy that registered itself keeps working.
        public static void RemoveIfInside(string folder)
        {
            using (var command = Registry.CurrentUser.OpenSubKey(App.LinkKey + @"\shell\open\command"))
            {
                var value = command == null ? null : command.GetValue("") as string;
                var match = value == null ? null : Regex.Match(value, "^\"([^\"]+)\"");
                if (match == null || !match.Success || !App.IsInside(match.Groups[1].Value, folder)) return;
            }
            Registry.CurrentUser.DeleteSubKeyTree(App.LinkKey, false);
            Log.Write("Removed inboxpilot:// links");
        }
    }

    // The entry in Settings > Apps > Installed apps.
    static class Registration
    {
        public static void Write(string folder, string version)
        {
            long sizeKb = new DirectoryInfo(folder).EnumerateFiles("*", SearchOption.AllDirectories).Sum(file => file.Length) / 1024;
            using (var key = Registry.CurrentUser.CreateSubKey(App.UninstallKey))
            {
                var uninstaller = Path.Combine(folder, App.UninstallerName);
                key.SetValue("DisplayName", App.Name);
                key.SetValue("DisplayVersion", version);
                key.SetValue("Publisher", App.Name);
                key.SetValue("DisplayIcon", File.Exists(Path.Combine(folder, App.DesktopName)) ? Path.Combine(folder, App.DesktopName) + ",0" : Path.Combine(folder, App.IconName));
                key.SetValue("InstallLocation", folder);
                key.SetValue("UninstallString", "\"" + uninstaller + "\"");
                key.SetValue("QuietUninstallString", "\"" + uninstaller + "\" /S");
                key.SetValue("URLInfoAbout", "https://github.com/udityamerit/inboxpilot-releases");
                key.SetValue("InstallDate", DateTime.Now.ToString("yyyyMMdd"));
                key.SetValue("EstimatedSize", (int)Math.Min(int.MaxValue, sizeKb), RegistryValueKind.DWord);
                key.SetValue("NoModify", 1, RegistryValueKind.DWord);
                key.SetValue("NoRepair", 1, RegistryValueKind.DWord);
            }
        }

        public static void RemoveIfFor(string folder)
        {
            using (var key = Registry.CurrentUser.OpenSubKey(App.UninstallKey))
            {
                if (key == null) return;
                var location = key.GetValue("InstallLocation") as string;
                if (string.IsNullOrEmpty(location) || !App.SamePath(location, folder)) return;
            }
            Registry.CurrentUser.DeleteSubKeyTree(App.UninstallKey, false);
        }
    }

    sealed class Installer
    {
        public string Folder;
        public bool DesktopShortcut = true;
        public Action<int, string> Progress = delegate { };
        public readonly List<string> Notes = new List<string>();
        // Where the version before is kept after an update, or null after a first install. Delete it once it is not needed.
        public string Previous;

        public void Run()
        {
            var folder = App.Normalize(Folder);
            Log.Write("Installing InboxPilot " + App.Version + " to " + folder);
            var parent = Path.GetDirectoryName(folder);
            if (string.IsNullOrEmpty(parent)) throw new UserError("Choose a folder for InboxPilot, not the top of a drive.");
            if (!App.IsEmptyOrMissing(folder) && !App.IsInstalledCopy(folder))
                throw new UserError("The folder " + folder + " already contains other files. Choose an empty folder or the folder InboxPilot was installed in.");
            Directory.CreateDirectory(parent);

            Progress(2, "Closing InboxPilot...");
            RunningCopies.Stop(null);
            // A version kept by a setup that was ended before it could remove it, for example by a shutdown.
            foreach (var left in Directory.GetDirectories(parent, Path.GetFileName(folder) + ".old-*"))
                if (App.IsInstalledCopy(left) && !App.TryDelete(left)) Log.Write("Could not remove the earlier version at " + left);

            var suffix = NewSuffix();
            var staging = folder + ".installing-" + suffix;
            try
            {
                Extract(staging);
                using (var source = Assembly.GetExecutingAssembly().GetManifestResourceStream("uninstall.exe"))
                using (var target = File.Create(Path.Combine(staging, App.UninstallerName)))
                    source.CopyTo(target);
                File.WriteAllText(Path.Combine(staging, App.MarkerName), "InboxPilot " + App.Version + " installed by setup on " + DateTime.Now.ToString("yyyy-MM-dd") + Environment.NewLine);
                Progress(88, "Replacing the previous version...");
                Previous = Swap(staging, folder, suffix);
            }
            finally
            {
                if (Directory.Exists(staging)) App.TryDelete(staging);
            }

            Progress(92, "Creating shortcuts...");
            Shortcuts.Create(Shortcuts.StartMenu, folder);
            if (DesktopShortcut) Shortcuts.Create(Shortcuts.Desktop, folder);
            Registration.Write(folder, App.Version);
            try { Links.Register(folder); }
            catch (Exception error) { Log.Write("Could not register inboxpilot:// links: " + error.Message); }
            try
            {
                if (StartupTask.Retarget(folder)) Log.Write("Start with Windows now opens " + folder);
            }
            catch (Exception error)
            {
                Log.Write("Could not update the Start with Windows task: " + error.Message);
                Notes.Add("Turn Start with Windows off and on again in InboxPilot's settings to keep it working.");
            }
            Progress(100, "InboxPilot " + App.Version + " is installed.");
            Log.Write("Installed " + App.Version);
        }

        void Extract(string staging)
        {
            var root = App.Normalize(staging) + "\\";
            Directory.CreateDirectory(root);
            using (var stream = Assembly.GetExecutingAssembly().GetManifestResourceStream("payload.zip"))
            using (var zip = new ZipArchive(stream, ZipArchiveMode.Read))
            {
                int total = zip.Entries.Count, done = 0;
                foreach (var entry in zip.Entries)
                {
                    done++;
                    // Every file sits under the package's top folder (InboxPilot-<version>-windows-<arch>/), which is dropped.
                    var name = entry.FullName.Replace('\\', '/');
                    var slash = name.IndexOf('/');
                    if (slash < 0 || slash == name.Length - 1) continue;
                    var target = Path.GetFullPath(Path.Combine(root, name.Substring(slash + 1).Replace('/', '\\')));
                    if (!target.StartsWith(root, StringComparison.OrdinalIgnoreCase)) throw new InvalidDataException("The package contains an unsafe path: " + entry.FullName);
                    if (name.EndsWith("/")) Directory.CreateDirectory(target);
                    else
                    {
                        Directory.CreateDirectory(Path.GetDirectoryName(target));
                        entry.ExtractToFile(target, true);
                    }
                    if (done % 40 == 0 || done == total) Progress(5 + (int)(80L * done / total), "Copying files... " + done + " of " + total);
                }
            }
            if (!App.IsPackageFolder(staging) || !File.Exists(Path.Combine(staging, "runtime", "node.exe")) || !File.Exists(Path.Combine(staging, App.DesktopName)))
                throw new UserError("This setup file is incomplete. Download InboxPilot again.");
        }

        public static string NewSuffix() { return Guid.NewGuid().ToString("N").Substring(0, 8); }

        // Puts staging in the folder's place. Returns where the version before is now, or null when there was none.
        public static string Swap(string staging, string folder, string suffix)
        {
            string previous = null;
            if (Directory.Exists(folder))
            {
                var empty = App.IsEmptyOrMissing(folder);
                var aside = folder + ".old-" + suffix;
                for (int attempt = 1; ; attempt++)
                {
                    try
                    {
                        if (empty) Directory.Delete(folder);
                        else { Directory.Move(folder, aside); previous = aside; }
                        break;
                    }
                    catch (Exception error)
                    {
                        if (!(error is IOException) && !(error is UnauthorizedAccessException)) throw;
                        // A program started in the folder keeps the folder itself in use while every file in it can still be
                        // replaced: for example Ollama and its model runners when InboxPilot 0.3.3 or older started them.
                        // Then the folder stays and its contents are swapped.
                        if (attempt >= 4 && SwapContents(staging, folder, aside)) return aside;
                        if (attempt >= 12) throw new UserError("Windows is still using files in " + folder + ". Close InboxPilot and any window open in that folder, then try again.");
                        Thread.Sleep(500);
                    }
                }
            }
            try { Directory.Move(staging, folder); }
            catch
            {
                if (previous != null) { try { Directory.Move(previous, folder); } catch { } }
                throw;
            }
            return previous;
        }

        // Moves the folder's entries to previous, then the new version's entries into the folder. When an entry cannot be
        // moved, every entry is moved back where it was and the result is false.
        static bool SwapContents(string staging, string folder, string previous)
        {
            var moved = new List<KeyValuePair<string, string>>();
            try
            {
                Directory.CreateDirectory(previous);
                foreach (var entry in Directory.GetFileSystemEntries(folder)) MoveEntry(entry, Path.Combine(previous, Path.GetFileName(entry)), moved);
                foreach (var entry in Directory.GetFileSystemEntries(staging)) MoveEntry(entry, Path.Combine(folder, Path.GetFileName(entry)), moved);
            }
            catch (Exception error)
            {
                Log.Write("Could not replace the contents of " + folder + ": " + error.Message);
                for (int index = moved.Count - 1; index >= 0; index--)
                {
                    try { MoveEntry(moved[index].Value, moved[index].Key, null); }
                    catch (Exception undo)
                    {
                        Log.Write("Could not move " + moved[index].Value + " back: " + undo.Message);
                        throw new UserError("The update could not finish, and part of the previous version is in " + previous + ". Run the setup again.");
                    }
                }
                try { Directory.Delete(previous); } catch { }
                if (error is IOException || error is UnauthorizedAccessException) return false;
                throw;
            }
            Log.Write("The folder " + folder + " was in use by another program, so its contents were replaced");
            try { if (Directory.Exists(staging) && App.IsEmptyOrMissing(staging)) Directory.Delete(staging); } catch { }
            return true;
        }

        static void MoveEntry(string source, string target, List<KeyValuePair<string, string>> moved)
        {
            if (Directory.Exists(source)) Directory.Move(source, target);
            else File.Move(source, target);
            if (moved != null) moved.Add(new KeyValuePair<string, string>(source, target));
        }
    }

    // After an update the version before stays on the PC until the new one has shown that it works. The app's service looks at
    // its parts and waits for its window, then writes its answer (src\start-check.mjs). Without a good answer the version
    // before comes back by itself, with the data it knows.
    static class Trial
    {
        const int Longest = 240, WithoutService = 45;
        static string InUpdates(string name) { return Path.Combine(App.WindowDataFolder, "updates", name); }
        static string Question { get { return InUpdates("start-check.json"); } }
        static string Answer { get { return InUpdates("start-result.json"); } }

        // Written before the new version opens, so that it knows it is asked.
        public static void Ask(bool window)
        {
            Directory.CreateDirectory(InUpdates(""));
            File.Delete(Answer);
            File.WriteAllText(Question, "{\"version\":\"" + App.Version + "\",\"window\":" + (window ? "true" : "false") + "}");
        }

        // Waits for the answer, then removes the version that is not needed any more. False: the version before is back.
        public static bool Finish(string folder, string previous, bool background)
        {
            string restore;
            if (Passed(folder, out restore))
            {
                Clear();
                if (!App.TryDelete(previous)) Log.Write("Could not remove the previous version at " + previous);
                return true;
            }
            try { Return(folder, previous, restore); }
            catch (Exception error) { Log.Write("Could not bring the previous version back from " + previous + ": " + error); }
            Clear();
            try { App.Launch(folder, background); } catch (Exception error) { Log.Write("Could not open InboxPilot: " + error.Message); }
            return false;
        }

        static void Clear()
        {
            foreach (var file in new[] { Question, Answer }) { try { File.Delete(file); } catch { } }
        }

        static bool Passed(string folder, out string restore)
        {
            restore = "";
            var clock = Stopwatch.StartNew();
            double seen = 0;
            while (clock.Elapsed.TotalSeconds < Longest)
            {
                Thread.Sleep(2000);
                string answer = "";
                try { if (File.Exists(Answer)) answer = File.ReadAllText(Answer); } catch (IOException) { continue; }
                var copy = Regex.Match(answer, "\"restore\"\\s*:\\s*\"(update-[\\w.]+-to-[\\w.]+-\\d{8}-\\d{6})\"");
                if (copy.Success) restore = copy.Groups[1].Value;
                var ok = Regex.Match(answer, "\"ok\"\\s*:\\s*(true|false)");
                if (ok.Success)
                {
                    var reason = Regex.Match(answer, "\"reason\"\\s*:\\s*\"([^\"]*)\"");
                    Log.Write(ok.Groups[1].Value == "true" ? "InboxPilot " + App.Version + " works" : "InboxPilot " + App.Version + " found a problem: " + reason.Groups[1].Value);
                    return ok.Groups[1].Value == "true";
                }
                // Its service does not run: it ended right after it started, or never started.
                if (RunningCopies.Find(folder).Count > 0) seen = clock.Elapsed.TotalSeconds;
                else if (clock.Elapsed.TotalSeconds - seen > WithoutService) { Log.Write("InboxPilot " + App.Version + " did not stay open"); return false; }
            }
            Log.Write("InboxPilot " + App.Version + " did not answer");
            return false;
        }

        static void Return(string folder, string previous, string restore)
        {
            var version = App.InstalledVersion(previous);
            Log.Write("Bringing back InboxPilot " + version);
            RunningCopies.Stop(null);
            var failed = Installer.Swap(previous, folder, Installer.NewSuffix());
            try { BringBackData(version, restore); }
            catch (Exception error) { Log.Write("Could not bring the data of " + version + " back: " + error.Message); }
            Registration.Write(folder, version);
            try { Links.Register(folder); } catch (Exception error) { Log.Write("Could not register inboxpilot:// links: " + error.Message); }
            // The version before says what happened, and does not install the same update by itself again.
            var note = "{\"version\":\"" + App.Version + "\",\"at\":\"" + DateTime.UtcNow.ToString("yyyy-MM-ddTHH:mm:ssZ") + "\"}";
            foreach (var name in new[] { "pending.json", "returned.json" }) File.WriteAllText(InUpdates(name), note);
            if (failed != null && !App.TryDelete(failed)) Log.Write("Could not remove " + failed);
            Log.Write("InboxPilot " + version + " is back");
        }

        // Only an update that stores the data in another way names a copy to bring back: the one it made before it began.
        // The newer data is put aside like any other copy, never deleted here.
        static void BringBackData(string version, string restore)
        {
            var data = App.DataFolders[0];
            if (!File.Exists(Path.Combine(data, "inboxpilot.db"))) return;
            if (restore != "")
            {
                var copy = Path.Combine(data, "backup", restore);
                if (!File.Exists(Path.Combine(copy, "inboxpilot.db"))) throw new IOException("the copy " + restore + " is missing");
                var aside = Path.Combine(data, "backup", "update-" + App.Version + "-to-" + version + "-" + DateTime.UtcNow.ToString("yyyyMMdd-HHmmss"));
                Directory.CreateDirectory(aside);
                foreach (var name in new[] { "inboxpilot.db", "inboxpilot.db-wal", "inboxpilot.db-shm", "vault.json" })
                    if (File.Exists(Path.Combine(data, name))) File.Move(Path.Combine(data, name), Path.Combine(aside, name));
                foreach (var name in new[] { "inboxpilot.db", "vault.json" })
                    if (File.Exists(Path.Combine(copy, name))) File.Copy(Path.Combine(copy, name), Path.Combine(data, name));
                Log.Write("The data from before the update is back");
            }
            File.WriteAllText(Path.Combine(data, "data-version.json"), "{\"version\":\"" + version + "\"}");
        }
    }

    sealed class Uninstaller
    {
        public string Folder;
        public bool DeleteData;
        public Action<int, string> Progress = delegate { };
        public readonly List<string> Notes = new List<string>();

        public void Run()
        {
            var folder = App.Normalize(Folder);
            if (!App.IsInstalledCopy(folder)) throw new UserError("This uninstaller is not inside an installed copy of InboxPilot, so nothing was removed.");
            Log.Write("Uninstalling InboxPilot from " + folder + (DeleteData ? " and deleting personal data" : ""));

            Progress(5, "Closing InboxPilot...");
            RunningCopies.Stop(folder);

            Progress(15, "Removing shortcuts...");
            Shortcuts.RemoveIfInside(Shortcuts.StartMenu, folder);
            Shortcuts.RemoveIfInside(Shortcuts.Desktop, folder);
            try { StartupTask.RemoveIfInside(folder); }
            catch (Exception error)
            {
                Log.Write("Could not remove the Start with Windows task: " + error.Message);
                Notes.Add("Remove the InboxPilot task in Task Scheduler if it is still listed.");
            }
            Registration.RemoveIfFor(folder);
            try { Links.RemoveIfInside(folder); }
            catch (Exception error) { Log.Write("Could not remove inboxpilot:// links: " + error.Message); }

            Progress(25, "Removing files...");
            var self = Assembly.GetExecutingAssembly().Location;
            var entries = Directory.EnumerateFileSystemEntries(folder).Where(entry => !App.SamePath(entry, self)).ToList();
            var failed = 0;
            for (int index = 0; index < entries.Count; index++)
            {
                if (!App.TryDelete(entries[index])) { failed++; Log.Write("Could not remove " + entries[index]); }
                Progress(25 + 65 * (index + 1) / Math.Max(1, entries.Count), "Removing files...");
            }
            if (failed > 0) Notes.Add("Some files are in use and were left in " + folder + ". Delete that folder after restarting Windows.");

            // The desktop app's window cache, window position and logs. Only the app's own folder, recognised by its contents.
            var windowData = App.WindowDataFolder;
            if (Directory.Exists(Path.Combine(windowData, "WebView2")) || Directory.Exists(Path.Combine(windowData, "logs")))
            {
                if (App.TryDelete(windowData)) Log.Write("Removed window data in " + windowData);
                else Log.Write("Could not remove window data in " + windowData);
            }
            try { Registry.CurrentUser.DeleteSubKeyTree(App.SettingsKey, false); } catch { }

            if (DeleteData)
            {
                Progress(94, "Deleting your InboxPilot data...");
                // Only the app's own data folders, recognised by their files.
                foreach (var data in App.DataFolders.Where(App.IsDataFolder))
                {
                    if (!App.TryDelete(data)) Notes.Add("Your data could not be deleted completely. It is in " + data + ".");
                    else Log.Write("Deleted personal data in " + data);
                }
            }
            Progress(100, "InboxPilot was removed.");
            Log.Write("Uninstalled");
        }

        // A running program cannot delete its own file, so a hidden command removes the uninstaller and the then-empty
        // folder once this process has exited. rmdir without /s only removes an empty folder.
        public static void RemoveSelfLater(string folder)
        {
            var self = Assembly.GetExecutingAssembly().Location;
            var command = "/d /c ping 127.0.0.1 -n 3 >nul & del /f /q \"" + self + "\" & rmdir /q \"" + App.Normalize(folder) + "\"";
            Process.Start(new ProcessStartInfo(Path.Combine(Environment.SystemDirectory, "cmd.exe"), command)
            {
                CreateNoWindow = true, UseShellExecute = false, WindowStyle = ProcessWindowStyle.Hidden, WorkingDirectory = Path.GetTempPath(),
            });
        }
    }

    sealed class SetupForm : Form
    {
        readonly bool uninstall;
        string folder;
        readonly PictureBox picture;
        readonly TextBox folderBox;
        readonly Button changeButton, primary, secondary;
        readonly CheckBox desktopBox, launchBox, dataBox;
        readonly Label notice, status, pathLabel;
        readonly ProgressBar bar;
        bool working, finished;
        public int ExitCode = 2;
        // After an update: the version before, kept until the new one works, and whether the new one was opened from here.
        public string Previous;
        public bool Opened;
        public string InstalledTo { get { return folder; } }

        public SetupForm(bool uninstall, string folder)
        {
            this.uninstall = uninstall;
            this.folder = App.Normalize(folder);
            SuspendLayout();
            Font = new Font("Segoe UI", 9F);
            Text = uninstall ? "Uninstall InboxPilot" : "InboxPilot " + App.Version + " Setup";
            FormBorderStyle = FormBorderStyle.FixedDialog;
            MaximizeBox = false;
            StartPosition = FormStartPosition.CenterScreen;
            var windowIcon = App.LoadIcon(32);
            if (windowIcon != null) Icon = windowIcon;

            var header = new Panel { BackColor = Color.White, Location = new Point(0, 0), Size = new Size(540, 72) };
            picture = new PictureBox { Location = new Point(20, 12), Size = new Size(48, 48), SizeMode = PictureBoxSizeMode.Zoom };
            var title = new Label
            {
                AutoSize = true, Location = new Point(80, 12), Font = new Font("Segoe UI Semibold", 12F),
                Text = (uninstall ? "Uninstall InboxPilot " : "Install InboxPilot ") + App.Version,
            };
            var subtitle = new Label
            {
                AutoSize = true, Location = new Point(82, 40), ForeColor = Color.FromArgb(85, 85, 85),
                Text = uninstall ? "Removes the app from this Windows account." : "Installs for your Windows account. No administrator rights needed.",
            };
            header.Controls.AddRange(new Control[] { picture, title, subtitle });
            var rule = new Label { BorderStyle = BorderStyle.Fixed3D, Location = new Point(0, 72), Size = new Size(540, 2) };
            Controls.AddRange(new Control[] { header, rule });

            if (uninstall)
            {
                Controls.Add(new Label { AutoSize = true, Location = new Point(20, 86), Text = "Removes the app, its shortcuts and its Start with Windows task from:" });
                pathLabel = new Label { Location = new Point(20, 108), Size = new Size(500, 20), Font = new Font("Segoe UI Semibold", 9F), Text = this.folder };
                Controls.Add(pathLabel);
                dataBox = new CheckBox { Location = new Point(20, 140), Size = new Size(500, 22), Text = "Also delete my InboxPilot data from this computer" };
                Controls.Add(dataBox);
                Controls.Add(new Label
                {
                    Location = new Point(38, 164), Size = new Size(482, 62), ForeColor = Color.FromArgb(85, 85, 85),
                    Text = "Your profile, resumes, drafts, settings and saved Gmail sign-in. Leave this unticked to keep them for a later install. "
                         + "To also remove InboxPilot's access in your Google Account, disconnect Gmail in InboxPilot first.",
                });
            }
            else
            {
                Controls.Add(new Label { AutoSize = true, Location = new Point(20, 86), Text = "Install folder" });
                folderBox = new TextBox { Location = new Point(20, 106), Size = new Size(402, 23), ReadOnly = true, Text = this.folder };
                changeButton = new Button { Location = new Point(430, 105), Size = new Size(90, 26), Text = "Change..." };
                changeButton.Click += delegate { ChooseFolder(); };
                desktopBox = new CheckBox { Location = new Point(20, 140), Size = new Size(500, 22), Text = "Create a desktop shortcut", Checked = true };
                launchBox = new CheckBox { Location = new Point(20, 164), Size = new Size(500, 22), Text = "Open InboxPilot when setup finishes", Checked = true };
                notice = new Label { Location = new Point(20, 192), Size = new Size(500, 36), ForeColor = Color.FromArgb(85, 85, 85) };
                Controls.AddRange(new Control[] { folderBox, changeButton, desktopBox, launchBox, notice });
            }

            bar = new ProgressBar { Location = new Point(20, 236), Size = new Size(500, 16), Minimum = 0, Maximum = 100 };
            status = new Label { Location = new Point(20, 258), Size = new Size(500, 34) };
            primary = new Button { Location = new Point(334, 298), Size = new Size(90, 28), Text = uninstall ? "Uninstall" : "Install" };
            secondary = new Button { Location = new Point(430, 298), Size = new Size(90, 28), Text = "Cancel", DialogResult = DialogResult.Cancel };
            primary.Click += delegate { OnPrimary(); };
            Controls.AddRange(new Control[] { bar, status, primary, secondary });
            AcceptButton = primary;
            CancelButton = secondary;

            AutoScaleDimensions = new SizeF(96F, 96F);
            AutoScaleMode = AutoScaleMode.Dpi;
            ClientSize = new Size(540, 340);
            ResumeLayout(false);
            PerformLayout();
        }

        protected override void OnLoad(EventArgs e)
        {
            base.OnLoad(e);
            // Pick the icon frame that matches the scaled picture size, so it stays sharp at any display scale.
            var icon = App.LoadIcon(picture.Width);
            if (icon != null) picture.Image = icon.ToBitmap();
            if (!uninstall) UpdateNotice();
            if (pathLabel != null) pathLabel.Text = Compact(folder, pathLabel.Font, pathLabel.Width);
            // Start on the main button rather than in the read-only folder box, which would show its text selected.
            ActiveControl = primary;
        }

        // Shortens a long path in the middle (C:\Users\...\Programs\InboxPilot) so its start and end stay visible on one line.
        static string Compact(string path, Font font, int width)
        {
            if (TextRenderer.MeasureText(path, font).Width <= width) return path;
            var parts = path.Split('\\');
            for (int drop = 1; drop < parts.Length - 1; drop++)
            {
                var candidate = parts[0] + "\\...\\" + string.Join("\\", parts, 1 + drop, parts.Length - 1 - drop);
                if (TextRenderer.MeasureText(candidate, font).Width <= width) return candidate;
            }
            return "...\\" + parts[parts.Length - 1];
        }

        protected override void OnFormClosing(FormClosingEventArgs e)
        {
            if (working) e.Cancel = true;
            base.OnFormClosing(e);
        }

        void UpdateNotice()
        {
            var parts = new List<string>();
            if (App.IsInstalledCopy(folder))
            {
                var current = App.InstalledVersion(folder);
                parts.Add("InboxPilot " + current + " in this folder will be " + (current == App.Version ? "reinstalled." : "updated."));
            }
            if (RunningCopies.Any()) parts.Add("InboxPilot is open; setup will close it first.");
            parts.Add("Your profile, resumes, drafts and settings are kept.");
            notice.Text = string.Join(" ", parts);
        }

        void ChooseFolder()
        {
            using (var dialog = new FolderBrowserDialog { Description = "Choose where to install InboxPilot.", ShowNewFolderButton = true })
            {
                var parent = Path.GetDirectoryName(folder);
                if (Directory.Exists(parent)) dialog.SelectedPath = parent;
                if (dialog.ShowDialog(this) != DialogResult.OK) return;
                var chosen = App.Normalize(dialog.SelectedPath);
                // A folder that already holds other files gets an InboxPilot folder inside it.
                if (!string.Equals(Path.GetFileName(chosen), App.Name, StringComparison.OrdinalIgnoreCase) && !App.IsEmptyOrMissing(chosen) && !App.IsInstalledCopy(chosen))
                    chosen = Path.Combine(chosen, App.Name);
                folder = chosen;
                folderBox.Text = folder;
                UpdateNotice();
            }
        }

        void OnPrimary()
        {
            if (finished)
            {
                if (!uninstall && launchBox.Checked)
                {
                    try { if (Previous != null) Trial.Ask(true); App.Launch(folder); Opened = true; }
                    catch (Exception error) { Log.Write("Could not open InboxPilot: " + error); MessageWindow.Tell(this, "InboxPilot is installed", "It could not be opened just now. Open InboxPilot from the Start menu."); }
                }
                Close();
                return;
            }
            var deleteData = dataBox != null && dataBox.Checked;
            if (deleteData && !MessageWindow.Ask(this, "Delete your InboxPilot data?",
                    "Your profile, resumes, drafts, settings and saved Gmail sign-in will be deleted from this PC. This cannot be undone.",
                    "Delete my data", "Keep it", true)) return;

            var target = folder;
            var desktop = desktopBox != null && desktopBox.Checked;
            working = true;
            SetInputs(false);
            status.ForeColor = SystemColors.ControlText;
            Action<int, string> report = (percent, text) => BeginInvoke(new Action(() => { bar.Value = Math.Max(0, Math.Min(100, percent)); status.Text = text; }));
            var thread = new Thread(() =>
            {
                try
                {
                    List<string> notes;
                    if (uninstall) { var job = new Uninstaller { Folder = target, DeleteData = deleteData, Progress = report }; job.Run(); notes = job.Notes; }
                    else { var job = new Installer { Folder = target, DesktopShortcut = desktop, Progress = report }; job.Run(); notes = job.Notes; Previous = job.Previous; }
                    BeginInvoke(new Action(() => Done(null, notes)));
                }
                catch (Exception error)
                {
                    Log.Write("Failed: " + error);
                    BeginInvoke(new Action(() => Done(error, null)));
                }
            });
            thread.IsBackground = true;
            thread.SetApartmentState(ApartmentState.STA);
            thread.Start();
        }

        void SetInputs(bool enabled)
        {
            primary.Enabled = enabled;
            secondary.Enabled = enabled;
            foreach (Control control in new Control[] { changeButton, desktopBox, launchBox, dataBox })
                if (control != null) control.Enabled = enabled;
        }

        void Done(Exception error, List<string> notes)
        {
            working = false;
            if (error == null)
            {
                finished = true;
                ExitCode = 0;
                bar.Value = 100;
                status.Text = (uninstall ? "InboxPilot was removed." : "InboxPilot " + App.Version + " is installed.") + (notes.Count > 0 ? " " + string.Join(" ", notes) : "");
                primary.Text = uninstall ? "Close" : "Finish";
                primary.Enabled = true;
                secondary.Visible = false;
                CancelButton = primary;
                primary.Focus();
                return;
            }
            ExitCode = 1;
            var message = error is UserError ? error.Message : uninstall ? "InboxPilot could not be removed. Close InboxPilot, then try again." : "InboxPilot could not be installed. Close InboxPilot if it is open, check that your PC has at least 1 GB of free space, then try again.";
            status.ForeColor = Color.Firebrick;
            status.Text = message;
            SetInputs(true);
            primary.Text = "Try again";
            MessageWindow.Tell(this, uninstall ? "InboxPilot was not removed" : "InboxPilot was not installed", message);
        }
    }

    static class Program
    {
        // What happens to the version before once the new one is in place: it waits for the new one's answer when that was
        // opened, and goes at once when it was not.
        static bool Settle(string folder, string previous, bool opened, bool background)
        {
            if (previous == null) return true;
            if (opened) return Trial.Finish(folder, previous, background);
            if (!App.TryDelete(previous)) Log.Write("Could not remove the previous version at " + previous);
            return true;
        }

        [STAThread]
        static int Main(string[] args)
        {
            var options = Options.Parse(args);
            // Started from inside the app folder (for example by the app's own update), setup would keep that folder in use,
            // and Windows could not replace it.
            try { Directory.SetCurrentDirectory(Path.GetTempPath()); } catch { }
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            bool created;
            using (var mutex = new Mutex(true, "Local\\InboxPilotSetup", out created))
            {
                if (!created)
                {
                    if (!options.Silent) MessageWindow.Tell(null, "Setup is already open", "InboxPilot setup is already running in another window.");
                    return 3;
                }
                var isSetup = Assembly.GetExecutingAssembly().GetManifestResourceInfo("payload.zip") != null;
                try
                {
                    if (isSetup)
                    {
                        var target = string.IsNullOrEmpty(options.Folder) ? App.DefaultFolder : options.Folder;
                        if (!Path.IsPathRooted(target)) throw new UserError("The install folder must be a full path, such as C:\\Apps\\InboxPilot.");
                        if (options.Silent)
                        {
                            var desktop = !options.NoDesktop && (!options.Update || File.Exists(Shortcuts.Desktop));
                            var job = new Installer { Folder = target, DesktopShortcut = desktop };
                            var folder = App.Normalize(target);
                            try { job.Run(); }
                            finally
                            {
                                // An update from the app reopens it either way: after a failed update the previous version is still in place.
                                if (options.Launch && File.Exists(App.Entry(folder)))
                                {
                                    try { if (job.Previous != null) Trial.Ask(!options.Background); }
                                    catch (Exception error) { Log.Write("Could not ask the new version for its answer: " + error.Message); }
                                    try { App.Launch(folder, options.Background); }
                                    catch (Exception error) { Log.Write("Could not open InboxPilot: " + error.Message); }
                                }
                            }
                            return Settle(folder, job.Previous, options.Launch, options.Background) ? 0 : 1;
                        }
                        using (var form = new SetupForm(false, target))
                        {
                            Application.Run(form);
                            return form.ExitCode == 0 && !Settle(form.InstalledTo, form.Previous, form.Opened, false) ? 1 : form.ExitCode;
                        }
                    }

                    var installed = Path.GetDirectoryName(Assembly.GetExecutingAssembly().Location);
                    int code;
                    if (options.Silent)
                    {
                        new Uninstaller { Folder = installed }.Run();
                        code = 0;
                    }
                    else
                    {
                        if (!App.IsInstalledCopy(installed)) throw new UserError("This uninstaller is not inside an installed copy of InboxPilot, so nothing was removed.");
                        using (var form = new SetupForm(true, installed))
                        {
                            Application.Run(form);
                            code = form.ExitCode;
                        }
                    }
                    if (code == 0) Uninstaller.RemoveSelfLater(installed);
                    return code;
                }
                catch (Exception error)
                {
                    Log.Write("Failed: " + error);
                    if (!options.Silent)
                    {
                        var message = error is UserError ? error.Message : "Restart your PC, then run the InboxPilot setup again. Your data is kept.";
                        MessageWindow.Tell(null, "InboxPilot setup could not finish", message);
                    }
                    return 1;
                }
            }
        }
    }
}
