using System;
using System.Drawing;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Windows.Forms;

namespace WinForgeDialog
{
    internal static class Program
    {
        [DllImport("user32.dll")]
        private static extern bool SetForegroundWindow(IntPtr hWnd);

        [DllImport("user32.dll")]
        private static extern bool AllowSetForegroundWindow(int dwProcessId);

        [STAThread]
        private static void Main(string[] args)
        {
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            AllowSetForegroundWindow(-1);

            string mode = args.Length > 0 ? args[0] : "file";
            string title = args.Length > 1 ? args[1] : "Select File";
            string filter = args.Length > 2 ? args[2] : "All files (*.*)|*.*";
            string defaultName = args.Length > 3 ? args[3] : "";

            using (var owner = new Form())
            {
                owner.TopMost = true;
                owner.ShowInTaskbar = true;
                owner.Text = title;
                owner.FormBorderStyle = FormBorderStyle.None;
                owner.StartPosition = FormStartPosition.CenterScreen;
                owner.Size = new Size(1, 1);
                owner.Show();
                owner.Activate();
                owner.BringToFront();
                SetForegroundWindow(owner.Handle);

                string result = "";
                if (string.Equals(mode, "folder", StringComparison.OrdinalIgnoreCase))
                {
                    using (var dlg = new FolderBrowserDialog())
                    {
                        dlg.Description = title;
                        dlg.ShowNewFolderButton = true;
                        if (dlg.ShowDialog(owner) == DialogResult.OK)
                            result = dlg.SelectedPath;
                    }
                }
                else if (string.Equals(mode, "save", StringComparison.OrdinalIgnoreCase))
                {
                    using (var dlg = new SaveFileDialog())
                    {
                        dlg.Title = title;
                        dlg.Filter = filter;
                        dlg.FileName = defaultName;
                        dlg.RestoreDirectory = true;
                        if (dlg.ShowDialog(owner) == DialogResult.OK)
                            result = dlg.FileName;
                    }
                }
                else
                {
                    using (var dlg = new OpenFileDialog())
                    {
                        dlg.Title = title;
                        dlg.Filter = filter;
                        dlg.Multiselect = false;
                        dlg.RestoreDirectory = true;
                        if (dlg.ShowDialog(owner) == DialogResult.OK)
                            result = dlg.FileName;
                    }
                }

                owner.Close();
                if (!string.IsNullOrEmpty(result))
                {
                    using (var stdout = Console.OpenStandardOutput())
                    using (var sw = new StreamWriter(stdout, new UTF8Encoding(false)))
                    {
                        sw.Write(result);
                        sw.Flush();
                    }
                }
            }
        }
    }
}
