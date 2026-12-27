import fs from 'fs';
import path from 'path';
import { execFile } from 'child_process';
import { promisify } from 'util';
import * as scoop from './scoop.js';
import * as githubApps from './github-apps.js';

const execFileAsync = promisify(execFile);

function ensureRepoDirs(repoDir) {
  const dirs = {
    root: repoDir,
    scoopCache: path.join(repoDir, 'ScoopCache'),
    githubApps: path.join(repoDir, 'GitHubApps'),
    installers: path.join(repoDir, 'Installers'),
    winPulse: path.join(repoDir, 'WinPulse'),
    office: path.join(repoDir, 'Office'),
    licenses: path.join(repoDir, 'Licenses')
  };
  for (const d of Object.values(dirs)) fs.mkdirSync(d, { recursive: true });
  return dirs;
}

function readManifest(repoDir) {
  const fp = path.join(repoDir, 'repo-manifest.json');
  if (!fs.existsSync(fp)) return { updatedAt: null, scoop: {}, github: {} };
  try {
    return JSON.parse(fs.readFileSync(fp, 'utf8'));
  } catch {
    return { updatedAt: null, scoop: {}, github: {} };
  }
}

function writeManifest(repoDir, manifest) {
  manifest.updatedAt = new Date().toISOString();
  fs.writeFileSync(path.join(repoDir, 'repo-manifest.json'), JSON.stringify(manifest, null, 2), 'utf8');
}

function dirSizeMb(dirPath) {
  if (!fs.existsSync(dirPath)) return 0;
  let total = 0;
  const walk = (d) => {
    for (const ent of fs.readdirSync(d, { withFileTypes: true })) {
      const full = path.join(d, ent.name);
      if (ent.isDirectory()) walk(full);
      else if (ent.isFile() && !ent.name.endsWith('.part')) total += fs.statSync(full).size;
    }
  };
  walk(dirPath);
  return Math.round((total / (1024 * 1024)) * 100) / 100;
}

export function getRepoStatus(repoDir) {
  const dirs = ensureRepoDirs(repoDir);
  const manifest = readManifest(repoDir);
  return {
    repoDir,
    updatedAt: manifest.updatedAt,
    totalMb: dirSizeMb(repoDir),
    scoopCount: Object.keys(manifest.scoop || {}).length,
    githubCount: Object.keys(manifest.github || {}).length,
    scoopMb: dirSizeMb(dirs.scoopCache),
    githubMb: dirSizeMb(dirs.githubApps),
    installersMb: dirSizeMb(dirs.installers),
    winPulseReady: fs.existsSync(path.join(dirs.winPulse, 'WinPulse.exe')),
    manifest
  };
}

/**
 * Delta Sync: Checks online latest version for every selected app (Scoop, GitHub/Craft, WinRust, WinPulse, Installers).
 * Downloads ONLY apps that are missing or have a NEWER version, and deletes obsolete old files automatically!
 */
