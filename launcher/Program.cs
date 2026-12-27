using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Net;
using System.Runtime.InteropServices;
using System.Threading;
using System.Windows.Forms;

namespace WinForgeStudio
{
    internal static class ChildProcessTracker
    {
        [DllImport("kernel32.dll", CharSet = CharSet.Unicode)]
        private static extern IntPtr CreateJobObject(IntPtr lpJobAttributes, string name);

        [DllImport("kernel32.dll")]
        private static extern bool SetInformationJobObject(IntPtr job, int infoType, IntPtr lpJobObjectInfo, uint cbJobObjectInfoLength);

        [DllImport("kernel32.dll", SetLastError = true)]
        private static extern bool AssignProcessToJobObject(IntPtr job, IntPtr process);

        [StructLayout(LayoutKind.Sequential)]
        private struct JOBOBJECT_BASIC_LIMIT_INFORMATION
        {
            public long PerProcessUserTimeLimit;
            public long PerJobUserTimeLimit;
            public uint LimitFlags;
            public UIntPtr MinimumWorkingSetSize;
            public UIntPtr MaximumWorkingSetSize;
            public uint ActiveProcessLimit;
            public UIntPtr Affinity;
            public uint PriorityClass;
            public uint SchedulingClass;
        }

        [StructLayout(LayoutKind.Sequential)]
        private struct IO_COUNTERS
        {
            public ulong ReadOperationCount;
            public ulong WriteOperationCount;
            public ulong OtherOperationCount;
            public ulong ReadTransferCount;
            public ulong WriteTransferCount;
            public ulong OtherTransferCount;
        }

        [StructLayout(LayoutKind.Sequential)]
        private struct JOBOBJECT_EXTENDED_LIMIT_INFORMATION
        {
            public JOBOBJECT_BASIC_LIMIT_INFORMATION BasicLimitInformation;
            public IO_COUNTERS IoInfo;
            public UIntPtr ProcessMemoryLimit;
            public UIntPtr JobMemoryLimit;
            public UIntPtr PeakProcessMemoryUsed;
            public UIntPtr PeakJobMemoryUsed;
        }

        private static readonly IntPtr _jobHandle;

        static ChildProcessTracker()
        {
            _jobHandle = CreateJobObject(IntPtr.Zero, null);
            var info = new JOBOBJECT_EXTENDED_LIMIT_INFORMATION();
            info.BasicLimitInformation.LimitFlags = 0x2000; // JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE
            int length = Marshal.SizeOf(typeof(JOBOBJECT_EXTENDED_LIMIT_INFORMATION));
            IntPtr ptr = Marshal.AllocHGlobal(length);
            try
            {
                Marshal.StructureToPtr(info, ptr, false);
                SetInformationJobObject(_jobHandle, 9, ptr, (uint)length);
            }
            finally
            {
                Marshal.FreeHGlobal(ptr);
            }
        }

        public static void AddProcess(Process proc)
        {
            if (_jobHandle != IntPtr.Zero && proc != null)
            {
                try { AssignProcessToJobObject(_jobHandle, proc.Handle); } catch { }
            }
        }
    }

    internal static class Program
    {
        internal const int Port = 3849;
        internal static readonly string AppUrl = "http://localhost:" + Port;

        [STAThread]
        private static void Main()
        {
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);

            bool isNew;
            using (var mutex = new Mutex(true, "WINSOBuilder_SingleInstance_Mutex_3849", out isNew))
            {
                if (!isNew)
                {
                    OpenAppWindow(true);
                    return;
                }
                Application.Run(new WinForgeTrayContext());
            }
        }

