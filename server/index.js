import express from 'express';
import fs from 'fs';
import path from 'path';
import os from 'os';
import { fileURLToPath } from 'url';
import { spawn, execFile } from 'child_process';
import { promisify } from 'util';
import * as catalog from './catalog.js';
import * as scoop from './scoop.js';
import * as githubApps from './github-apps.js';
import * as proTools from './pro-tools.js';
import * as winDownloader from './win-downloader.js';
import * as ventoyRepo from './ventoy-repo.js';
import { generateAllArtifacts, resolveBuildTempDir } from './generators.js';

const execFileAsync = promisify(execFile);
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const PUBLIC_DIR = path.join(ROOT_DIR, 'public');
const PROFILES_DIR = path.join(ROOT_DIR, 'profiles');
const BUILDS_DIR = path.join(ROOT_DIR, 'builds');
const SCOOP_CACHE_DIR = path.join(ROOT_DIR, 'scoop-cache');
const GITHUB_CACHE_DIR = path.join(ROOT_DIR, 'github-cache');
const WIFI_DIR = path.join(ROOT_DIR, 'wifi-profiles');
const EXPORTED_DRIVERS_DIR = path.join(ROOT_DIR, 'exported-drivers');
const DOWNLOADED_ISOS_DIR = path.join(ROOT_DIR, 'downloaded-isos');
const DEFAULT_VENTOY_REPO_DIR = path.join(ROOT_DIR, 'WINSO_Repo');

fs.mkdirSync(PROFILES_DIR, { recursive: true });
fs.mkdirSync(BUILDS_DIR, { recursive: true });
fs.mkdirSync(SCOOP_CACHE_DIR, { recursive: true });
fs.mkdirSync(GITHUB_CACHE_DIR, { recursive: true });
fs.mkdirSync(WIFI_DIR, { recursive: true });
fs.mkdirSync(EXPORTED_DRIVERS_DIR, { recursive: true });
fs.mkdirSync(DOWNLOADED_ISOS_DIR, { recursive: true });
fs.mkdirSync(DEFAULT_VENTOY_REPO_DIR, { recursive: true });

const app = express();

// This server runs elevated, so only its own page may talk to it. Checking Host blocks DNS rebinding
// (a website re-pointing its domain at 127.0.0.1); checking Origin / Sec-Fetch-Site blocks cross-site requests.
const LOCAL_HOSTNAMES = new Set(['localhost', '127.0.0.1', '[::1]']);

function isOwnPageRequest(req) {
  const host = String(req.headers.host || '').toLowerCase();
  if (!LOCAL_HOSTNAMES.has(host.replace(/:\d+$/, ''))) return false;
  const origin = req.headers.origin;
  if (origin && origin.toLowerCase() !== `http://${host}`) return false;
  return !(req.path.toLowerCase().startsWith('/api/') && req.headers['sec-fetch-site'] === 'cross-site');
}

app.use((req, res, next) => {
  if (isOwnPageRequest(req)) return next();
  res.status(403).json({ error: 'Request blocked: only the WINSO Builder window can use this server.' });
});

app.use(express.json({ limit: '10mb' }));
app.use(express.static(PUBLIC_DIR));

const PORT = Number(process.env.PORT) || 3849;

// Active build state & SSE subscribers
let activeBuild = {
  running: false,
  id: null,
  proc: null,
  status: 'idle', // idle | running | success | error | cancelled
  step: 0,
  totalSteps: 12,
  stepLabel: '',
  logs: [],
  outputIso: '',
  stagingDir: '',
  workDir: ''
};

const sseClients = new Set();

function broadcast(event, data) {
  const payload = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const res of sseClients) {
    try {
      res.write(payload);
    } catch {
      sseClients.delete(res);
    }
  }
}

function appendLog(line, level = 'info') {
  const entry = { ts: new Date().toISOString(), level, text: line };
  activeBuild.logs.push(entry);
  if (activeBuild.logs.length > 4000) {
    activeBuild.logs.shift();
  }
  const stepMatch = line.match(/\[STEP\s+(\d+)\/(\d+)\]\s*(.*)/i);
  if (stepMatch) {
    activeBuild.step = Number(stepMatch[1]);
    activeBuild.totalSteps = Number(stepMatch[2]);
    activeBuild.stepLabel = stepMatch[3].trim();
    broadcast('progress', {
      step: activeBuild.step,
      totalSteps: activeBuild.totalSteps,
      stepLabel: activeBuild.stepLabel
    });
  }
  broadcast('log', entry);
}

function findOscdimg() {
  const candidates = [
    'C:\\Program Files (x86)\\Windows Kits\\10\\Assessment and Deployment Kit\\Deployment Tools\\amd64\\Oscdimg\\oscdimg.exe',
    'C:\\Program Files (x86)\\Windows Kits\\10\\Assessment and Deployment Kit\\Deployment Tools\\x86\\Oscdimg\\oscdimg.exe',
    'C:\\Program Files\\Windows Kits\\10\\Assessment and Deployment Kit\\Deployment Tools\\amd64\\Oscdimg\\oscdimg.exe'
  ];
  for (const c of candidates) {
    if (fs.existsSync(c)) return c;
  }
  return '';
}

async function runPowerShell(script, { sta = false, timeout = 120000 } = {}) {
  const args = ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass'];
  if (sta) args.unshift('-STA');
  const encoded = Buffer.from(script, 'utf16le').toString('base64');
  args.push('-EncodedCommand', encoded);
  const { stdout, stderr } = await execFileAsync('powershell.exe', args, {
    timeout,
    maxBuffer: 10 * 1024 * 1024,
    windowsHide: !sta
  });
  return { stdout: stdout.trim(), stderr: stderr.trim() };
}

function writeTextFile(filePath, content, encoding = 'utf8') {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  if (encoding === 'utf16le-bom') {
    const buf = Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(content, 'utf16le')]);
    fs.writeFileSync(filePath, buf);
  } else if (encoding === 'utf8-bom') {
    fs.writeFileSync(filePath, '\ufeff' + content, 'utf8');
  } else {
    fs.writeFileSync(filePath, content, 'utf8');
  }
}

function sanitizeProfileName(name) {
  return String(name || '').trim().replace(/[^a-zA-Z0-9_\-\u0370-\u03FF ]/g, '');
}

function loadProfileByName(name) {
  const safe = sanitizeProfileName(name);
  if (!safe) return null;
  const fp = path.join(PROFILES_DIR, `${safe}.json`);
  if (!fs.existsSync(fp)) return null;
  try {
    return JSON.parse(fs.readFileSync(fp, 'utf8'));
  } catch {
    return null;
  }
}

