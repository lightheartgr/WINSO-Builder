import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import os from 'os';
import { execFile, spawn } from 'child_process';
import { promisify } from 'util';
import { Readable } from 'stream';
import { pipeline } from 'stream/promises';

const execFileAsync = promisify(execFile);

const MS_CATALOGS = {
  win11: {
    id: 'win11',
    label: 'Windows 11 (Latest Official — Consumer)',
    cabUrl: 'https://go.microsoft.com/fwlink?LinkId=2156292'
  },
  'win11-iot': {
    id: 'win11-iot',
    label: 'Windows 11 IoT Enterprise LTSC 2024 (Official Eval ISO)',
    directIso: true
  },
  win10: {
    id: 'win10',
    label: 'Windows 10 (22H2 Official — Consumer)',
    cabUrl: 'https://go.microsoft.com/fwlink?LinkId=841361'
  },
  'win10-ltsc': {
    id: 'win10-ltsc',
    label: 'Windows 10 Enterprise / IoT LTSC 2021 (Official Eval ISO)',
    directIso: true
  }
};

const WIN10_LTSC_ITEMS = [
  {
    languageCode: 'en-us',
    language: 'English (United States) — Official Win10 LTSC 2021 Eval',
    architecture: 'x64',
    channel: 'Enterprise / IoT LTSC 2021 (90-day Eval)',
    build: '19044.1288',
    fileName: '19044.1288_CLIENT_LTSC_EVAL_x64FRE_en-us.iso',
    sizeBytes: 4896000000,
    sizeGb: 4.56,
    sha1: '',
    isDirectIso: true,
    url: 'https://go.microsoft.com/fwlink/p/?linkid=2195404&clcid=0x409&culture=en-us&country=us',
    editions: ['Windows 10 Enterprise LTSC 2021 Evaluation']
  }
];

const WIN11_IOT_LTSC_ITEMS = [
  {
    languageCode: 'en-us',
    language: 'English (United States) — Official IoT LTSC 2024 Eval',
    architecture: 'x64',
    channel: 'IoT Enterprise LTSC 2024 (90-day Eval)',
    build: '26100.1742',
    fileName: '26100.1742_CLIENT_IOT_LTSC_EVAL_x64FRE_en-us.iso',
    sizeBytes: 5057000000,
    sizeGb: 4.71,
    sha1: '',
    isDirectIso: true,
    url: 'https://go.microsoft.com/fwlink/?linkid=2270353&clcid=0x409&culture=en-us&country=us',
    editions: ['Windows 11 IoT Enterprise LTSC 2024 Evaluation']
  },
  {
    languageCode: 'en-us',
    language: 'English (United States) — Official IoT LTSC 2024 Eval',
    architecture: 'arm64',
    channel: 'IoT Enterprise LTSC 2024 (90-day Eval)',
    build: '26100.1742',
    fileName: '26100.1742_CLIENT_IOT_LTSC_EVAL_A64FRE_en-us.iso',
    sizeBytes: 5046000000,
    sizeGb: 4.7,
    sha1: '',
    isDirectIso: true,
    url: 'https://go.microsoft.com/fwlink/?linkid=2269595&clcid=0x409&culture=en-us&country=us',
    editions: ['Windows 11 IoT Enterprise LTSC 2024 Evaluation (ARM64)']
  }
];

const catalogCache = new Map();

export function formatWinsoIsoName({ version = 'win11', architecture = 'x64', languageCode = 'el-gr' } = {}) {
  const verTag = version === 'win10'
    ? 'Win10'
    : (version === 'win10-ltsc'
      ? 'Win10-IoT-LTSC'
      : (version === 'win11-iot' ? 'Win11-IoT-LTSC' : 'Win11'));
  const archLow = String(architecture || 'x64').toLowerCase();
  const archTag = archLow === 'x86' ? '32bit' : (archLow === 'arm64' ? 'ARM64' : '64bit');
  const langShortMap = {
    'el-gr': 'Gr',
    'en-us': 'En',
    'en-gb': 'EnGB',
    'de-de': 'De',
    'fr-fr': 'Fr',
    'it-it': 'It',
    'es-es': 'Es'
  };
  const lc = String(languageCode || 'el-gr').toLowerCase();
  const langTag = langShortMap[lc] || (lc.split('-')[0].charAt(0).toUpperCase() + lc.split('-')[0].slice(1));
  return `${verTag}-${archTag}-${langTag}-WINSO.iso`;
}

