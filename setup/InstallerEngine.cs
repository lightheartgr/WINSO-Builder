using System.Diagnostics;
using System.IO;
using System.IO.Compression;
using System.Reflection;
using Microsoft.Win32;

namespace WINSOBuilderSetup;

public static class InstallerEngine
{
    public const string AppName = "WINSO Builder";
    public const string AppVersion = "1.0.1";
    public const string UninstallRegKey = @"SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\WINSOBuilder";

    public static string DefaultInstallDir =>
        Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Programs", AppName);

    public static string StartMenuShortcutPath =>
        Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Programs), $"{AppName}.lnk");

    public static string DesktopShortcutPath =>
        Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory), $"{AppName}.lnk");

    public static string? GetInstalledDirectory()
    {
        try
        {
            using var key = Registry.CurrentUser.OpenSubKey(UninstallRegKey);
            return key?.GetValue("InstallLocation")?.ToString();
        }
        catch { return null; }
    }

    public static bool IsNodeInstalled()
    {
        try
        {
            string[] common =
            {
                @"C:\Program Files\nodejs\node.exe",
                @"C:\Program Files (x86)\nodejs\node.exe"
            };
            if (common.Any(File.Exists)) return true;

            var pathEnv = Environment.GetEnvironmentVariable("PATH") ?? string.Empty;
            foreach (var dir in pathEnv.Split(';'))
            {
                if (!string.IsNullOrWhiteSpace(dir) && File.Exists(Path.Combine(dir.Trim(), "node.exe")))
                    return true;
            }
        }
        catch { }
        return false;
    }

    public static bool IsOscdimgInstalled()
    {
        string[] candidates =
        {
            @"C:\Program Files (x86)\Windows Kits\10\Assessment and Deployment Kit\Deployment Tools\amd64\Oscdimg\oscdimg.exe",
            @"C:\Program Files\Windows Kits\10\Assessment and Deployment Kit\Deployment Tools\amd64\Oscdimg\oscdimg.exe",
            @"C:\Program Files (x86)\Windows Kits\11\Assessment and Deployment Kit\Deployment Tools\amd64\Oscdimg\oscdimg.exe"
        };
        return candidates.Any(File.Exists);
    }

    public static async Task InstallAsync(
        string installDir,
        bool createStartMenu,
        bool createDesktop,
        bool installNodeIfMissing,
        Action<int, string>? onProgress = null)
    {
        onProgress?.Invoke(10, "Preparing installation folder...");
        StopRunningApp();

        Directory.CreateDirectory(installDir);

        if (installNodeIfMissing && !IsNodeInstalled())
        {
            onProgress?.Invoke(20, "Installing Node.js LTS via WinGet (this may take a moment)...");
            await RunHiddenAsync("winget.exe",
                "install --id OpenJS.NodeJS.LTS --exact --silent --accept-package-agreements --accept-source-agreements");
        }

        onProgress?.Invoke(40, "Extracting WINSO Builder application files...");
        await Task.Run(() =>
        {
            var asm = Assembly.GetExecutingAssembly();
            using var stream = asm.GetManifestResourceStream("WINSOBuilderSetup.payload.zip")
                ?? throw new InvalidOperationException("Embedded payload.zip not found.");

            using var archive = new ZipArchive(stream, ZipArchiveMode.Read);
            foreach (var entry in archive.Entries)
            {
                if (string.IsNullOrEmpty(entry.Name)) continue;
                var targetPath = Path.GetFullPath(Path.Combine(installDir, entry.FullName));
                if (!targetPath.StartsWith(Path.GetFullPath(installDir), StringComparison.OrdinalIgnoreCase))
                    continue;

                Directory.CreateDirectory(Path.GetDirectoryName(targetPath)!);
                entry.ExtractToFile(targetPath, overwrite: true);
            }
        });

        var exePath = Path.Combine(installDir, "WINSOBuilder.exe");
        var icoPath = Path.Combine(installDir, "launcher", "winso.ico");
        if (!File.Exists(icoPath)) icoPath = exePath;

        onProgress?.Invoke(72, "Creating uninstaller...");
        var uninstallScript = WriteUninstallerScript(installDir);

        onProgress?.Invoke(84, "Creating shortcuts...");
        const string desc = "WINSO Builder — Windows 10 & 11 Custom ISO Builder & Automation Studio";
        if (createStartMenu)
            CreateShortcut(StartMenuShortcutPath, exePath, installDir, icoPath, desc);

        if (createDesktop)
            CreateShortcut(DesktopShortcutPath, exePath, installDir, icoPath, desc);

        onProgress?.Invoke(94, "Registering in Windows Installed Apps...");
        RegisterUninstallEntry(installDir, icoPath, uninstallScript);

        onProgress?.Invoke(100, "Installation completed successfully!");
    }

    public static async Task UninstallAsync(string installDir)
    {
        StopRunningApp();

        TryDeleteFile(StartMenuShortcutPath);
        TryDeleteFile(DesktopShortcutPath);

        try
        {
            Registry.CurrentUser.DeleteSubKeyTree(UninstallRegKey, throwOnMissingSubKey: false);
        }
        catch { }

        await Task.Run(() =>
        {
            try
            {
                if (Directory.Exists(installDir))
                    Directory.Delete(installDir, recursive: true);
            }
            catch { }
        });
    }

    private static string WriteUninstallerScript(string installDir)
    {
        var psPath = Path.Combine(installDir, "Uninstall-WINSOBuilder.ps1");
        var cmdPath = Path.Combine(installDir, "Uninstall.cmd");

        var psContent = $$"""
            param([switch]$Quiet)
            Add-Type -AssemblyName PresentationFramework
            if (-not $Quiet) {
                $ans = [System.Windows.MessageBox]::Show(
                    "Do you want to uninstall WINSO Builder from your computer?",
                    "Uninstall WINSO Builder",
                    [System.Windows.MessageBoxButton]::YesNo,
                    [System.Windows.MessageBoxImage]::Question)
                if ($ans -ne [System.Windows.MessageBoxResult]::Yes) { exit 0 }
            }
            Get-Process -Name 'WINSOBuilder' -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
            Remove-Item -Force -ErrorAction SilentlyContinue "{{StartMenuShortcutPath}}"
            Remove-Item -Force -ErrorAction SilentlyContinue "{{DesktopShortcutPath}}"
            Remove-Item -Path "HKCU:\{{UninstallRegKey}}" -Recurse -Force -ErrorAction SilentlyContinue
            $dir = "{{installDir}}"
            Start-Process cmd.exe -WindowStyle Hidden -ArgumentList "/c ping 127.0.0.1 -n 2 >nul & rmdir /s /q `"$dir`""
            if (-not $Quiet) {
                [System.Windows.MessageBox]::Show(
                    "WINSO Builder has been completely uninstalled.",
                    "WINSO Builder",
                    [System.Windows.MessageBoxButton]::OK,
                    [System.Windows.MessageBoxImage]::Information) | Out-Null
            }
            """;

        File.WriteAllText(psPath, psContent, System.Text.Encoding.UTF8);

        var cmdContent = "@echo off\r\npowershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File \"%~dp0Uninstall-WINSOBuilder.ps1\" %*\r\n";
        File.WriteAllText(cmdPath, cmdContent, System.Text.Encoding.ASCII);

        return cmdPath;
    }

    private static void RegisterUninstallEntry(string installDir, string icoPath, string uninstallCmd)
    {
        long totalBytes = 0;
        foreach (var f in Directory.EnumerateFiles(installDir, "*", SearchOption.AllDirectories))
        {
            try { totalBytes += new FileInfo(f).Length; } catch { }
        }
        int sizeKb = Math.Max(1, (int)(totalBytes / 1024));

        using var key = Registry.CurrentUser.CreateSubKey(UninstallRegKey);
        key.SetValue("DisplayName", AppName);
        key.SetValue("DisplayVersion", AppVersion);
        key.SetValue("Publisher", "lightheartgr");
        key.SetValue("InstallLocation", installDir);
        key.SetValue("DisplayIcon", icoPath);
        key.SetValue("UninstallString", $"\"{uninstallCmd}\"");
        key.SetValue("QuietUninstallString", $"\"{uninstallCmd}\" -Quiet");
        key.SetValue("EstimatedSize", sizeKb, RegistryValueKind.DWord);
        key.SetValue("NoModify", 1, RegistryValueKind.DWord);
        key.SetValue("NoRepair", 1, RegistryValueKind.DWord);
    }

    private static void CreateShortcut(string shortcutPath, string targetPath, string workingDir, string iconPath, string description)
    {
        try
        {
            var shellType = Type.GetTypeFromProgID("WScript.Shell");
            if (shellType is null) return;
            dynamic shell = Activator.CreateInstance(shellType)!;
            dynamic shortcut = shell.CreateShortcut(shortcutPath);
            shortcut.TargetPath = targetPath;
            shortcut.WorkingDirectory = workingDir;
            shortcut.IconLocation = iconPath;
            shortcut.Description = description;
            shortcut.Save();
        }
        catch { }
    }

    private static void StopRunningApp()
    {
        foreach (var proc in Process.GetProcessesByName("WINSOBuilder"))
        {
            try
            {
                proc.Kill();
                proc.WaitForExit(3000);
            }
            catch { }
        }
    }

    private static void TryDeleteFile(string path)
    {
        try { if (File.Exists(path)) File.Delete(path); } catch { }
    }

    private static async Task RunHiddenAsync(string file, string args)
    {
        try
        {
            using var p = Process.Start(new ProcessStartInfo
            {
                FileName = file,
                Arguments = args,
                UseShellExecute = false,
                CreateNoWindow = true
            });
            if (p is not null) await Task.Run(() => p.WaitForExit());
        }
        catch { }
    }
}