function resolveSmartProfiles(config) {
  const sp = config?.smartUniversal;
  if (!sp || !sp.enabled) return null;
  return {
    ...sp,
    lowProfileData: loadProfileByName(sp.lowRamProfile),
    highProfileData: loadProfileByName(sp.highSpecProfile)
  };
}

function stageArtifactsToDisk(config, stagingDir, workDir, oscdimgPath) {
  fs.mkdirSync(stagingDir, { recursive: true });
  const artifacts = generateAllArtifacts(config, {
    workDir,
    stagingDir,
    oscdimgPath,
    scoopCacheDir: SCOOP_CACHE_DIR,
    githubCacheDir: GITHUB_CACHE_DIR,
    smartProfiles: resolveSmartProfiles(config)
  });

  writeTextFile(path.join(stagingDir, 'autounattend.xml'), artifacts['autounattend.xml'], 'utf8');
  if (artifacts['DefaultAssociations.xml']) {
    writeTextFile(path.join(stagingDir, 'DefaultAssociations.xml'), artifacts['DefaultAssociations.xml'], 'utf8');
  }
  if (artifacts['LayoutModification.xml']) {
    writeTextFile(path.join(stagingDir, 'LayoutModification.xml'), artifacts['LayoutModification.xml'], 'utf8');
  }
  if (artifacts['configuration.xml']) {
    writeTextFile(path.join(stagingDir, 'configuration.xml'), artifacts['configuration.xml'], 'utf8');
  }
  if (artifacts['WiFiProfile.xml']) {
    writeTextFile(path.join(stagingDir, 'WiFiProfile.xml'), artifacts['WiFiProfile.xml'], 'utf8');
  }
  writeTextFile(path.join(stagingDir, 'OfflineDefaultUser.reg'), artifacts['OfflineDefaultUser.reg'], 'utf16le-bom');
  writeTextFile(path.join(stagingDir, 'OfflineMachine.reg'), artifacts['OfflineMachine.reg'], 'utf16le-bom');
  writeTextFile(path.join(stagingDir, 'SetupComplete.cmd'), artifacts['SetupComplete.cmd'], 'utf8');
  writeTextFile(path.join(stagingDir, 'FirstLogon.ps1'), artifacts['FirstLogon.ps1'], 'utf8-bom');
  writeTextFile(path.join(stagingDir, 'Build-Iso.ps1'), artifacts['Build-Iso.ps1'], 'utf8-bom');
  writeTextFile(path.join(stagingDir, 'profile-snapshot.json'), JSON.stringify(config, null, 2), 'utf8');

  return artifacts;
}

// Long jobs answered by a single request (USB writes, downloads, syncs). They keep running after the
// window closes, so the auto-exit watchdog has to know about them.
let activeJobs = 0;

function trackJob(handler) {
  return async (req, res) => {
    activeJobs++;
    try {
      await handler(req, res);
    } finally {
      activeJobs--;
      scheduleAutoExitIfEmpty();
    }
  };
}

// === API ROUTES ===

app.get('/api/catalog', (_req, res) => {
  res.json(catalog);
});

