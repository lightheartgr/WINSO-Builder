using System.Windows;

namespace WINSOBuilderSetup;

public partial class App : System.Windows.Application
{
    protected override async void OnStartup(StartupEventArgs e)
    {
        base.OnStartup(e);

        if (e.Args.Any(a => a.Equals("--silent", StringComparison.OrdinalIgnoreCase)))
        {
            string dir = InstallerEngine.DefaultInstallDir;
            int idx = Array.FindIndex(e.Args, a => a.Equals("--dir", StringComparison.OrdinalIgnoreCase));
            if (idx >= 0 && idx + 1 < e.Args.Length) dir = e.Args[idx + 1];

            bool createDesktop = !e.Args.Any(a => a.Equals("--no-desktop", StringComparison.OrdinalIgnoreCase));
            bool createStartMenu = !e.Args.Any(a => a.Equals("--no-startmenu", StringComparison.OrdinalIgnoreCase));
            bool installNode = e.Args.Any(a => a.Equals("--install-node", StringComparison.OrdinalIgnoreCase));

            try
            {
                await InstallerEngine.InstallAsync(dir, createStartMenu, createDesktop, installNode);
                Shutdown(0);
            }
            catch
            {
                Shutdown(1);
            }
            return;
        }

        if (e.Args.Any(a => a.Equals("--uninstall", StringComparison.OrdinalIgnoreCase)))
        {
            string dir = InstallerEngine.GetInstalledDirectory() ?? InstallerEngine.DefaultInstallDir;
            int idx = Array.FindIndex(e.Args, a => a.Equals("--dir", StringComparison.OrdinalIgnoreCase));
            if (idx >= 0 && idx + 1 < e.Args.Length) dir = e.Args[idx + 1];

            bool quiet = e.Args.Any(a => a.Equals("--quiet", StringComparison.OrdinalIgnoreCase));
            if (!quiet)
            {
                var confirm = System.Windows.MessageBox.Show(
                    $"Uninstall WINSO Builder from:\n{dir}\n\nApplication files and shortcuts will be removed.",
                    "Uninstall WINSO Builder",
                    MessageBoxButton.YesNo,
                    MessageBoxImage.Question);
                if (confirm != MessageBoxResult.Yes)
                {
                    Shutdown(0);
                    return;
                }
            }

            await InstallerEngine.UninstallAsync(dir);
            if (!quiet)
            {
                System.Windows.MessageBox.Show(
                    "WINSO Builder has been completely uninstalled.",
                    "WINSO Builder Setup",
                    MessageBoxButton.OK,
                    MessageBoxImage.Information);
            }
            Shutdown(0);
            return;
        }

        ShutdownMode = ShutdownMode.OnMainWindowClose;
        var win = new SetupWindow();
        MainWindow = win;
        win.Show();
    }
}