export async function syncRepoUpdates({ repoDir, config, smartProfiles }) {
  const dirs = ensureRepoDirs(repoDir);
  const manifest = readManifest(repoDir);
  manifest.scoop = manifest.scoop || {};
  manifest.github = manifest.github || {};

  const report = {
    downloaded: [],
    upToDate: [],
    errors: []
  };

  // 1. Gather union of Scoop apps (current config + Smart Universal low & high profiles + core 7zip/git + everything if enabled)
  const scoopMap = new Map();
  const addScoop = (a) => {
    if (a && a.name) scoopMap.set(a.name.toLowerCase(), a);
  };
  addScoop({ name: '7zip', bucket: 'main', manifestUrl: 'https://raw.githubusercontent.com/ScoopInstaller/Main/master/bucket/7zip.json' });
  addScoop({ name: 'git', bucket: 'main', manifestUrl: 'https://raw.githubusercontent.com/ScoopInstaller/Main/master/bucket/git.json' });
  for (const a of (config.scoop?.apps || [])) addScoop(a);
  for (const a of (smartProfiles?.lowProfileData?.scoop?.apps || [])) addScoop(a);
  for (const a of (smartProfiles?.highProfileData?.scoop?.apps || [])) addScoop(a);
  if (config.lowRam?.replaceSearchWithEverything) {
    addScoop({ name: 'everything', bucket: 'extras', manifestUrl: 'https://raw.githubusercontent.com/ScoopInstaller/Extras/master/bucket/everything.json' });
    addScoop({ name: 'everythingtoolbar', bucket: 'extras', manifestUrl: 'https://raw.githubusercontent.com/ScoopInstaller/Extras/master/bucket/everythingtoolbar.json' });
  }
  if (config.klite?.enabled && config.klite?.mode === 'mpchc-scoop') {
    addScoop({ name: 'mpc-hc-fork', bucket: 'extras', manifestUrl: 'https://raw.githubusercontent.com/ScoopInstaller/Extras/master/bucket/mpc-hc-fork.json' });
  }

  for (const appItem of scoopMap.values()) {
    const key = appItem.name.toLowerCase();
    try {
      const m = await scoop.fetchScoopManifest(appItem);
      const latestVer = m.version || '';
      const urls = scoop.extractManifestUrls(m);
      if (urls.length === 0) throw new Error('No 64-bit download URL');

      const expectedFiles = urls.map((u) => scoop.computeScoopCacheFilename(appItem.name, latestVer, u));
      const allPresent = expectedFiles.every((f) => fs.existsSync(path.join(dirs.scoopCache, f)) && fs.statSync(path.join(dirs.scoopCache, f)).size > 0);

      if (allPresent && manifest.scoop[key]?.version === latestVer) {
        report.upToDate.push({ source: 'Scoop', name: appItem.name, version: latestVer });
        continue;
      }

      // Remove old cached files for this app before downloading new version
      for (const existing of fs.readdirSync(dirs.scoopCache)) {
        if (existing.toLowerCase().startsWith(`${key}#`) && !expectedFiles.includes(existing)) {
          fs.rmSync(path.join(dirs.scoopCache, existing), { force: true });
        }
      }

      let bytes = 0;
      for (let i = 0; i < urls.length; i++) {
        const dest = path.join(dirs.scoopCache, expectedFiles[i]);
        if (!fs.existsSync(dest) || fs.statSync(dest).size === 0) {
          bytes += await scoop.downloadFileTo(urls[i], dest);
        } else {
          bytes += fs.statSync(dest).size;
        }
      }

      manifest.scoop[key] = {
        name: appItem.name,
        bucket: appItem.bucket || 'main',
        version: latestVer,
        files: expectedFiles,
        updatedAt: new Date().toISOString()
      };
      report.downloaded.push({
        source: 'Scoop',
        name: appItem.name,
        version: latestVer,
        sizeMb: Math.round((bytes / (1024 * 1024)) * 100) / 100
      });
    } catch (err) {
      report.errors.push({ source: 'Scoop', name: appItem.name, error: err.message });
    }
  }

  // 2. Gather union of GitHub/Craft Apps + WinRust
  const ghMap = new Map();
  const addGh = (g) => {
    if (g && g.repo) ghMap.set(g.repo.toLowerCase(), g);
  };
  for (const g of (config.githubApps?.apps || [])) addGh(g);
  for (const g of (smartProfiles?.lowProfileData?.githubApps?.apps || [])) addGh(g);
  for (const g of (smartProfiles?.highProfileData?.githubApps?.apps || [])) addGh(g);
  if (config.lowRam?.winRustEnabled || smartProfiles?.lowProfileData?.lowRam?.winRustEnabled) {
    addGh({ repo: 'HuhDept/WinRust', name: 'WinRust' });
  }

  for (const gItem of ghMap.values()) {
    const key = gItem.repo.toLowerCase();
    try {
      const rel = await githubApps.resolveGitHubRelease(gItem.repo);
      if (!rel.bestAsset) throw new Error('No Windows x64 asset in release');
      const safeRepo = gItem.repo.replace(/[^a-zA-Z0-9_-]/g, '_');
      const expectedFile = `${safeRepo}__${rel.bestAsset.name}`;
      const fullPath = path.join(dirs.githubApps, expectedFile);

      if (fs.existsSync(fullPath) && fs.statSync(fullPath).size > 0 && manifest.github[key]?.tag === rel.tag) {
        report.upToDate.push({ source: 'GitHub', name: gItem.name || rel.name, version: rel.tag });
        continue;
      }

      // Remove obsolete version file for this repo
      for (const existing of fs.readdirSync(dirs.githubApps)) {
        if (existing.toLowerCase().startsWith(`${safeRepo.toLowerCase()}__`) && existing !== expectedFile) {
          fs.rmSync(path.join(dirs.githubApps, existing), { force: true });
        }
      }

      const r = await githubApps.downloadGitHubAsset(
        { repo: gItem.repo, name: gItem.name || rel.name, tag: rel.tag, assetName: rel.bestAsset.name, assetUrl: rel.bestAsset.url },
        dirs.githubApps
      );
      manifest.github[key] = {
        repo: gItem.repo,
        name: gItem.name || rel.name,
        tag: rel.tag,
        fileName: r.fileName,
        updatedAt: new Date().toISOString()
      };
      report.downloaded.push({ source: 'GitHub', name: gItem.name || rel.name, version: rel.tag, sizeMb: r.sizeMb });
    } catch (err) {
      report.errors.push({ source: 'GitHub', name: gItem.name || gItem.repo, error: err.message });
    }
  }

  // 3. Copy local Offline Installers, WinPulse, WinRAR key, and K-Lite offline exe (only if newer/different size!)
  const copyIfChanged = (srcFile, dstDir, label) => {
    if (!srcFile || !fs.existsSync(srcFile)) return;
    const dstFile = path.join(dstDir, path.basename(srcFile));
    const srcStat = fs.statSync(srcFile);
    if (fs.existsSync(dstFile)) {
      const dstStat = fs.statSync(dstFile);
      if (dstStat.size === srcStat.size && Math.abs(dstStat.mtimeMs - srcStat.mtimeMs) < 2000) {
        report.upToDate.push({ source: 'Local', name: label, version: 'local' });
        return;
      }
    }
    fs.copyFileSync(srcFile, dstFile);
    report.downloaded.push({ source: 'Local', name: label, version: 'synced', sizeMb: Math.round((srcStat.size / (1024 * 1024)) * 100) / 100 });
  };

  for (const inst of (config.installers || [])) {
    if (inst?.path) copyIfChanged(inst.path, dirs.installers, inst.name || path.basename(inst.path));
  }
  if (config.klite?.enabled && config.klite?.mode === 'offline' && config.klite?.offlineExePath) {
    copyIfChanged(config.klite.offlineExePath, dirs.installers, 'K-Lite Codec Pack');
  }
  if (config.winrar?.keyPath) {
    const keyDst = path.join(dirs.licenses, 'rarreg.key');
    if (fs.existsSync(config.winrar.keyPath)) {
      fs.copyFileSync(config.winrar.keyPath, keyDst);
      report.upToDate.push({ source: 'License', name: 'WinRAR rarreg.key', version: 'ready' });
    }
  }
  if (config.winPulse?.enabled && config.winPulse?.sourceDir && fs.existsSync(path.join(config.winPulse.sourceDir, 'WinPulse.exe'))) {
    await execFileAsync('robocopy.exe', [config.winPulse.sourceDir, dirs.winPulse, '/MIR', '/R:1', '/W:1', '/NP', '/NDL', '/NFL'], { windowsHide: true }).catch(() => {});
    report.downloaded.push({ source: 'Local', name: 'WinPulse', version: 'synced', sizeMb: dirSizeMb(dirs.winPulse) });
  }

  writeManifest(repoDir, manifest);
  return {
    ok: report.errors.length === 0,
    report,
    status: getRepoStatus(repoDir)
  };
}

