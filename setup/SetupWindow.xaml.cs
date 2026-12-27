using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using System.Windows;
using System.Windows.Interop;
using System.Windows.Media;

namespace WINSOBuilderSetup;

public partial class SetupWindow : Window
{
    [DllImport("dwmapi.dll", PreserveSig = true)]
    private static extern int DwmSetWindowAttribute(IntPtr hwnd, int attr, ref int attrValue, int attrSize);

    private bool _finished;
    private bool _isExisting;
    private string _installedExePath = string.Empty;

    public SetupWindow()
    {
        InitializeComponent();

        SourceInitialized += (_, _) =>
        {
            try
            {
                var hwnd = new WindowInteropHelper(this).Handle;
                int dark = 1;
                DwmSetWindowAttribute(hwnd, 20, ref dark, sizeof(int));
            }
            catch { }
        };

        var existing = InstallerEngine.GetInstalledDirectory();
        TxtInstallDir.Text = string.IsNullOrWhiteSpace(existing) ? InstallerEngine.DefaultInstallDir : existing;
        _isExisting = !string.IsNullOrWhiteSpace(existing) && Directory.Exists(existing);
        if (_isExisting)
        {
            BtnUninstall.Visibility = Visibility.Visible;
            BtnInstall.Content = "Update / Reinstall";
        }

        CheckPrerequisites();
    }

    private void CheckPrerequisites()
    {
        bool hasNode = InstallerEngine.IsNodeInstalled();
        if (hasNode)
        {
            TxtNodeStatus.Text = "✓ Node.js detected";
            TxtNodeStatus.Foreground = new SolidColorBrush(System.Windows.Media.Color.FromRgb(74, 222, 128));
            ChkInstallNode.IsChecked = false;
            ChkInstallNode.IsEnabled = false;
            ChkInstallNode.Content = "Node.js is already installed";
        }
        else
        {
            TxtNodeStatus.Text = "⚠ Node.js not found (required to run WINSO Builder)";
            TxtNodeStatus.Foreground = new SolidColorBrush(System.Windows.Media.Color.FromRgb(251, 191, 36));
            ChkInstallNode.IsChecked = true;
        }

        bool hasAdk = InstallerEngine.IsOscdimgInstalled();
        if (hasAdk)
        {
            TxtAdkStatus.Text = "✓ Windows ADK (oscdimg.exe) detected";
            TxtAdkStatus.Foreground = new SolidColorBrush(System.Windows.Media.Color.FromRgb(74, 222, 128));
        }
        else
        {
            TxtAdkStatus.Text = "ℹ Windows ADK (oscdimg.exe) not found — install Windows ADK Deployment Tools to build bootable ISOs";
            TxtAdkStatus.Foreground = new SolidColorBrush(System.Windows.Media.Color.FromRgb(148, 163, 184));
        }
    }

    private void BtnBrowse_Click(object sender, RoutedEventArgs e)
    {
        using var dlg = new System.Windows.Forms.FolderBrowserDialog
        {
            Description = "Select installation folder for WINSO Builder",
            SelectedPath = TxtInstallDir.Text
        };
        if (dlg.ShowDialog() == System.Windows.Forms.DialogResult.OK)
        {
            var picked = dlg.SelectedPath;
            if (!picked.EndsWith("WINSO Builder", StringComparison.OrdinalIgnoreCase))
                picked = Path.Combine(picked, "WINSO Builder");
            TxtInstallDir.Text = picked;
        }
    }

    private async void BtnInstall_Click(object sender, RoutedEventArgs e)
    {
        if (_finished)
        {
            if (ChkLaunch.IsChecked == true && File.Exists(_installedExePath))
                Process.Start(new ProcessStartInfo(_installedExePath) { UseShellExecute = true });
            Close();
            return;
        }

        var dir = TxtInstallDir.Text.Trim();
        if (string.IsNullOrWhiteSpace(dir))
        {
            System.Windows.MessageBox.Show("Please select a valid installation folder.", "WINSO Builder Setup");
            return;
        }

        BtnInstall.IsEnabled = false;
        BtnBrowse.IsEnabled = false;
        BtnUninstall.IsEnabled = false;
        TxtInstallDir.IsEnabled = false;

        try
        {
            await InstallerEngine.InstallAsync(
                dir,
                ChkStartMenu.IsChecked == true,
                ChkDesktop.IsChecked == true,
                ChkInstallNode.IsChecked == true,
                (pct, msg) => Dispatcher.InvokeAsync(() =>
                {
                    ProgressBar.Value = pct;
                    TxtProgress.Text = msg;
                }));

            _finished = true;
            _installedExePath = Path.Combine(dir, "WINSOBuilder.exe");
            BtnInstall.Content = ChkLaunch.IsChecked == true ? "Finish & Launch" : "Finish";
            BtnInstall.IsEnabled = true;
            BtnCancel.Visibility = Visibility.Collapsed;
        }
        catch (Exception ex)
        {
            TxtProgress.Text = $"Error: {ex.Message}";
            System.Windows.MessageBox.Show($"Installation failed:\n{ex.Message}", "WINSO Builder Setup",
                MessageBoxButton.OK, MessageBoxImage.Error);
            BtnInstall.IsEnabled = true;
            BtnBrowse.IsEnabled = true;
            TxtInstallDir.IsEnabled = true;
        }
    }

    private async void BtnUninstall_Click(object sender, RoutedEventArgs e)
    {
        var dir = TxtInstallDir.Text.Trim();
        var confirm = System.Windows.MessageBox.Show(
            $"Uninstall WINSO Builder from:\n{dir}?",
            "Uninstall WINSO Builder",
            MessageBoxButton.YesNo,
            MessageBoxImage.Question);

        if (confirm != MessageBoxResult.Yes) return;

        BtnUninstall.IsEnabled = false;
        BtnInstall.IsEnabled = false;
        TxtProgress.Text = "Uninstalling...";
        ProgressBar.IsIndeterminate = true;

        await InstallerEngine.UninstallAsync(dir);

        ProgressBar.IsIndeterminate = false;
        ProgressBar.Value = 100;
        TxtProgress.Text = "Uninstall complete.";
        BtnUninstall.Visibility = Visibility.Collapsed;
        _isExisting = false;
        BtnInstall.Content = "Install";
        BtnInstall.IsEnabled = true;
    }

    private void BtnCancel_Click(object sender, RoutedEventArgs e) => Close();
}
