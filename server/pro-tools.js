import fs from 'fs';
import path from 'path';
import { execFile } from 'child_process';
import { promisify } from 'util';

const execFileAsync = promisify(execFile);

function escapeXml(str = '') {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

async function runPs(script, timeout = 300000) {
  const encoded = Buffer.from(script, 'utf16le').toString('base64');
  const { stdout, stderr } = await execFileAsync(
    'powershell.exe',
    ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encoded],
    { timeout, maxBuffer: 20 * 1024 * 1024, windowsHide: true }
  );
  return { stdout: stdout.trim(), stderr: stderr.trim() };
}

// === 1. WI-FI PROFILE GENERATION & SYSTEM EXPORT ===

export function generateWifiProfileXml(ssid, password, auth = 'WPA2PSK') {
  const cleanSsid = String(ssid || '').trim();
  const hexSsid = Buffer.from(cleanSsid, 'utf8').toString('hex').toUpperCase();
  const authType = auth === 'WPA3SAE' ? 'WPA3SAE' : (auth === 'open' ? 'open' : 'WPA2PSK');
  const encType = authType === 'open' ? 'none' : 'AES';

  const keyBlock = authType === 'open'
    ? ''
    : `      <sharedKey>
        <keyType>passPhrase</keyType>
        <protected>false</protected>
        <keyMaterial>${escapeXml(password || '')}</keyMaterial>
      </sharedKey>`;

  return `<?xml version="1.0"?>
<WLANProfile xmlns="http://www.microsoft.com/networking/WLAN/profile/v1">
  <name>${escapeXml(cleanSsid)}</name>
  <SSIDConfig>
    <SSID>
      <hex>${hexSsid}</hex>
      <name>${escapeXml(cleanSsid)}</name>
    </SSID>
  </SSIDConfig>
  <connectionType>ESS</connectionType>
  <connectionMode>auto</connectionMode>
  <MSM>
    <security>
      <authEncryption>
        <authentication>${authType}</authentication>
        <encryption>${encType}</encryption>
        <useOneX>false</useOneX>
      </authEncryption>
${keyBlock}
    </security>
  </MSM>
</WLANProfile>
`;
}

export async function listSystemWifiProfiles() {
  const ps = `
    $out = netsh wlan show profiles 2>$null
    $names = @()
    foreach ($line in $out) {
      if ($line -match ':\\s+(.+)$' -and ($line -match 'All User Profile|User Profile')) {
        $n = $Matches[1].Trim()
        if ($n) { $names += $n }
      }
    }
    @{ profiles = @($names | Select-Object -Unique) } | ConvertTo-Json -Depth 3
  `;
  const { stdout } = await runPs(ps, 15000);
  if (!stdout) return [];
  const parsed = JSON.parse(stdout);
  return Array.isArray(parsed.profiles) ? parsed.profiles : [];
}