/**
 * Delta-sync local WINSO_Repo folder directly to a Ventoy USB drive using robocopy /MIR (copies ONLY new/updated files!)
 */
export async function syncRepoToVentoyUsb({ repoDir, driveLetter, folderName = 'WINSO_Repo' }) {
  const cleanLetter = String(driveLetter || '').replace(/[^A-Za-z]/g, '').toUpperCase();
  if (!cleanLetter || cleanLetter === 'C') {
    throw new Error('Select a valid USB / Ventoy drive letter.');
  }
  const safeFolder = String(folderName || 'WINSO_Repo').replace(/[^a-zA-Z0-9_-]/g, '') || 'WINSO_Repo';
  const destDir = `${cleanLetter}:\\${safeFolder}`;

  // Safety check: confirm target drive is truly a USB disk!
  const psCheck = `
    $part = Get-Partition -DriveLetter '${cleanLetter}' -ErrorAction Stop
    $disk = Get-Disk -Number $part.DiskNumber -ErrorAction Stop
    if ($disk.BusType -ne 'USB') { throw "Safety block: ${cleanLetter}: is NOT a USB disk!" }
    Write-Output "USB_VERIFIED"
  `;
  const encoded = Buffer.from(psCheck, 'utf16le').toString('base64');
  await execFileAsync('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', encoded], { windowsHide: true, timeout: 15000 });

  fs.mkdirSync(destDir, { recursive: true });
  // Robocopy exit codes 0..7 are SUCCESS (1 = copied files, 0 = nothing changed!)
  let exitCode = 0;
  try {
    await execFileAsync('robocopy.exe', [repoDir, destDir, '/MIR', '/XO', '/R:2', '/W:2', '/NP', '/NDL', '/NFL'], { windowsHide: true, timeout: 600000 });
  } catch (err) {
    exitCode = err.code ?? 8;
    if (exitCode >= 8) throw new Error(`Robocopy USB sync failed with code ${exitCode}`);
  }

  return {
    ok: true,
    destination: destDir,
    totalMb: dirSizeMb(destDir),
    changed: exitCode > 0
  };
}
