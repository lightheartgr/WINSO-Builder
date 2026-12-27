# WINSO Builder

**WINSO Builder** is a Windows 10 & 11 Custom ISO Builder & Automation Studio with a 10-step guided wizard interface. Take an official Microsoft Windows 10, Windows 11, or Windows 10/11 IoT Enterprise LTSC ISO (or download one directly from Microsoft inside the app), strip bloatware offline, configure unattended setup, bundle applications, drivers, default file associations, and taskbar pins, and build a bootable BIOS + UEFI custom ISO.

![Platform](https://img.shields.io/badge/Platform-Windows%2010%20%2F%2011%20x64-0078D6)
![License](https://img.shields.io/badge/License-MIT-green)

---

## Key Features

### 1. Official Windows ISO Downloader & Inspector
- Download official Windows 11 Consumer, Windows 10 22H2 Consumer, Windows 11 IoT Enterprise LTSC 2024 (Eval), and Windows 10 LTSC 2021 (Eval) directly from Microsoft servers with SHA-1 integrity verification and automatic ESD-to-ISO conversion.
- Inspect any existing `.iso` (`install.wim` / `install.esd`) to list all editions, builds, architectures, and sizes, and export a single edition to keep the resulting ISO compact.

### 2. Deep Offline Debloat (Applied Directly to `install.wim`)
- Removes 46+ provisioned Appx bloatware packages offline via `DISM` (`Remove-AppxProvisionedPackage`) with **Light**, **Balanced**, and **Aggressive** presets plus custom patterns.
- Strips OneDrive setup binaries & shortcuts, optional Windows Capabilities, Windows Recall feature payload (`DISM /Disable-Feature /FeatureName:Recall /Remove`), Explorer Gallery, right-click context menu clutter (`Shell Extensions\Blocked`), and Start Menu placeholder stubs (`LayoutModification.json` + `ConfigureStartPins` with `applyOnce: true`).
- Configures offline privacy, telemetry, Copilot/AI, Widgets, and Microsoft Edge policies (with optional clean Microsoft Edge browser removal while keeping Edge WebView2 Runtime intact).
- Runs `DISM /Cleanup-Image /StartComponentCleanup /ResetBase` to reduce final WIM/ISO size.

### 3. Application Provisioning & Auto-Updates
- **Scoop Package Manager:** Live search across Scoop buckets, optional offline cache bundling, automatic `scoop update *` on install, and a desktop 1-click update script.
- **Craft Apps Suite & GitHub Releases:** Browse and bundle all 18 pure-Rust Craft Apps (`storytold/*`) or search any GitHub repository to auto-resolve and install its latest Windows x64 `.msi`/`.exe`/`.zip` release.
- **K-Lite Codec Pack & MPC-HC:** Install via WinGet, Scoop, or offline `.exe` and set MPC-HC as the default media player.
- **WinRAR License Deployment:** Automatically deploy your legitimate `rarreg.key` license file into WinRAR directories.
- **Microsoft Office ODT:** Generate `configuration.xml` and bundle an offline Office Deployment Tool folder for silent installation.
- **WinPulse Integration:** Optional bundling of [WinPulse](https://github.com/lightheartgr/WinPulse) with `.NET 10 Desktop Runtime` and weekly update notification scheduling.
- **Ventoy Shared External Repo (`WINSO_Repo`):** Store pre-downloaded packages once on your Ventoy USB drive with delta updates (downloads only newer versions) so your ISO stays lightweight while installing offline.
- **Live Disk-Space Guard:** Monitors free space on `C:` during FirstLogon, clears Scoop/Office caches immediately after each install, and safely skips heavy packages if disk space is critically low.

### 4. Smart 3-Tier Hardware-Adaptive Universal ISO & Low-RAM / Rust Mode
- Automatically detects target hardware at first boot (RAM, CPU cores/threads, low-power CPU families, dedicated GPU, laptop vs. desktop, small SSD, and LTSC/IoT edition):
  - **Tier 1 (Weak / Low-RAM PC):** Activates [WinRust](https://github.com/HuhDept/WinRust), Rust replacements (`Oculante`, `Alacritty`, `SumatraPDF`, `Everything + EverythingToolbar`), Brave/Chrome/Edge RAM-Saver policies, `SvcHost` merge, CompactOS, and low-RAM service tuning.
  - **Tier 2 (Mid-Range PC):** Clean Windows shell with Brave RAM-Saver and light memory optimizations.
  - **Tier 3 (High-Spec / Workstation):** Full Windows UI, High Performance power plan on desktops, and gaming runtime support.
- **IoT LTSC Full Compatibility Pack:** Bootstraps WinGet (`VCLibs` + `UI.Xaml` + `DesktopAppInstaller`), official Microsoft Store (`wsreset -i`), Visual C++ 2013/2015-2022, DirectX, Edge WebView2, `.NET 8/10`, AV1/VP9/WebP/HEIF/OpenGL media codecs, and essential utilities.

### 5. Default Apps, Taskbar, Official Licensing, Unattend & USB Tools
- Import default file associations (`DefaultAssociations.xml`) and taskbar pins (`LayoutModification.xml`), or clone drivers & default apps from your current PC.
- **Official Activation Only:** Supports OEM BIOS Key (`OA3x`), user-supplied Retail/MAK Product Keys, and Enterprise KMS servers for Windows and Office.
- **Unattend (`autounattend.xml`):** Windows 11 hardware check bypass, 3 account modes (Zero-Touch Local Admin, Local Account prompt, Standard OOBE with `BypassNRO`), interactive or automated GPT/MBR partitioning (always stops at disk selection in interactive mode), Wi-Fi auto-connect XML, custom DNS, and custom `.reg`/PowerShell scripts.
- **Manual Save & Profile Manager:** Settings are saved only when you click **Save**; manage multiple named profiles, JSON backup/import, and Multi-ISO Batch Builds.
- **USB & Ventoy Writer:** Copy ISOs to Ventoy USB drives with SHA-256 verification or create FAT32 UEFI-bootable USB sticks (with automatic `install.wim` > 4 GB `.swm` splitting).

---

## Installation

### Option A: Windows Installer (Recommended)
1. Download **`WINSOBuilder-Setup.exe`** from the [Releases](https://github.com/lightheartgr/WINSO-Builder/releases) page.
2. Run `WINSOBuilder-Setup.exe` — it checks for Node.js (can install Node.js LTS automatically via WinGet if missing), installs WINSO Builder with Start Menu & Desktop shortcuts, and registers a clean uninstaller in Windows **Installed Apps**.
3. Launch **WINSO Builder** (runs elevated as Administrator for DISM/ISO servicing).

### Option B: Portable Edition (No Install)
1. Download **`WINSOBuilder-Portable-v1.0.0.zip`** from the [Releases](https://github.com/lightheartgr/WINSO-Builder/releases) page.
2. Extract `WINSOBuilder-Portable` anywhere (local drive or USB stick) — `node_modules` is pre-bundled, and all profiles, caches, and logs stay inside the extracted folder.
3. Double-click **`WINSOBuilder.exe`**.

### Option C: Run from Source
```powershell
git clone https://github.com/lightheartgr/WINSO-Builder.git
cd WINSO-Builder
npm install
```
Launch `WINSOBuilder.exe` (or run `npm start` from an **Administrator** terminal and open `http://localhost:3849`).

### Prerequisites for Building ISOs
- **Windows 10 / 11 (x64)** with Administrator privileges
- **Node.js 18+**
- **Windows ADK — Deployment Tools** (`oscdimg.exe`) — [Download from Microsoft](https://learn.microsoft.com/en-us/windows-hardware/get-started/adk-install)

---

## Building Installer & Portable Packages from Source

Requires `.NET SDK` (with `.NET Framework 4.8` reference assemblies) and Windows `.NET Framework 4.x csc.exe`:

```powershell
npm run build:setup
```

Outputs both packages to `dist\`:
- `dist\WINSOBuilder-Setup.exe`
- `dist\WINSOBuilder-Portable-v1.0.0.zip`

---

## License

MIT License — see [LICENSE](LICENSE).