        internal static void OpenAppWindow(bool preferAppMode)
        {
            if (preferAppMode)
            {
                string[] candidates = new[]
                {
                    Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86), @"Microsoft\Edge\Application\msedge.exe"),
                    Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), @"Microsoft\Edge\Application\msedge.exe"),
                    Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), @"Google\Chrome\Application\chrome.exe"),
                    Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86), @"Google\Chrome\Application\chrome.exe"),
                    Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), @"BraveSoftware\Brave-Browser\Application\brave.exe"),
                    Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), @"BraveSoftware\Brave-Browser\Application\brave.exe")
                };

                foreach (var browser in candidates)
                {
                    if (File.Exists(browser))
                    {
                        Process.Start(new ProcessStartInfo
                        {
                            FileName = browser,
                            Arguments = "--app=" + AppUrl + " --window-size=1420,900",
                            UseShellExecute = true
                        });
                        return;
                    }
                }
            }

            Process.Start(new ProcessStartInfo { FileName = AppUrl, UseShellExecute = true });
        }
    }

    internal sealed class WinForgeTrayContext : ApplicationContext
    {
        private readonly NotifyIcon _trayIcon;
        private readonly string _rootDir;
        private Process _nodeProc;
        private StreamWriter _logWriter;

        public WinForgeTrayContext()
        {
            _rootDir = AppDomain.CurrentDomain.BaseDirectory.TrimEnd('\\', '/');
            if (!File.Exists(Path.Combine(_rootDir, "server", "index.js")))
            {
                var parent = Directory.GetParent(_rootDir);
                if (parent != null && File.Exists(Path.Combine(parent.FullName, "server", "index.js")))
                    _rootDir = parent.FullName;
            }

            var menu = new ContextMenuStrip();
            menu.Items.Add("Open WINSO Builder (App Window)", null, (s, e) => Program.OpenAppWindow(true));
            menu.Items.Add("Open in Default Browser", null, (s, e) => Program.OpenAppWindow(false));
            menu.Items.Add("Open Application Folder", null, (s, e) =>
                Process.Start(new ProcessStartInfo { FileName = "explorer.exe", Arguments = "\"" + _rootDir + "\"", UseShellExecute = true }));
            menu.Items.Add(new ToolStripSeparator());
            menu.Items.Add("Exit (Stop Server)", null, (s, e) => ExitApp());

            _trayIcon = new NotifyIcon
            {
                Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath) ?? SystemIcons.Application,
                Text = "WINSO Builder (Administrator)",
                ContextMenuStrip = menu,
                Visible = true
            };
            _trayIcon.DoubleClick += (s, e) => Program.OpenAppWindow(true);

            var startThread = new Thread(StartServerAndOpen) { IsBackground = true };
            startThread.Start();
        }

        private void StartServerAndOpen()
        {
            try
            {
                if (!IsServerReachable())
                {
                    StartHiddenNodeServer();
                    for (int i = 0; i < 40; i++)
                    {
                        if (IsServerReachable()) break;
                        Thread.Sleep(250);
                    }
                }

                if (IsServerReachable())
                {
                    Program.OpenAppWindow(true);
                }
                else
                {
                    MessageBox.Show(
                        "Failed to start the WINSO Builder server.\nMake sure Node.js is installed and check logs\\server.log.",
                        "WINSO Builder",
                        MessageBoxButtons.OK,
                        MessageBoxIcon.Error);
                    ExitApp();
                }
            }
            catch (Exception ex)
            {
                MessageBox.Show("Startup error: " + ex.Message, "WINSO Builder", MessageBoxButtons.OK, MessageBoxIcon.Error);
                ExitApp();
            }
        }

        private void StartHiddenNodeServer()
        {
            var serverJs = Path.Combine(_rootDir, "server", "index.js");
            if (!File.Exists(serverJs))
                throw new FileNotFoundException("Could not find server\\index.js in " + _rootDir);

            var logsDir = Path.Combine(_rootDir, "logs");
            Directory.CreateDirectory(logsDir);
            _logWriter = new StreamWriter(Path.Combine(logsDir, "server.log"), false) { AutoFlush = true };

            var psi = new ProcessStartInfo
            {
                FileName = "node",
                Arguments = "\"" + serverJs + "\"",
                WorkingDirectory = _rootDir,
                CreateNoWindow = true,
                UseShellExecute = false,
                RedirectStandardOutput = true,
                RedirectStandardError = true
            };
            psi.EnvironmentVariables["WINSO_AUTO_EXIT"] = "1";

            _nodeProc = new Process { StartInfo = psi, EnableRaisingEvents = true };
            _nodeProc.OutputDataReceived += (s, e) => { if (e.Data != null && _logWriter != null) _logWriter.WriteLine(e.Data); };
            _nodeProc.ErrorDataReceived += (s, e) => { if (e.Data != null && _logWriter != null) _logWriter.WriteLine("[ERR] " + e.Data); };
            _nodeProc.Exited += (s, e) => ExitApp();
            _nodeProc.Start();
            ChildProcessTracker.AddProcess(_nodeProc);
            _nodeProc.BeginOutputReadLine();
            _nodeProc.BeginErrorReadLine();
        }

        private static bool IsServerReachable()
        {
            try
            {
                var req = (HttpWebRequest)WebRequest.Create("http://127.0.0.1:" + Program.Port + "/api/catalog");
                req.Timeout = 600;
                req.Method = "GET";
                using (var resp = (HttpWebResponse)req.GetResponse())
                {
                    return (int)resp.StatusCode == 200;
                }
            }
            catch
            {
                return false;
            }
        }

        private int _exiting = 0;
        private void ExitApp()
        {
            if (Interlocked.Exchange(ref _exiting, 1) == 1) return;
            try { _trayIcon.Visible = false; _trayIcon.Dispose(); } catch { }
            try { if (_nodeProc != null && !_nodeProc.HasExited) _nodeProc.Kill(); } catch { }
            try { if (_logWriter != null) _logWriter.Dispose(); } catch { }
            ExitThread();
            Environment.Exit(0);
        }
    }
}