export async function exportSystemWifiProfile(ssid, destDir) {
  fs.mkdirSync(destDir, { recursive: true });
  const safeSsid = String(ssid).replace(/'/g, "''");
  const safeDest = destDir.replace(/'/g, "''");
  const ps = `
    $ErrorActionPreference = "Stop"
    $before = @(Get-ChildItem -LiteralPath '${safeDest}' -Filter '*.xml' | Select-Object -ExpandProperty FullName)
    $res = netsh wlan export profile name="${safeSsid.replace(/"/g, '')}" folder="${safeDest}" key=clear 2>&1
    $after = @(Get-ChildItem -LiteralPath '${safeDest}' -Filter '*.xml' | Sort-Object LastWriteTime -Descending)
    $target = $after | Where-Object { $before -notcontains $_.FullName } | Select-Object -First 1
    if (-not $target) { $target = $after | Select-Object -First 1 }
    if (-not $target) { throw "Failed to export Wi-Fi profile: $res" }
    @{ filePath = $target.FullName; xml = (Get-Content -LiteralPath $target.FullName -Raw) } | ConvertTo-Json -Depth 3
  `;
  const { stdout } = await runPs(ps, 20000);
  return JSON.parse(stdout);
}

// === 2. CLONE MY PC: EXPORT DRIVERS & DEFAULT APPS ===

export async function exportCurrentPcDrivers(destDir) {
  fs.mkdirSync(destDir, { recursive: true });
  const safeDest = destDir.replace(/'/g, "''");
  const ps = `
    $ErrorActionPreference = "Stop"
    & dism.exe /Online /Export-Driver /Destination:"${safeDest}" | Out-Null
    if ($LASTEXITCODE -ne 0) { throw "DISM Export-Driver failed with exit code $LASTEXITCODE (requires Administrator)" }
    $infs = @(Get-ChildItem -LiteralPath '${safeDest}' -Filter '*.inf' -Recurse)
    $sizeMb = [Math]::Round(((Get-ChildItem -LiteralPath '${safeDest}' -Recurse -File | Measure-Object -Property Length -Sum).Sum / 1MB), 1)
    @{ destination = '${safeDest}'; driverCount = $infs.Count; sizeMb = $sizeMb } | ConvertTo-Json -Depth 3
  `;
  const { stdout } = await runPs(ps, 600000);
  return JSON.parse(stdout);
}

export async function exportCurrentPcDefaults(tmpXmlPath) {
  fs.mkdirSync(path.dirname(tmpXmlPath), { recursive: true });
  const safeXml = tmpXmlPath.replace(/'/g, "''");
  const ps = `
    $ErrorActionPreference = "Stop"
    & dism.exe /Online /Export-DefaultAppAssociations:"${safeXml}" | Out-Null
    if ($LASTEXITCODE -ne 0) { throw "DISM Export-DefaultAppAssociations failed with exit code $LASTEXITCODE (requires Administrator)" }
    [xml]$doc = Get-Content -LiteralPath '${safeXml}' -Raw
    $items = @($doc.DefaultAssociations.Association | ForEach-Object {
      @{ identifier = $_.Identifier; progId = $_.ProgId; appName = $_.ApplicationName }
    })
    @{ count = $items.Count; associations = $items } | ConvertTo-Json -Depth 4
  `;
  const { stdout } = await runPs(ps, 60000);
  return JSON.parse(stdout);
}

// === 3. USB / VENTOY DETECTOR & WRITER ===

export async function listUsbDrives() {
  const ps = `
    $disks = Get-Disk | Where-Object { $_.BusType -eq 'USB' -and $_.Size -gt 0 } | ForEach-Object {
      $d = $_
      $parts = @(Get-Partition -DiskNumber $d.Number -ErrorAction SilentlyContinue)
      $vols = @($parts | Get-Volume -ErrorAction SilentlyContinue)
      $isVentoy = ($vols | Where-Object { $_.FileSystemLabel -match 'VTOYEFI|Ventoy' }).Count -gt 0
      $dataVol = $vols | Where-Object { $_.DriveLetter -and $_.FileSystemLabel -ne 'VTOYEFI' } | Sort-Object Size -Descending | Select-Object -First 1
      @{
        diskNumber = $d.Number
        friendlyName = $d.FriendlyName
        sizeGb = [Math]::Round($d.Size / 1GB, 1)
        partitionStyle = [string]$d.PartitionStyle
        isVentoy = $isVentoy
        driveLetter = if ($dataVol) { "$($dataVol.DriveLetter):" } else { "" }
        volumeLabel = if ($dataVol) { [string]$dataVol.FileSystemLabel } else { "" }
        freeGb = if ($dataVol) { [Math]::Round($dataVol.SizeRemaining / 1GB, 1) } else { 0 }
      }
    }
    @{ drives = @($disks) } | ConvertTo-Json -Depth 4
  `;
  const { stdout } = await runPs(ps, 15000);
  if (!stdout) return [];
  const parsed = JSON.parse(stdout);
  return Array.isArray(parsed.drives) ? parsed.drives : [];
}

export async function copyIsoToVentoy({ isoPath, driveLetter, subFolder = 'ISOs' }) {
  if (!isoPath || !fs.existsSync(isoPath)) {
    throw new Error('ISO file not found.');
  }
  const cleanLetter = String(driveLetter || '').replace(/[^A-Za-z]/g, '').toUpperCase();
  if (!cleanLetter || cleanLetter === 'C') {
    throw new Error('Invalid USB drive letter.');
  }
  const safeIso = isoPath.replace(/'/g, "''");
  const cleanSub = String(subFolder || '').replace(/^[\\/]+|[\\/]+$/g, '').replace(/'/g, "''");
  const destDir = cleanSub ? `${cleanLetter}:\\${cleanSub}` : `${cleanLetter}:\\`;
  const destFile = path.join(destDir, path.basename(isoPath)).replace(/'/g, "''");

  const ps = `
    $ErrorActionPreference = "Stop"
    # Verify target drive is truly a USB disk
    $part = Get-Partition -DriveLetter '${cleanLetter}'
    $disk = Get-Disk -Number $part.DiskNumber
    if ($disk.BusType -ne 'USB') { throw "Safety block: Drive ${cleanLetter}: is NOT a USB disk!" }

    New-Item -ItemType Directory -Path '${destDir.replace(/'/g, "''")}' -Force | Out-Null
    Copy-Item -LiteralPath '${safeIso}' -Destination '${destFile}' -Force
    $srcHash = (Get-FileHash -LiteralPath '${safeIso}' -Algorithm SHA256).Hash
    $dstHash = (Get-FileHash -LiteralPath '${destFile}' -Algorithm SHA256).Hash
    if ($srcHash -ne $dstHash) { throw "SHA-256 verification failed after copy!" }
    @{ ok = $true; destination = '${destFile}'; sha256 = $dstHash } | ConvertTo-Json -Depth 3
  `;
  const { stdout } = await runPs(ps, 900000);
  return JSON.parse(stdout);
}

export async function createBootableUsb({ isoPath, diskNumber, label = 'WINSO_USB' }) {
  if (!isoPath || !fs.existsSync(isoPath)) {
    throw new Error('ISO file not found.');
  }
  const diskNum = Number(diskNumber);
  if (!Number.isInteger(diskNum) || diskNum <= 0) {
    throw new Error('Invalid USB disk number (Disk 0 is always protected).');
  }

  const safeIso = isoPath.replace(/'/g, "''");
  const safeLabel = String(label || 'WINSO_USB').toUpperCase().replace(/[^A-Z0-9_]/g, '').slice(0, 11) || 'WINSO_USB';

  const ps = `
    $ErrorActionPreference = "Stop"
    $disk = Get-Disk -Number ${diskNum}
    if ($disk.BusType -ne 'USB') { throw "Safety block: Disk ${diskNum} ($($disk.FriendlyName)) is NOT a USB drive!" }
    if ($disk.IsSystem -or $disk.IsBoot) { throw "Safety block: Disk ${diskNum} is a system/boot disk!" }

    $mounted = $null
    try {
      Clear-Disk -Number ${diskNum} -RemoveData -RemoveOEM -Confirm:$false
      Initialize-Disk -Number ${diskNum} -PartitionStyle MBR -PassThru | Out-Null
      $part = New-Partition -DiskNumber ${diskNum} -UseMaximumSize -AssignDriveLetter -IsActive
      $vol = Format-Volume -Partition $part -FileSystem FAT32 -NewFileSystemLabel '${safeLabel}' -Confirm:$false
      $usbRoot = "$($part.DriveLetter):\\"

      $mounted = Mount-DiskImage -ImagePath '${safeIso}' -PassThru
      Start-Sleep -Seconds 1
      $isoDrive = "$(($mounted | Get-Volume).DriveLetter):\\"

      # Copy everything except install.wim first (to handle >4GB WIM on FAT32 UEFI)
      & robocopy.exe $isoDrive $usbRoot /E /XF install.wim /R:2 /W:2 /NP /NDL /NFL | Out-Null
      if ($LASTEXITCODE -ge 8) { throw "Robocopy failed with code $LASTEXITCODE" }

      $srcWim = Join-Path $isoDrive "sources\\install.wim"
      if (Test-Path -LiteralPath $srcWim) {
        $wimSize = (Get-Item -LiteralPath $srcWim).Length
        if ($wimSize -gt 3900MB) {
          $dstSwm = Join-Path $usbRoot "sources\\install.swm"
          & dism.exe /Split-Image /ImageFile:$srcWim /SWMFile:$dstSwm /FileSize:3800 | Out-Null
          if ($LASTEXITCODE -ne 0) { throw "DISM Split-Image failed ($LASTEXITCODE)" }
        } else {
          Copy-Item -LiteralPath $srcWim -Destination (Join-Path $usbRoot "sources\\install.wim") -Force
        }
      }

      @{ ok = $true; driveLetter = $usbRoot; splitWim = ($wimSize -gt 3900MB) } | ConvertTo-Json -Depth 3
    } finally {
      if ($mounted) { Dismount-DiskImage -ImagePath '${safeIso}' -ErrorAction SilentlyContinue | Out-Null }
    }
  `;
  const { stdout } = await runPs(ps, 1200000);
  return JSON.parse(stdout);
}