async function runPs(script, timeout = 60000) {
  const encoded = Buffer.from(script, 'utf16le').toString('base64');
  const { stdout } = await execFileAsync(
    'powershell.exe',
    ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encoded],
    { timeout, maxBuffer: 25 * 1024 * 1024, windowsHide: true }
  );
  return stdout.trim();
}

export async function fetchMicrosoftCatalog(versionKey = 'win11', forceRefresh = false) {
  const def = MS_CATALOGS[versionKey] || MS_CATALOGS.win11;

  if (def.directIso) {
    const isWin10 = def.id === 'win10-ltsc';
    return {
      id: def.id,
      label: def.label,
      build: isWin10 ? '19044.1288' : '26100.1742',
      items: isWin10 ? WIN10_LTSC_ITEMS : WIN11_IOT_LTSC_ITEMS
    };
  }

  const cached = catalogCache.get(def.id);
  if (!forceRefresh && cached && (Date.now() - cached.fetchedAt) < 30 * 60 * 1000) {
    return cached.data;
  }

  const tmpDir = path.join(os.tmpdir(), `winso_mscat_${def.id}_${Date.now()}`);
  fs.mkdirSync(tmpDir, { recursive: true });
  const cabPath = path.join(tmpDir, 'products.cab');
  const xmlPath = path.join(tmpDir, 'products.xml');

  try {
    const res = await fetch(def.cabUrl, { redirect: 'follow' });
    if (!res.ok) throw new Error(`Microsoft catalog download failed (HTTP ${res.status})`);
    const buf = Buffer.from(await res.arrayBuffer());
    fs.writeFileSync(cabPath, buf);

    await execFileAsync('expand.exe', [cabPath, xmlPath], { windowsHide: true, timeout: 30000 });
    if (!fs.existsSync(xmlPath)) {
      throw new Error('Failed to extract products.xml from official Microsoft CAB.');
    }

    // Parse XML cleanly — Consumer editions ONLY (Business editions excluded!)
    const safeXml = xmlPath.replace(/'/g, "''");
    const ps = `
      [xml]$doc = Get-Content -LiteralPath '${safeXml}' -Raw
      $map = @{}
      foreach ($f in $doc.SelectNodes("//File")) {
        $url = [string]$f.FilePath
        if (-not $url -or -not ($url -match '\\.esd$')) { continue }
        if ($f.FileName -match 'CLIENTBUSINESS') { continue }
        $key = "$($f.LanguageCode)|$($f.Architecture)|$($f.FileName)"
        if (-not $map.ContainsKey($key)) {
          $buildMatch = [regex]::Match([string]$f.FileName, '^(\\d+\\.\\d+)')
          $buildVer = if ($buildMatch.Success) { $buildMatch.Groups[1].Value } else { '' }
          $map[$key] = @{
            languageCode = ([string]$f.LanguageCode).ToLower()
            language = [string]$f.Language
            architecture = [string]$f.Architecture
            channel = 'Consumer (Home / Pro / Education)'
            build = $buildVer
            fileName = [string]$f.FileName
            sizeBytes = [int64]$f.Size
            sizeGb = [Math]::Round([int64]$f.Size / 1GB, 2)
            sha1 = ([string]$f.Sha1).ToLower()
            isDirectIso = $false
            url = $url
            editions = @([string]$f.Edition)
          }
        } else {
          $ed = [string]$f.Edition
          if ($ed -and ($map[$key].editions -notcontains $ed)) {
            $map[$key].editions += $ed
          }
        }
      }
      @{ items = @($map.Values) } | ConvertTo-Json -Depth 5
    `;
    const out = await runPs(ps, 45000);
    const parsed = JSON.parse(out);
    const items = (parsed.items || []).sort((a, b) => {
      const rank = (c) => (c === 'el-gr' ? 0 : c === 'en-us' ? 1 : c === 'en-gb' ? 2 : 3);
      const rDiff = rank(a.languageCode) - rank(b.languageCode);
      if (rDiff !== 0) return rDiff;
      return a.language.localeCompare(b.language);
    });

    const data = {
      id: def.id,
      label: def.label,
      build: items[0]?.build || '',
      items
    };
    catalogCache.set(def.id, { fetchedAt: Date.now(), data });
    return data;
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

export function createEsdToIsoPowerShell({ esdPath, outputIso, workDir, oscdimgPath, volumeLabel }) {
  const esc = (s) => String(s || '').replace(/'/g, "''");
  const label = String(volumeLabel || 'WINSO_OFFICIAL').toUpperCase().replace(/[^A-Z0-9_]/g, '_').slice(0, 32);

  return `#Requires -RunAsAdministrator
$ErrorActionPreference = "Stop"
$EsdFile    = '${esc(esdPath)}'
$OutputIso  = '${esc(outputIso)}'
$WorkDir    = '${esc(workDir)}'
$OscdimgExe = '${esc(oscdimgPath)}'
$Label      = '${label}'
$IsoRoot    = Join-Path $WorkDir "ISO"

try {
  if (-not (Test-Path -LiteralPath $EsdFile)) { throw "ESD file not found: $EsdFile" }
  if (-not (Test-Path -LiteralPath $OscdimgExe)) { throw "oscdimg.exe not found: $OscdimgExe" }

  if (Test-Path -LiteralPath $WorkDir) { Remove-Item -LiteralPath $WorkDir -Recurse -Force }
  New-Item -ItemType Directory -Path $IsoRoot -Force | Out-Null

  Write-Host "[CONVERT 1/5] Reading official Microsoft ESD image indexes..."
  $images = @(Get-WindowsImage -ImagePath $EsdFile)
  Write-Host "  Found $($images.Count) indexes inside ESD."

  Write-Host "[CONVERT 2/5] Applying Setup Media files (Index 1)..."
  & dism.exe /Apply-Image /ImageFile:$EsdFile /Index:1 /ApplyDir:$IsoRoot
  if ($LASTEXITCODE -ne 0) { throw "DISM Apply-Image Index 1 failed ($LASTEXITCODE)" }

  Write-Host "[CONVERT 3/5] Exporting boot.wim (WinPE Index 2 & Setup Index 3)..."
  $bootWim = Join-Path $IsoRoot "sources\\boot.wim"
  & dism.exe /Export-Image /SourceImageFile:$EsdFile /SourceIndex:2 /DestinationImageFile:$bootWim /Compress:max /Bootable
  if ($LASTEXITCODE -ne 0) { throw "DISM Export Index 2 failed ($LASTEXITCODE)" }
  & dism.exe /Export-Image /SourceImageFile:$EsdFile /SourceIndex:3 /DestinationImageFile:$bootWim /Compress:max /Bootable
  if ($LASTEXITCODE -ne 0) { throw "DISM Export Index 3 failed ($LASTEXITCODE)" }

  Write-Host "[CONVERT 4/5] Exporting Windows Editions to install.wim..."
  $installWim = Join-Path $IsoRoot "sources\\install.wim"
  $edIndexes = $images | Where-Object { $_.ImageIndex -ge 4 }
  foreach ($img in $edIndexes) {
    Write-Host "  Exporting Edition #$($img.ImageIndex): $($img.ImageName)..."
    & dism.exe /Export-Image /SourceImageFile:$EsdFile /SourceIndex:$($img.ImageIndex) /DestinationImageFile:$installWim /Compress:max
    if ($LASTEXITCODE -ne 0) { throw "DISM Export Index $($img.ImageIndex) failed ($LASTEXITCODE)" }
  }

  Write-Host "[CONVERT 5/5] Creating official bootable BIOS + UEFI ISO (oscdimg.exe)..."
  $outDir = Split-Path -Path $OutputIso -Parent
  if ($outDir -and -not (Test-Path -LiteralPath $outDir)) { New-Item -ItemType Directory -Path $outDir -Force | Out-Null }
  $etfs = Join-Path $IsoRoot "boot\\etfsboot.com"
  $efi  = Join-Path $IsoRoot "efi\\microsoft\\boot\\efisys.bin"
  $bootData = "2#p0,e,b$etfs#pEF,e,b$efi"
  & $OscdimgExe -m -o -u2 -udfver102 "-l$Label" "-bootdata:$bootData" $IsoRoot $OutputIso
  if ($LASTEXITCODE -ne 0) { throw "oscdimg.exe failed ($LASTEXITCODE)" }

  $sizeGb = [Math]::Round((Get-Item -LiteralPath $OutputIso).Length / 1GB, 2)
  Write-Host "[DONE] Official Windows ISO ready: $OutputIso ($sizeGb GB)"
} finally {
  if (Test-Path -LiteralPath $WorkDir) {
    Remove-Item -LiteralPath $WorkDir -Recurse -Force -ErrorAction SilentlyContinue
  }
}
`;
}

export async function downloadFileWithProgress({ url, destPath, expectedSha1, signal, onProgress }) {
  fs.mkdirSync(path.dirname(destPath), { recursive: true });

  if (fs.existsSync(destPath) && expectedSha1) {
    onProgress?.({ phase: 'verify', percent: 100, message: 'Existing downloaded file found — verifying SHA-1...' });
    const existingSha1 = await computeFileSha1(destPath);
    if (existingSha1 === expectedSha1.toLowerCase()) {
      onProgress?.({ phase: 'verify', percent: 100, message: 'SHA-1 verified (from local cache)!' });
      return { reused: true, sha1: existingSha1 };
    }
  }

  const tmpPath = destPath + '.part';
  const res = await fetch(url, { redirect: 'follow', signal });
  if (!res.ok) throw new Error(`HTTP ${res.status} downloading official Microsoft file`);

  const totalBytes = Number(res.headers.get('content-length')) || 0;
  let downloaded = 0;
  const hash = crypto.createHash('sha1');
  const startedAt = Date.now();
  let lastEmit = 0;

  try {
    // pipeline() turns write errors (disk full, unplugged drive) into a rejection instead of a server crash
    await pipeline(
      Readable.fromWeb(res.body),
      async function* trackProgress(source) {
        for await (const chunk of source) {
          downloaded += chunk.length;
          hash.update(chunk);
          const now = Date.now();
          if (now - lastEmit >= 350) {
            lastEmit = now;
            const elapsedSec = Math.max(0.2, (now - startedAt) / 1000);
            const speedMb = (downloaded / (1024 * 1024)) / elapsedSec;
            const pct = totalBytes > 0 ? Math.min(100, Math.round((downloaded / totalBytes) * 100)) : 0;
            const dlGb = (downloaded / (1024 ** 3)).toFixed(2);
            const totGb = totalBytes > 0 ? (totalBytes / (1024 ** 3)).toFixed(2) : '?';
            onProgress?.({
              phase: 'download',
              percent: pct,
              message: `Downloading from Microsoft CDN: ${dlGb} / ${totGb} GB (${pct}%) — ${speedMb.toFixed(1)} MB/s`
            });
          }
          yield chunk;
        }
      },
      fs.createWriteStream(tmpPath),
      { signal }
    );

    const actualSha1 = hash.digest('hex').toLowerCase();
    if (expectedSha1 && actualSha1 !== expectedSha1.toLowerCase()) {
      fs.rmSync(tmpPath, { force: true });
      throw new Error(`SHA-1 integrity check failed (expected ${expectedSha1}, got ${actualSha1}).`);
    }

    fs.renameSync(tmpPath, destPath);
    onProgress?.({ phase: 'verify', percent: 100, message: 'Download completed ✓' });
    return { reused: false, sha1: actualSha1 };
  } catch (err) {
    fs.rmSync(tmpPath, { force: true });
    if (signal?.aborted) throw new Error('Cancelled by user.');
    if (err.code === 'ENOSPC') {
      throw new Error(`Not enough free disk space in ${path.dirname(destPath)}. Free up space or choose another folder, then try again.`);
    }
    throw err;
  }
}

function computeFileSha1(filePath) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha1');
    const rs = fs.createReadStream(filePath);
    rs.on('data', (d) => hash.update(d));
    rs.on('end', () => resolve(hash.digest('hex').toLowerCase()));
    rs.on('error', reject);
  });
}

export function runEsdToIsoScript(scriptPath, onLine) {
  return new Promise((resolve, reject) => {
    const proc = spawn('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', scriptPath], { windowsHide: true });
    const handle = (d) => {
      for (const line of d.toString('utf8').split(/\r?\n/)) {
        if (line.trim()) onLine?.(line.trim());
      }
    };
    proc.stdout.on('data', handle);
    proc.stderr.on('data', handle);
    proc.on('error', reject);
    proc.on('close', (code) => {
      if (code === 0) resolve({ proc, code });
      else reject(new Error(`ESD -> ISO conversion failed (exit code ${code}). Make sure you run as Administrator.`));
    });
    return proc;
  });
}