app.get('/api/system/check', async (_req, res) => {
  try {
    const ps = `
      $isAdmin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
      $drives = Get-PSDrive -PSProvider FileSystem | Where-Object { $_.Free -ne $null } | ForEach-Object {
        @{ name = $_.Name; root = $_.Root; freeGb = [Math]::Round($_.Free / 1GB, 1); usedGb = [Math]::Round($_.Used / 1GB, 1) }
      }
      @{
        isAdmin = $isAdmin
        osCaption = (Get-CimInstance Win32_OperatingSystem).Caption
        psVersion = $PSVersionTable.PSVersion.ToString()
        dismExists = (Test-Path "$env:SystemRoot\\System32\\dism.exe")
        drives = @($drives)
      } | ConvertTo-Json -Depth 4
    `;
    const { stdout } = await runPowerShell(ps);
    const data = JSON.parse(stdout);
    const oscdimgPath = findOscdimg();
    const winPulseCandidates = [
      path.join(process.env.ProgramFiles || 'C:\\Program Files', 'WinPulse'),
      path.join(path.dirname(ROOT_DIR), 'WinPulse', 'Setup', 'stage-app'),
      path.join(path.dirname(ROOT_DIR), 'WinPulse', 'bin', 'Release', 'net10.0-windows')
    ];
    const winPulsePath = winPulseCandidates.find((p) => fs.existsSync(path.join(p, 'WinPulse.exe'))) || '';
    res.json({
      ...data,
      oscdimgFound: Boolean(oscdimgPath),
      oscdimgPath,
      winPulseFound: Boolean(winPulsePath),
      winPulsePath,
      defaultWorkDir: path.join(os.homedir(), 'WINSO_Work'),
      defaultOutputDir: path.join(os.homedir(), 'Desktop')
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

const DIALOG_HELPER_EXE = path.join(ROOT_DIR, 'launcher', 'WinForgeDialog.exe');

// === BUILT-IN FAST FILE & FOLDER EXPLORER API ===
app.get('/api/fs/list', async (req, res) => {
  try {
    const rawPath = String(req.query.path || '').trim();
    const extsParam = String(req.query.exts || '').trim();
    const allowedExts = extsParam
      ? new Set(extsParam.split(',').map((e) => e.trim().toLowerCase()).filter(Boolean))
      : null;

    if (!rawPath) {
      // List available Windows drives (C:\, D:\, ...)
      const drives = [];
      for (let code = 65; code <= 90; code++) {
        const letter = String.fromCharCode(code);
        const root = `${letter}:\\`;
        try {
          if (fs.existsSync(root)) {
            drives.push({ name: `${letter}:\\`, path: root, isDir: true, isDrive: true, sizeBytes: 0 });
          }
        } catch { /* ignore unready optical/card drives */ }
      }
      return res.json({
        currentPath: '',
        parentPath: '',
        quickPaths: [
          { label: 'Desktop', path: path.join(os.homedir(), 'Desktop') },
          { label: 'Downloads', path: path.join(os.homedir(), 'Downloads') },
          { label: 'Documents', path: path.join(os.homedir(), 'Documents') },
          { label: 'WinForge', path: ROOT_DIR }
        ].filter((q) => fs.existsSync(q.path)),
        items: drives
      });
    }

    const resolved = path.resolve(rawPath);
    const entries = fs.readdirSync(resolved, { withFileTypes: true });
    const dirs = [];
    const files = [];

    for (const ent of entries) {
      const full = path.join(resolved, ent.name);
      if (ent.isDirectory()) {
        dirs.push({ name: ent.name, path: full, isDir: true, sizeBytes: 0 });
      } else if (ent.isFile()) {
        const ext = path.extname(ent.name).toLowerCase();
        if (allowedExts && !allowedExts.has(ext)) continue;
        let sz = 0;
        try { sz = fs.statSync(full).size; } catch { /* ignore */ }
        files.push({ name: ent.name, path: full, isDir: false, sizeBytes: sz });
      }
    }

    dirs.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
    files.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));

    const parent = path.dirname(resolved);
    res.json({
      currentPath: resolved,
      parentPath: parent === resolved ? '' : parent,
      items: [...dirs, ...files]
    });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.post('/api/fs/mkdir', (req, res) => {
  try {
    const dirPath = String(req.body?.path || '').trim();
    if (!dirPath) return res.status(400).json({ error: 'Enter a valid folder path.' });
    fs.mkdirSync(dirPath, { recursive: true });
    res.json({ ok: true, path: dirPath });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

let activeBrowseProc = null;

app.post('/api/browse', (req, res) => {
  const { mode = 'file', title = 'Select File', filter = 'All files (*.*)|*.*', defaultName = '' } = req.body || {};

  if (!fs.existsSync(DIALOG_HELPER_EXE)) {
    return res.status(500).json({ error: 'WinForgeDialog.exe not found.' });
  }

  // If a previous dialog somehow got stuck, terminate it cleanly before opening a fresh one
  if (activeBrowseProc && !activeBrowseProc.killed) {
    try { activeBrowseProc.kill(); } catch { /* ignore */ }
    activeBrowseProc = null;
  }

  let settled = false;
  let out = '';
  let errOut = '';

  const proc = spawn(
    DIALOG_HELPER_EXE,
    [String(mode), String(title), String(filter), String(defaultName)],
    { windowsHide: false }
  );
  activeBrowseProc = proc;

  proc.stdout.on('data', (d) => { out += d.toString('utf8'); });
  proc.stderr.on('data', (d) => { errOut += d.toString('utf8'); });
  proc.on('error', (err) => {
    if (settled) return;
    settled = true;
    if (activeBrowseProc === proc) activeBrowseProc = null;
    res.status(500).json({ error: err.message });
  });
  proc.on('close', (code) => {
    if (settled) return;
    settled = true;
    if (activeBrowseProc === proc) activeBrowseProc = null;
    if (code !== 0 && errOut.trim()) {
      return res.status(500).json({ error: errOut.trim() });
    }
    res.json({ path: out.trim() });
  });
});

app.post('/api/iso/inspect', async (req, res) => {
  const isoPath = (req.body?.isoPath || '').trim();
  if (!isoPath || !fs.existsSync(isoPath)) {
    return res.status(400).json({ error: 'ISO file not found at the specified path.' });
  }

  const safeIso = isoPath.replace(/'/g, "''");
  const ps = `
    $ErrorActionPreference = "Stop"
    $iso = '${safeIso}'
    $mounted = $null
    try {
      $mounted = Mount-DiskImage -ImagePath $iso -PassThru
      Start-Sleep -Milliseconds 700
      $vol = $mounted | Get-Volume
      $drive = "$($vol.DriveLetter):\\"
      $wim = Join-Path $drive "sources\\install.wim"
      $esd = Join-Path $drive "sources\\install.esd"
      $imgFile = $null
      $imgType = $null
      if (Test-Path $wim) { $imgFile = $wim; $imgType = "WIM" }
      elseif (Test-Path $esd) { $imgFile = $esd; $imgType = "ESD" }
      else { throw "Neither install.wim nor install.esd was found inside the ISO." }

      $images = Get-WindowsImage -ImagePath $imgFile | ForEach-Object {
        $detail = Get-WindowsImage -ImagePath $imgFile -Index $_.ImageIndex
        @{
          index = $_.ImageIndex
          name = $_.ImageName
          description = $_.ImageDescription
          sizeGb = [Math]::Round($_.ImageSize / 1GB, 2)
          architecture = $detail.Architecture
          version = $detail.Version
          languages = @($detail.Languages)
        }
      }

      @{
        volumeLabel = $vol.FileSystemLabel
        imageType = $imgType
        isoSizeGb = [Math]::Round((Get-Item -LiteralPath $iso).Length / 1GB, 2)
        hasSxs = (Test-Path (Join-Path $drive "sources\\sxs"))
        hasEfi = (Test-Path (Join-Path $drive "efi\\microsoft\\boot\\efisys.bin"))
        hasBios = (Test-Path (Join-Path $drive "boot\\etfsboot.com"))
        editions = @($images)
      } | ConvertTo-Json -Depth 5
    } finally {
      if ($mounted) { Dismount-DiskImage -ImagePath $iso -ErrorAction SilentlyContinue | Out-Null }
    }
  `;

  try {
    const { stdout } = await runPowerShell(ps, { timeout: 90000 });
    res.json(JSON.parse(stdout));
  } catch (err) {
    res.status(500).json({
      error: 'Failed to inspect ISO (make sure WINSO Builder is running as Administrator and the ISO is not corrupted).',
      details: err.stderr || err.message
    });
  }
});

app.post('/api/preview', (req, res) => {
  try {
    const config = req.body || {};
    const workDir = config.iso?.workDir || path.join(os.homedir(), 'WinForge_Work');
    const oscdimgPath = config.iso?.oscdimgPath || findOscdimg() || 'C:\\Program Files (x86)\\Windows Kits\\10\\Assessment and Deployment Kit\\Deployment Tools\\amd64\\Oscdimg\\oscdimg.exe';
    const stagingDir = path.join(BUILDS_DIR, 'preview');
    const artifacts = generateAllArtifacts(config, {
      workDir,
      stagingDir,
      oscdimgPath,
      scoopCacheDir: SCOOP_CACHE_DIR,
      githubCacheDir: GITHUB_CACHE_DIR,
      smartProfiles: resolveSmartProfiles(config)
    });
    res.json({ artifacts });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/export-scripts', (req, res) => {
  try {
    const config = req.body || {};
    const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    const stagingDir = path.join(BUILDS_DIR, `export-${stamp}`);
    const workDir = config.iso?.workDir || path.join(os.homedir(), 'WinForge_Work');
    const oscdimgPath = config.iso?.oscdimgPath || findOscdimg() || 'C:\\Program Files (x86)\\Windows Kits\\10\\Assessment and Deployment Kit\\Deployment Tools\\amd64\\Oscdimg\\oscdimg.exe';

    stageArtifactsToDisk(config, stagingDir, workDir, oscdimgPath);
    res.json({
      ok: true,
      stagingDir,
      buildScript: path.join(stagingDir, 'Build-Iso.ps1')
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/build/status', (_req, res) => {
  res.json({
    running: activeBuild.running,
    id: activeBuild.id,
    status: activeBuild.status,
    step: activeBuild.step,
    totalSteps: activeBuild.totalSteps,
    stepLabel: activeBuild.stepLabel,
    outputIso: activeBuild.outputIso,
    stagingDir: activeBuild.stagingDir,
    logs: activeBuild.logs
  });
});

app.get('/api/build/stream', (req, res) => {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();

  sseClients.add(res);
  res.write(`event: init\ndata: ${JSON.stringify({
    running: activeBuild.running,
    status: activeBuild.status,
    step: activeBuild.step,
    totalSteps: activeBuild.totalSteps,
    stepLabel: activeBuild.stepLabel,
    outputIso: activeBuild.outputIso,
    logs: activeBuild.logs.slice(-300)
  })}\n\n`);

  req.on('close', () => sseClients.delete(res));
});

app.post('/api/build/start', (req, res) => {
  if (activeBuild.running) {
    return res.status(409).json({ error: 'A build is already in progress.' });
  }

  const config = req.body || {};
  const sourcePath = (config.iso?.sourcePath || '').trim();
  const outputPath = (config.iso?.outputPath || '').trim();
  if (!sourcePath || !fs.existsSync(sourcePath)) {
    return res.status(400).json({ error: 'Select a valid source Windows ISO first.' });
  }
  if (!outputPath) {
    return res.status(400).json({ error: 'Specify an output path for the new ISO.' });
  }

  const oscdimgPath = (config.iso?.oscdimgPath || '').trim() || findOscdimg();
  if (!oscdimgPath || !fs.existsSync(oscdimgPath)) {
    return res.status(400).json({ error: 'oscdimg.exe not found (install Windows ADK Deployment Tools).' });
  }

  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const stagingDir = path.join(BUILDS_DIR, `build-${stamp}`);
  const workDir = (config.iso?.workDir || '').trim() || path.join(os.homedir(), 'WINSO_Work');

  stageArtifactsToDisk(config, stagingDir, workDir, oscdimgPath);
  const scriptPath = path.join(stagingDir, 'Build-Iso.ps1');

  activeBuild = {
    running: true,
    id: stamp,
    proc: null,
    status: 'running',
    step: 0,
    totalSteps: 12,
    stepLabel: 'Starting WINSO Build Engine...',
    logs: [],
    outputIso: outputPath,
    stagingDir,
    workDir
  };

  broadcast('status', { status: 'running', step: 0, totalSteps: 12, stepLabel: activeBuild.stepLabel });
  appendLog(`[WinForge] Build ID: ${stamp}`, 'info');
  appendLog(`[WinForge] Staging scripts: ${stagingDir}`, 'info');

  const proc = spawn('powershell.exe', [
    '-NoProfile',
    '-ExecutionPolicy', 'Bypass',
    '-File', scriptPath
  ], { windowsHide: true });

  activeBuild.proc = proc;

  const handleChunk = (chunk, level) => {
    const lines = chunk.toString('utf8').split(/\r?\n/);
    for (const line of lines) {
      if (line.trim().length > 0) {
        appendLog(line, level);
      }
    }
  };

  proc.stdout.on('data', (d) => handleChunk(d, 'info'));
  proc.stderr.on('data', (d) => handleChunk(d, 'error'));
  proc.on('error', (err) => appendLog(`[WINSO] Could not start PowerShell: ${err.message}`, 'error'));

  proc.on('close', (code) => {
    activeBuild.running = false;
    activeBuild.proc = null;
    if (activeBuild.status === 'cancelled') {
      appendLog('[WINSO] Build cancelled by user.', 'warn');
    } else if (code === 0) {
      activeBuild.status = 'success';
      activeBuild.step = activeBuild.totalSteps;
      activeBuild.stepLabel = 'Completed successfully!';
      appendLog('[WINSO] Custom Windows ISO created successfully!', 'success');
    } else {
      activeBuild.status = 'error';
      activeBuild.stepLabel = `Error (exit code ${code})`;
      appendLog(`[WINSO] Process exited with code ${code}.`, 'error');
    }
    broadcast('status', {
      status: activeBuild.status,
      step: activeBuild.step,
      totalSteps: activeBuild.totalSteps,
      stepLabel: activeBuild.stepLabel,
      outputIso: activeBuild.outputIso
    });
    scheduleAutoExitIfEmpty();
  });

  res.json({ ok: true, id: stamp, stagingDir });
});

app.post('/api/build/cancel', async (_req, res) => {
  if (!activeBuild.running || !activeBuild.proc) {
    return res.json({ ok: true, message: 'No active build running.' });
  }
  activeBuild.status = 'cancelled';
  activeBuild.cancelBatch = true;
  try {
    spawn('taskkill', ['/PID', String(activeBuild.proc.pid), '/T', '/F'], { windowsHide: true });
    appendLog('[WINSO] Terminating build process and cleaning up mounts/hives...', 'warn');
    const mountDir = path.join(resolveBuildTempDir(activeBuild.workDir), 'Mount').replace(/'/g, "''");
    const cleanupPs = `
      reg unload HKLM\\WIM_DEFAULT 2>$null | Out-Null
      reg unload HKLM\\WIM_SOFTWARE 2>$null | Out-Null
      reg unload HKLM\\WIM_SYSTEM 2>$null | Out-Null
      if (Test-Path '${mountDir}') { dism /Unmount-Wim /MountDir:'${mountDir}' /Discard 2>$null | Out-Null }
    `;
    await runPowerShell(cleanupPs).catch(() => {});
  } catch {
    // best-effort cleanup
  }
  res.json({ ok: true });
});

// === MULTI-ISO BATCH BUILDER ===
app.post('/api/build/batch', (req, res) => {
  if (activeBuild.running) {
    return res.status(409).json({ error: 'A build is already in progress.' });
  }
  const { sourcePath, outputDir, workDir, editionIndex, profileNames } = req.body || {};
  if (!sourcePath || !fs.existsSync(sourcePath)) {
    return res.status(400).json({ error: 'Select a valid source Windows ISO.' });
  }
  if (!outputDir) {
    return res.status(400).json({ error: 'Specify an output folder for Batch ISOs.' });
  }
  const names = Array.isArray(profileNames) ? profileNames.filter(Boolean) : [];
  if (names.length < 2) {
    return res.status(400).json({ error: 'Select at least 2 saved profiles for Multi-ISO Batch Build.' });
  }
  const oscdimgPath = findOscdimg();
  if (!oscdimgPath) {
    return res.status(400).json({ error: 'oscdimg.exe not found (install Windows ADK).' });
  }

  fs.mkdirSync(outputDir, { recursive: true });
  const batchStamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const baseWork = (workDir || '').trim() || path.join(os.homedir(), 'WINSO_Work');

  activeBuild = {
    running: true,
    id: `batch-${batchStamp}`,
    proc: null,
    status: 'running',
    cancelBatch: false,
    step: 0,
    totalSteps: names.length * 12,
    stepLabel: `Batch Build: 0 / ${names.length} ISOs`,
    logs: [],
    outputIso: outputDir,
    stagingDir: BUILDS_DIR,
    workDir: baseWork
  };

  broadcast('status', { status: 'running', step: 0, totalSteps: activeBuild.totalSteps, stepLabel: activeBuild.stepLabel });
  appendLog(`[BATCH] Starting Multi-ISO Batch Build for ${names.length} profiles: ${names.join(', ')}`, 'info');

  const runQueue = async () => {
    let okCount = 0;
    for (let i = 0; i < names.length; i++) {
      if (activeBuild.cancelBatch) break;
      const pName = names[i];
      const safeP = sanitizeProfileName(pName);
      const cfg = loadProfileByName(pName);
      if (!cfg) {
        appendLog(`[BATCH ${i + 1}/${names.length}] Skipped: profile ${pName} not found or unreadable`, 'error');
        continue;
      }
      const outIso = path.join(outputDir, `${safeP}.iso`);
      const pWork = path.join(baseWork, `batch_${i + 1}`);
      const pStage = path.join(BUILDS_DIR, `batch-${batchStamp}-${i + 1}-${safeP}`);

      cfg.iso = {
        ...(cfg.iso || {}),
        sourcePath,
        outputPath: outIso,
        workDir: pWork,
        editionIndex: Number(editionIndex) || cfg.iso?.editionIndex || 1,
        oscdimgPath
      };

      activeBuild.workDir = pWork;
      activeBuild.stepLabel = `[BATCH ${i + 1}/${names.length}] ${pName}`;
      broadcast('progress', { step: i * 12, totalSteps: names.length * 12, stepLabel: activeBuild.stepLabel });
      appendLog(`\n========== [BATCH ${i + 1}/${names.length}] Profile: ${pName} -> ${outIso} ==========`, 'info');

      try {
        stageArtifactsToDisk(cfg, pStage, pWork, oscdimgPath);
      } catch (err) {
        appendLog(`[BATCH ${i + 1}/${names.length}] FAILED for ${pName}: ${err.message}`, 'error');
        continue;
      }
      const scriptPath = path.join(pStage, 'Build-Iso.ps1');

      const exitCode = await new Promise((resolve) => {
        const proc = spawn('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', scriptPath], { windowsHide: true });
        activeBuild.proc = proc;
        const onChunk = (d, lvl) => {
          for (const line of d.toString('utf8').split(/\r?\n/)) {
            if (!line.trim()) continue;
            const sm = line.match(/\[STEP\s+(\d+)\/(\d+)\]\s*(.*)/i);
            if (sm) {
              activeBuild.step = i * 12 + Number(sm[1]);
              activeBuild.stepLabel = `[${i + 1}/${names.length} ${pName}] ${sm[3].trim()}`;
              broadcast('progress', { step: activeBuild.step, totalSteps: names.length * 12, stepLabel: activeBuild.stepLabel });
            }
            const entry = { ts: new Date().toISOString(), level: lvl, text: line };
            activeBuild.logs.push(entry);
            broadcast('log', entry);
          }
        };
        proc.stdout.on('data', (d) => onChunk(d, 'info'));
        proc.stderr.on('data', (d) => onChunk(d, 'error'));
        proc.on('error', (err) => appendLog(`[WINSO] Could not start PowerShell: ${err.message}`, 'error'));
        proc.on('close', (code) => {
          activeBuild.proc = null;
          resolve(code);
        });
      });

      if (exitCode === 0) {
        okCount++;
        appendLog(`[BATCH ${i + 1}/${names.length}] SUCCESS: ${outIso}`, 'success');
      } else {
        appendLog(`[BATCH ${i + 1}/${names.length}] FAILED for ${pName} (exit ${exitCode})`, 'error');
      }
    }

    activeBuild.running = false;
    activeBuild.status = activeBuild.cancelBatch ? 'cancelled' : (okCount === names.length ? 'success' : 'error');
    activeBuild.step = okCount === names.length ? names.length * 12 : activeBuild.step;
    activeBuild.stepLabel = activeBuild.cancelBatch
      ? 'Batch Build cancelled.'
      : `Completed ${okCount}/${names.length} ISOs in ${outputDir}`;
    broadcast('status', {
      status: activeBuild.status,
      step: activeBuild.step,
      totalSteps: activeBuild.totalSteps,
      stepLabel: activeBuild.stepLabel,
      outputIso: outputDir
    });
    scheduleAutoExitIfEmpty();
  };

  runQueue();
  res.json({ ok: true, count: names.length, outputDir });
});

// === PRO TOOLS: WI-FI, CLONE PC, USB / VENTOY ===
app.get('/api/system/wifi-profiles', async (_req, res) => {
  try {
    const profiles = await proTools.listSystemWifiProfiles();
    res.json({ profiles });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/system/wifi-export', async (req, res) => {
  try {
    const ssid = String(req.body?.ssid || '').trim();
    if (!ssid) return res.status(400).json({ error: 'Select a Wi-Fi SSID.' });
    const data = await proTools.exportSystemWifiProfile(ssid, WIFI_DIR);
    res.json({ ok: true, ssid, filePath: data.filePath });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/system/export-drivers', trackJob(async (req, res) => {
  try {
    const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    const dest = (req.body?.destination || '').trim() || path.join(EXPORTED_DRIVERS_DIR, `pc-drivers-${stamp}`);
    const data = await proTools.exportCurrentPcDrivers(dest);
    res.json({ ok: true, ...data });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
}));

app.post('/api/system/export-defaults', async (_req, res) => {
  try {
    const tmpXml = path.join(BUILDS_DIR, 'current-pc-defaults.xml');
    const data = await proTools.exportCurrentPcDefaults(tmpXml);
    res.json({ ok: true, xmlPath: tmpXml, ...data });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/usb/list', async (_req, res) => {
  try {
    const drives = await proTools.listUsbDrives();
    res.json({ drives });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/usb/ventoy-copy', trackJob(async (req, res) => {
  try {
    const result = await proTools.copyIsoToVentoy(req.body || {});
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
}));

app.post('/api/usb/create-bootable', trackJob(async (req, res) => {
  try {
    const result = await proTools.createBootableUsb(req.body || {});
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
}));

// === SCOOP LIVE SEARCH & CACHE ===
app.get('/api/scoop/popular', (_req, res) => {
  res.json({
    popular: scoop.POPULAR_SCOOP_APPS,
    cacheDir: SCOOP_CACHE_DIR,
    cache: scoop.getCacheSummary(SCOOP_CACHE_DIR)
  });
});

app.get('/api/scoop/search', async (req, res) => {
  try {
    const q = String(req.query.q || '').trim();
    const officialOnly = req.query.officialOnly !== 'false';
    const bucket = String(req.query.bucket || 'all');
    const top = Number(req.query.top) || 30;
    const results = await scoop.searchScoop(q, { officialOnly, bucket, top });
    res.json({ results });
  } catch (err) {
    res.status(502).json({ error: err.message });
  }
});

app.get('/api/scoop/cache', (_req, res) => {
  res.json({
    cacheDir: SCOOP_CACHE_DIR,
    ...scoop.getCacheSummary(SCOOP_CACHE_DIR)
  });
});

app.delete('/api/scoop/cache', (_req, res) => {
  if (fs.existsSync(SCOOP_CACHE_DIR)) {
    for (const f of fs.readdirSync(SCOOP_CACHE_DIR)) {
      fs.rmSync(path.join(SCOOP_CACHE_DIR, f), { force: true, recursive: true });
    }
  }
  res.json({ ok: true });
});

app.post('/api/scoop/download', trackJob(async (req, res) => {
  const apps = Array.isArray(req.body?.apps) ? req.body.apps : [];
  const includePrereqs = req.body?.includePrereqs !== false;
  if (apps.length === 0) {
    return res.status(400).json({ error: 'No Scoop applications selected for download.' });
  }

  const queue = [...apps];
  if (includePrereqs) {
    for (const reqApp of [
      { name: '7zip', bucket: 'main', manifestUrl: 'https://raw.githubusercontent.com/ScoopInstaller/Main/master/bucket/7zip.json' },
      { name: 'git', bucket: 'main', manifestUrl: 'https://raw.githubusercontent.com/ScoopInstaller/Main/master/bucket/git.json' }
    ]) {
      if (!queue.some((a) => a.name.toLowerCase() === reqApp.name)) {
        queue.unshift(reqApp);
      }
    }
  }

  const results = [];
  for (const appItem of queue) {
    try {
      const r = await scoop.cacheScoopApp(appItem, SCOOP_CACHE_DIR);
      results.push({ ok: true, ...r });
    } catch (err) {
      results.push({ ok: false, name: appItem.name, bucket: appItem.bucket, error: err.message });
    }
  }

  res.json({
    ok: results.every((r) => r.ok),
    results,
    cache: scoop.getCacheSummary(SCOOP_CACHE_DIR)
  });
}));

// === GITHUB RELEASES, CRAFT APPS & RUST SUITE ===
app.get('/api/github/catalog', (_req, res) => {
  res.json({
    craftApps: githubApps.CRAFT_APPS_CATALOG,
    rustReplacements: githubApps.RUST_REPLACEMENTS_CATALOG,
    cacheDir: GITHUB_CACHE_DIR,
    cache: githubApps.getGitHubCacheSummary(GITHUB_CACHE_DIR)
  });
});

app.get('/api/github/search', async (req, res) => {
  try {
    const q = String(req.query.q || '').trim();
    const results = await githubApps.searchGitHubRepos(q, Number(req.query.top) || 15);
    res.json({ results });
  } catch (err) {
    res.status(502).json({ error: err.message });
  }
});

app.get('/api/github/release', async (req, res) => {
  try {
    const repo = String(req.query.repo || '').trim();
    const data = await githubApps.resolveGitHubRelease(repo);
    res.json(data);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.post('/api/github/download', trackJob(async (req, res) => {
  const apps = Array.isArray(req.body?.apps) ? req.body.apps : [];
  if (apps.length === 0) {
    return res.status(400).json({ error: 'No GitHub apps selected for download.' });
  }
  const results = [];
  for (const appItem of apps) {
    try {
      const r = await githubApps.downloadGitHubAsset(appItem, GITHUB_CACHE_DIR);
      results.push({ ok: true, ...r });
    } catch (err) {
      results.push({ ok: false, repo: appItem.repo, name: appItem.name, error: err.message });
    }
  }
  res.json({
    ok: results.every((r) => r.ok),
    results,
    cache: githubApps.getGitHubCacheSummary(GITHUB_CACHE_DIR)
  });
}));

app.delete('/api/github/cache', (_req, res) => {
  if (fs.existsSync(GITHUB_CACHE_DIR)) {
    for (const f of fs.readdirSync(GITHUB_CACHE_DIR)) {
      fs.rmSync(path.join(GITHUB_CACHE_DIR, f), { force: true, recursive: true });
    }
  }
  res.json({ ok: true });
});

// === OFFICIAL MICROSOFT WINDOWS ISO DOWNLOADER ===
let activeWinDownload = {
  running: false,
  status: 'idle', // idle | downloading | converting | success | error | cancelled
  percent: 0,
  message: '',
  outputIso: '',
  abortController: null
};
const winDlClients = new Set();

function broadcastWinDl(payload) {
  const frame = `data: ${JSON.stringify(payload)}\n\n`;
  for (const r of winDlClients) {
    try { r.write(frame); } catch { winDlClients.delete(r); }
  }
}

app.get('/api/win-download/catalog', async (req, res) => {
  try {
    const version = String(req.query.version || 'win11');
    const force = req.query.refresh === 'true';
    const data = await winDownloader.fetchMicrosoftCatalog(version, force);
    res.json({ ...data, defaultSaveDir: DOWNLOADED_ISOS_DIR });
  } catch (err) {
    res.status(502).json({ error: err.message });
  }
});

app.get('/api/win-download/stream', (req, res) => {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();
  winDlClients.add(res);
  res.write(`data: ${JSON.stringify({
    running: activeWinDownload.running,
    status: activeWinDownload.status,
    percent: activeWinDownload.percent,
    message: activeWinDownload.message,
    outputIso: activeWinDownload.outputIso
  })}\n\n`);
  req.on('close', () => winDlClients.delete(res));
});

app.post('/api/win-download/start', (req, res) => {
  if (activeWinDownload.running) {
    return res.status(409).json({ error: 'A Windows download is already in progress.' });
  }
  const { url, sha1, fileName, version = 'win11', languageCode = 'en-us', architecture = 'x64', build = '', saveDir, isDirectIso = false } = req.body || {};
  if (!url || !/^https?:\/\/.*microsoft\.com/i.test(url)) {
    return res.status(400).json({ error: 'Select a valid official Microsoft Windows file from the list.' });
  }
  const oscdimgPath = findOscdimg();
  if (!isDirectIso && !oscdimgPath) {
    return res.status(400).json({ error: 'oscdimg.exe (Windows ADK) not found for ISO conversion.' });
  }

  const targetDir = (saveDir || '').trim() || DOWNLOADED_ISOS_DIR;
  fs.mkdirSync(targetDir, { recursive: true });
  const isoBase = winDownloader.formatWinsoIsoName({ version, architecture, languageCode });
  const outputIso = path.join(targetDir, isoBase);
  const esdPath = isDirectIso ? outputIso : path.join(targetDir, path.basename(fileName || 'Windows.esd'));
  const ac = new AbortController();

  activeWinDownload = {
    running: true,
    status: 'downloading',
    percent: 0,
    message: 'Starting official download from Microsoft CDN...',
    outputIso,
    abortController: ac
  };
  broadcastWinDl({ running: true, status: 'downloading', percent: 0, message: activeWinDownload.message, outputIso });

  (async () => {
    try {
      await winDownloader.downloadFileWithProgress({
        url,
        destPath: esdPath,
        expectedSha1: sha1,
        signal: ac.signal,
        onProgress: (p) => {
          const factor = isDirectIso ? 0.99 : 0.65;
          activeWinDownload.percent = Math.round((p.percent || 0) * factor);
          activeWinDownload.message = p.message;
          broadcastWinDl({ running: true, status: 'downloading', percent: activeWinDownload.percent, message: p.message, outputIso });
        }
      });

      if (ac.signal.aborted) throw new Error('Cancelled by user.');

      if (!isDirectIso) {
        activeWinDownload.status = 'converting';
        activeWinDownload.percent = 68;
        activeWinDownload.message = 'Converting official ESD to bootable BIOS+UEFI ISO (DISM + oscdimg)...';
        broadcastWinDl({ running: true, status: 'converting', percent: 68, message: activeWinDownload.message, outputIso });

        const convWork = path.join(os.homedir(), 'WINSO_Work', `esd2iso_${Date.now()}`);
        const scriptPath = path.join(BUILDS_DIR, `Convert-EsdToIso-${Date.now()}.ps1`);
        const psScript = winDownloader.createEsdToIsoPowerShell({
          esdPath,
          outputIso,
          workDir: convWork,
          oscdimgPath,
          volumeLabel: `${version === 'win10' ? 'WIN10' : 'WIN11'}_${languageCode.toUpperCase()}_WINSO`
        });
        writeTextFile(scriptPath, psScript, 'utf8-bom');

        await winDownloader.runEsdToIsoScript(scriptPath, (line) => {
          const m = line.match(/\[CONVERT\s+(\d+)\/5\]\s*(.*)/i);
          if (m) {
            activeWinDownload.percent = 68 + Math.round((Number(m[1]) / 5) * 30);
            activeWinDownload.message = m[2];
          } else if (line.includes('Exporting Edition')) {
            activeWinDownload.message = line;
          }
          broadcastWinDl({ running: true, status: 'converting', percent: activeWinDownload.percent, message: activeWinDownload.message, outputIso });
        });

        fs.rmSync(scriptPath, { force: true });
      }

      activeWinDownload.running = false;
      activeWinDownload.status = 'success';
      activeWinDownload.percent = 100;
      activeWinDownload.message = `Done! Official ISO created: ${outputIso}`;
      broadcastWinDl({ running: false, status: 'success', percent: 100, message: activeWinDownload.message, outputIso });
    } catch (err) {
      activeWinDownload.running = false;
      activeWinDownload.status = ac.signal.aborted ? 'cancelled' : 'error';
      activeWinDownload.message = err.message;
      broadcastWinDl({ running: false, status: activeWinDownload.status, percent: activeWinDownload.percent, message: err.message, outputIso });
    } finally {
      scheduleAutoExitIfEmpty();
    }
  })();

  res.json({ ok: true, outputIso });
});

app.post('/api/win-download/cancel', (_req, res) => {
  if (activeWinDownload.abortController) {
    try { activeWinDownload.abortController.abort(); } catch { /* ignore */ }
  }
  res.json({ ok: true });
});

// === VENTOY SHARED REPOSITORY (WINSO_Repo — Pre-cached Delta Updates) ===
app.get('/api/repo/status', (req, res) => {
  try {
    const dir = String(req.query.dir || '').trim() || DEFAULT_VENTOY_REPO_DIR;
    res.json(ventoyRepo.getRepoStatus(dir));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/repo/sync-updates', trackJob(async (req, res) => {
  try {
    const config = req.body?.config || {};
    const repoDir = String(req.body?.repoDir || config.ventoyRepo?.localRepoDir || '').trim() || DEFAULT_VENTOY_REPO_DIR;
    const smartProfiles = resolveSmartProfiles(config);
    const result = await ventoyRepo.syncRepoUpdates({ repoDir, config, smartProfiles });
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
}));

app.post('/api/repo/sync-to-usb', trackJob(async (req, res) => {
  try {
    const { repoDir, driveLetter, folderName = 'WINSO_Repo' } = req.body || {};
    const src = String(repoDir || '').trim() || DEFAULT_VENTOY_REPO_DIR;
    const result = await ventoyRepo.syncRepoToVentoyUsb({ repoDir: src, driveLetter, folderName });
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
}));

// === AUTO-EXIT LIFECYCLE WATCHDOG (closes server completely when user closes app window and no work is running) ===
const AUTO_EXIT_ON_CLOSE = process.env.WINSO_AUTO_EXIT === '1';
let openWindowClients = 0;
let autoExitTimer = null;

// Exiting takes PowerShell/DISM down with the server (launcher job object), so never do it mid-work.
// Every job calls scheduleAutoExitIfEmpty() again when it ends.
function canAutoExit() {
  return openWindowClients <= 0 && activeJobs === 0 && !activeBuild.running && !activeWinDownload.running;
}

function scheduleAutoExitIfEmpty() {
  if (!AUTO_EXIT_ON_CLOSE) return;
  if (autoExitTimer) clearTimeout(autoExitTimer);
  if (canAutoExit()) {
    autoExitTimer = setTimeout(() => {
      if (canAutoExit()) {
        console.log('[WINSO] App window closed -> shutting down server cleanly.');
        process.exit(0);
      }
    }, 2500);
  }
}

app.get('/api/lifecycle/stream', (req, res) => {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();

  openWindowClients++;
  if (autoExitTimer) {
    clearTimeout(autoExitTimer);
    autoExitTimer = null;
  }
  res.write('data: {"ok":true}\n\n');

  const keepAlive = setInterval(() => {
    try { res.write(': ping\n\n'); } catch { clearInterval(keepAlive); }
  }, 15000);

  req.on('close', () => {
    clearInterval(keepAlive);
    openWindowClients = Math.max(0, openWindowClients - 1);
    scheduleAutoExitIfEmpty();
  });
});

// === AUTO-SAVE LAST SESSION & PROFILES MANAGER ===
const LAST_SESSION_FILE = path.join(PROFILES_DIR, '_last-session.json');
const SETTINGS_META_FILE = path.join(PROFILES_DIR, '_meta.json');

function readSettingsMeta() {
  if (!fs.existsSync(SETTINGS_META_FILE)) return { defaultProfile: '', autoRestore: true };
  try {
    return JSON.parse(fs.readFileSync(SETTINGS_META_FILE, 'utf8'));
  } catch {
    return { defaultProfile: '', autoRestore: true };
  }
}

function writeSettingsMeta(meta) {
  fs.writeFileSync(SETTINGS_META_FILE, JSON.stringify(meta, null, 2), 'utf8');
}

app.get('/api/session/autosave', (_req, res) => {
  const meta = readSettingsMeta();
  let config = null;
  let source = 'none';
  let activeProfile = '';
  if (meta.defaultProfile) {
    const defCfg = loadProfileByName(meta.defaultProfile);
    if (defCfg) {
      config = defCfg;
      source = `default:${meta.defaultProfile}`;
      activeProfile = meta.defaultProfile;
    }
  }
  if (!config && meta.autoRestore !== false && fs.existsSync(LAST_SESSION_FILE)) {
    try {
      config = JSON.parse(fs.readFileSync(LAST_SESSION_FILE, 'utf8'));
      source = 'last-session';
      activeProfile = meta.lastProfile || '';
    } catch { /* ignore */ }
  }
  res.json({ config, source, activeProfile, meta });
});

app.post('/api/session/autosave', (req, res) => {
  try {
    const config = req.body?.config || req.body;
    if (!config || typeof config !== 'object') return res.status(400).json({ error: 'Invalid config' });
    fs.writeFileSync(LAST_SESSION_FILE, JSON.stringify(config, null, 2), 'utf8');
    if (req.body?.profileName !== undefined) {
      const cur = readSettingsMeta();
      writeSettingsMeta({ ...cur, lastProfile: String(req.body.profileName || '') });
    }
    res.json({ ok: true, savedAt: new Date().toISOString() });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.delete('/api/session/autosave', (_req, res) => {
  if (fs.existsSync(LAST_SESSION_FILE)) fs.rmSync(LAST_SESSION_FILE, { force: true });
  res.json({ ok: true });
});

app.post('/api/profiles/meta', (req, res) => {
  const cur = readSettingsMeta();
  const next = {
    defaultProfile: req.body?.defaultProfile !== undefined ? String(req.body.defaultProfile) : cur.defaultProfile,
    autoRestore: req.body?.autoRestore !== undefined ? Boolean(req.body.autoRestore) : cur.autoRestore
  };
  writeSettingsMeta(next);
  res.json({ ok: true, meta: next });
});

app.get('/api/profiles', (_req, res) => {
  const meta = readSettingsMeta();
  const files = fs.readdirSync(PROFILES_DIR).filter((f) => f.endsWith('.json') && !f.startsWith('_'));
  const list = files.map((f) => {
    const full = path.join(PROFILES_DIR, f);
    const stat = fs.statSync(full);
    const name = f.replace(/\.json$/i, '');
    let summary = '';
    try {
      const c = JSON.parse(fs.readFileSync(full, 'utf8'));
      const appxN = c.debloat?.appxPackages?.length || 0;
      const scoopN = c.scoop?.apps?.length || 0;
      const ghN = c.githubApps?.apps?.length || 0;
      const pinsN = c.taskbar?.pins?.length || 0;
      const parts = [`${appxN} Debloat`, `${scoopN} Scoop`];
      if (ghN) parts.push(`${ghN} GitHub/Craft`);
      if (c.winPulse?.enabled) parts.push('WinPulse');
      if (c.lowRam?.winRustEnabled) parts.push('WinRust');
      parts.push(`${pinsN} Pins`);
      summary = parts.join(' · ');
    } catch { /* ignore */ }
    return {
      name,
      updatedAt: stat.mtime.toISOString(),
      isDefault: meta.defaultProfile === name,
      summary
    };
  }).sort((a, b) => (b.isDefault ? 1 : 0) - (a.isDefault ? 1 : 0) || b.updatedAt.localeCompare(a.updatedAt));
  res.json({ profiles: list, meta });
});

app.get('/api/profiles/:name', (req, res) => {
  const safe = sanitizeProfileName(req.params.name);
  const fp = path.join(PROFILES_DIR, `${safe}.json`);
  if (!fs.existsSync(fp)) return res.status(404).json({ error: 'Profile not found' });
  res.json(JSON.parse(fs.readFileSync(fp, 'utf8')));
});

app.post('/api/profiles', (req, res) => {
  const { name, config } = req.body || {};
  const safe = sanitizeProfileName(name);
  if (!safe || safe.startsWith('_')) return res.status(400).json({ error: 'Enter a valid profile name.' });
  fs.writeFileSync(path.join(PROFILES_DIR, `${safe}.json`), JSON.stringify(config, null, 2), 'utf8');
  res.json({ ok: true, name: safe });
});

app.delete('/api/profiles/:name', (req, res) => {
  const safe = sanitizeProfileName(req.params.name);
  const fp = path.join(PROFILES_DIR, `${safe}.json`);
  if (fs.existsSync(fp)) fs.unlinkSync(fp);
  const meta = readSettingsMeta();
  if (meta.defaultProfile === safe) {
    meta.defaultProfile = '';
    writeSettingsMeta(meta);
  }
  res.json({ ok: true });
});

app.listen(PORT, '127.0.0.1', () => {
  console.log(`\n  WINSO Builder running at http://localhost:${PORT}\n`);
});
