import fs from 'fs';
import path from 'path';
import { Readable } from 'stream';
import { pipeline } from 'stream/promises';

const GH_HEADERS = {
  'User-Agent': 'WinForgeStudio/2.0',
  Accept: 'application/vnd.github+json'
};

export const CRAFT_APPS_CATALOG = [
  { repo: 'storytold/craft-launcher', name: 'Craft Launcher', category: 'Core Launcher', desc: 'Central launcher & updater for the entire Craft Apps suite (Rust)', recommended: true },
  { repo: 'storytold/wordcraft', name: 'WordCraft', category: 'Craft Office (Rust)', desc: 'Word processor (Microsoft Word alternative) in pure Rust', pack: 'office' },
  { repo: 'storytold/gridcraft', name: 'GridCraft', category: 'Craft Office (Rust)', desc: 'Spreadsheets (Microsoft Excel alternative) in pure Rust', pack: 'office' },
  { repo: 'storytold/deckcraft', name: 'DeckCraft', category: 'Craft Office (Rust)', desc: 'Presentations (PowerPoint alternative) in pure Rust', pack: 'office' },
  { repo: 'storytold/pdfcraft', name: 'PdfCraft', category: 'Craft Office (Rust)', desc: 'PDF reader & editor in pure Rust (minimal RAM usage)', pack: 'office' },
  { repo: 'storytold/photocraft', name: 'PhotoCraft', category: 'Creative & Design (Rust)', desc: 'Image editor (Photoshop alternative) in pure Rust', pack: 'creative' },
  { repo: 'storytold/lightcraft', name: 'LightCraft', category: 'Creative & Design (Rust)', desc: 'Non-destructive photo editor (Lightroom alternative) in pure Rust', pack: 'creative' },
  { repo: 'storytold/vectorcraft', name: 'VectorCraft', category: 'Creative & Design (Rust)', desc: 'Vector graphics editor (Illustrator alternative) in pure Rust', pack: 'creative' },
  { repo: 'storytold/designcraft', name: 'DesignCraft', category: 'Creative & Design (Rust)', desc: 'Page layout & publishing (InDesign alternative) in pure Rust', pack: 'creative' },
  { repo: 'storytold/figcraft', name: 'FigCraft', category: 'Creative & Design (Rust)', desc: 'UI/UX design & prototyping (Figma alternative) in pure Rust', pack: 'creative' },
  { repo: 'storytold/filmcraft', name: 'FilmCraft', category: 'Video & Audio (Rust)', desc: 'Non-linear video editor in pure Rust', pack: 'media' },
  { repo: 'storytold/effectcraft', name: 'EffectCraft', category: 'Video & Audio (Rust)', desc: 'Motion graphics & compositing (After Effects alternative) in pure Rust', pack: 'media' },
  { repo: 'storytold/anicraft', name: 'AniCraft', category: 'Video & Audio (Rust)', desc: '2D Animation editor in pure Rust', pack: 'media' },
  { repo: 'storytold/soundcraft', name: 'SoundCraft', category: 'Video & Audio (Rust)', desc: 'Digital Audio Workstation (DAW) in pure Rust', pack: 'media' },
  { repo: 'storytold/loopcraft', name: 'LoopCraft', category: 'Video & Audio (Rust)', desc: 'Music production & beat maker in pure Rust', pack: 'media' },
  { repo: 'storytold/cadcraft', name: 'CADCraft', category: 'Engineering & Tools (Rust)', desc: 'CAD drafting & 2D/3D design in pure Rust', pack: 'tools' },
  { repo: 'storytold/fontcraft', name: 'FontCraft', category: 'Engineering & Tools (Rust)', desc: 'Font manager in pure Rust', pack: 'tools' },
  { repo: 'storytold/boxcraft', name: 'BoxCraft', category: 'Engineering & Tools (Rust)', desc: 'Virtual machine manager in pure Rust', pack: 'tools' }
];

export const RUST_REPLACEMENTS_CATALOG = [
  {
    id: 'oculante',
    name: 'Oculante (Rust Image Viewer)',
    replaces: 'Windows Photos (Heavy UWP)',
    source: 'scoop',
    bucket: 'extras',
    pkg: 'oculante',
    manifestUrl: 'https://raw.githubusercontent.com/ScoopInstaller/Extras/master/bucket/oculante.json',
    ramNote: '~15 MB RAM'
  },
  {
    id: 'alacritty',
    name: 'Alacritty (Rust GPU Terminal)',
    replaces: 'Windows Terminal',
    source: 'scoop',
    bucket: 'extras',
    pkg: 'alacritty',
    manifestUrl: 'https://raw.githubusercontent.com/ScoopInstaller/Extras/master/bucket/alacritty.json',
    ramNote: '~15 MB RAM'
  },
  {
    id: 'zed',
    name: 'Zed Editor (Rust Code Editor)',
    replaces: 'VS Code (Electron ~500MB+ RAM)',
    source: 'scoop',
    bucket: 'extras',
    pkg: 'zed',
    manifestUrl: 'https://raw.githubusercontent.com/ScoopInstaller/Extras/master/bucket/zed.json',
    ramNote: 'Native GPU Rust'
  },
  {
    id: 'lapce',
    name: 'Lapce (Ultra-Light Rust Editor)',
    replaces: 'VS Code / Heavy IDEs',
    source: 'scoop',
    bucket: 'extras',
    pkg: 'lapce',
    manifestUrl: 'https://raw.githubusercontent.com/ScoopInstaller/Extras/master/bucket/lapce.json',
    ramNote: '~40 MB RAM'
  },
  {
    id: 'rustdesk',
    name: 'RustDesk (Rust Remote Desktop)',
    replaces: 'TeamViewer / AnyDesk',
    source: 'scoop',
    bucket: 'extras',
    pkg: 'rustdesk',
    manifestUrl: 'https://raw.githubusercontent.com/ScoopInstaller/Extras/master/bucket/rustdesk.json',
    ramNote: 'Native Rust'
  },
  {
    id: 'pdfcraft',
    name: 'PdfCraft (Craft Rust PDF)',
    replaces: 'Adobe Acrobat / Edge PDF',
    source: 'github',
    repo: 'storytold/pdfcraft',
    ramNote: 'Pure Rust'
  },
  {
    id: 'sumatrapdf',
    name: 'SumatraPDF (Ultra-Light PDF)',
    replaces: 'Adobe Acrobat',
    source: 'scoop',
    bucket: 'extras',
    pkg: 'sumatrapdf',
    manifestUrl: 'https://raw.githubusercontent.com/ScoopInstaller/Extras/master/bucket/sumatrapdf.json',
    ramNote: '~10 MB RAM'
  },
  {
    id: 'yazi',
    name: 'Yazi (Rust File Manager)',
    replaces: 'Heavy File Managers',
    source: 'scoop',
    bucket: 'main',
    pkg: 'yazi',
    manifestUrl: 'https://raw.githubusercontent.com/ScoopInstaller/Main/master/bucket/yazi.json',
    ramNote: '~10 MB RAM'
  },
  {
    id: 'bottom',
    name: 'Bottom / btm (Rust System Monitor)',
    replaces: 'Task Manager CLI',
    source: 'scoop',
    bucket: 'main',
    pkg: 'bottom',
    manifestUrl: 'https://raw.githubusercontent.com/ScoopInstaller/Main/master/bucket/bottom.json',
    ramNote: '~8 MB RAM'
  },
  {
    id: 'ouch',
    name: 'Ouch (Rust Archive CLI)',
    replaces: 'Heavy Archivers',
    source: 'scoop',
    bucket: 'main',
    pkg: 'ouch',
    manifestUrl: 'https://raw.githubusercontent.com/ScoopInstaller/Main/master/bucket/ouch.json',
    ramNote: '~5 MB RAM'
  },
  {
    id: 'rust-cli-pack',
    name: 'Rust Core CLI Tools (ripgrep, fd, bat, eza, dust, procs)',
    replaces: 'Legacy grep/find/du/ps',
    source: 'scoop-multi',
    apps: [
      { name: 'ripgrep', bucket: 'main', manifestUrl: 'https://raw.githubusercontent.com/ScoopInstaller/Main/master/bucket/ripgrep.json' },
      { name: 'fd', bucket: 'main', manifestUrl: 'https://raw.githubusercontent.com/ScoopInstaller/Main/master/bucket/fd.json' },
      { name: 'bat', bucket: 'main', manifestUrl: 'https://raw.githubusercontent.com/ScoopInstaller/Main/master/bucket/bat.json' },
      { name: 'eza', bucket: 'main', manifestUrl: 'https://raw.githubusercontent.com/ScoopInstaller/Main/master/bucket/eza.json' },
      { name: 'dust', bucket: 'main', manifestUrl: 'https://raw.githubusercontent.com/ScoopInstaller/Main/master/bucket/dust.json' },
      { name: 'procs', bucket: 'main', manifestUrl: 'https://raw.githubusercontent.com/ScoopInstaller/Main/master/bucket/procs.json' }
    ],
    ramNote: 'Tiny CLI Rust'
  }
];

export function normalizeRepoInput(input = '') {
  const s = String(input).trim().replace(/\/+$/, '');
  const m = s.match(/github\.com\/([^/\s]+)\/([^/\s#?]+)/i);
  if (m) return `${m[1]}/${m[2].replace(/\.git$/i, '')}`;
  const simple = s.match(/^([a-zA-Z0-9_.-]+)\/([a-zA-Z0-9_.-]+)$/);
  if (simple) return `${simple[1]}/${simple[2]}`;
  return '';
}

function scoreWindowsAsset(name = '') {
  const low = name.toLowerCase();
  if (/\.(asc|sig|sha256|sha512|txt|md|json|zsync|blockmap|dmg|pkg|deb|rpm|appimage|flatpak|tar\.gz|tar\.xz|tar\.zst)$/i.test(low)) {
    return -100;
  }
  if (/(linux|macos|darwin|freebsd|android|ios|web-build|-web\.)/i.test(low)) return -80;
  if (/(arm64|aarch64|riscv|i386|32bit|win32|x86(?!_64|64))/i.test(low)) return -25;

  let score = 0;
  if (/(windows|win64|win-x64|win_x64|x86_64|amd64|x64)/i.test(low)) score += 40;
  if (low.endsWith('.msi')) score += 50;
  else if (low.endsWith('.exe')) score += 45;
  else if (low.endsWith('.zip')) score += 30;
  else if (low.endsWith('.7z')) score += 20;
  else return -50;

  if (/(setup|installer)/i.test(low)) score += 10;
  if (/portable/i.test(low)) score += 5;
  return score;
}

export async function searchGitHubRepos(query, top = 15) {
  const q = String(query || '').trim();
  if (!q) return [];
  const url = `https://api.github.com/search/repositories?q=${encodeURIComponent(q)}&sort=stars&order=desc&per_page=${Math.min(top, 25)}`;
  const res = await fetch(url, { headers: GH_HEADERS });
  if (!res.ok) {
    throw new Error(`GitHub Search API error (${res.status})`);
  }
  const json = await res.json();
  return (json.items || []).map((r) => ({
    repo: r.full_name,
    name: r.name,
    description: r.description || '',
    stars: r.stargazers_count || 0,
    language: r.language || '',
    homepage: r.homepage || r.html_url,
    htmlUrl: r.html_url
  }));
}

export async function resolveGitHubRelease(repoInput) {
  const repo = normalizeRepoInput(repoInput);
  if (!repo) throw new Error('Enter a valid GitHub repository (e.g., owner/repo or URL).');

  let res = await fetch(`https://api.github.com/repos/${repo}/releases/latest`, { headers: GH_HEADERS });
  if (res.status === 404) {
    // Fallback to first release (e.g. prerelease-only repos)
    const listRes = await fetch(`https://api.github.com/repos/${repo}/releases?per_page=5`, { headers: GH_HEADERS });
    if (!listRes.ok) throw new Error(`No GitHub Releases found for ${repo}.`);
    const releases = await listRes.json();
    if (!Array.isArray(releases) || releases.length === 0) {
      throw new Error(`Repository ${repo} has no published Releases yet.`);
    }
    res = { ok: true, json: async () => releases[0] };
  } else if (!res.ok) {
    throw new Error(`GitHub API error (${res.status}) for ${repo}`);
  }

  const rel = await res.json();
  const assets = (rel.assets || [])
    .map((a) => ({
      name: a.name,
      url: a.browser_download_url,
      sizeMb: Math.round(((a.size || 0) / (1024 * 1024)) * 100) / 100,
      score: scoreWindowsAsset(a.name)
    }))
    .filter((a) => a.score > -40)
    .sort((a, b) => b.score - a.score);

  const best = assets[0] || null;
  let installType = 'exe-silent';
  let silentArgs = '/S';
  if (best) {
    const low = best.name.toLowerCase();
    if (low.endsWith('.msi')) {
      installType = 'msi';
      silentArgs = '/qn /norestart';
    } else if (low.endsWith('.zip')) {
      installType = 'portable-zip';
      silentArgs = '';
    } else if (low.endsWith('.exe') && !/(setup|install)/i.test(low)) {
      installType = 'portable-exe';
      silentArgs = '';
    }
  }

  return {
    repo,
    name: repo.split('/')[1],
    tag: rel.tag_name || '',
    publishedAt: rel.published_at || '',
    htmlUrl: rel.html_url || `https://github.com/${repo}/releases`,
    bestAsset: best,
    assets,
    installType,
    silentArgs
  };
}

export async function downloadGitHubAsset(app, cacheDir) {
  fs.mkdirSync(cacheDir, { recursive: true });
  let assetName = app.assetName;
  let assetUrl = app.assetUrl;
  let tag = app.tag || 'latest';

  if (!assetUrl && app.repo) {
    const resolved = await resolveGitHubRelease(app.repo);
    if (!resolved.bestAsset) throw new Error(`No Windows asset found for ${app.repo}`);
    assetName = resolved.bestAsset.name;
    assetUrl = resolved.bestAsset.url;
    tag = resolved.tag || 'latest';
  }
  if (!assetUrl) throw new Error(`Missing download URL for ${app.name || app.repo}`);

  const safeRepo = (app.repo || app.name || 'app').replace(/[^a-zA-Z0-9_-]/g, '_');
  const fileName = `${safeRepo}__${assetName}`;
  const destPath = path.join(cacheDir, fileName);

  if (fs.existsSync(destPath) && fs.statSync(destPath).size > 0) {
    const sz = fs.statSync(destPath).size;
    return {
      repo: app.repo,
      name: app.name,
      tag,
      fileName,
      sizeMb: Math.round((sz / (1024 * 1024)) * 100) / 100,
      fromCache: true
    };
  }

  const tmp = destPath + '.part';
  const res = await fetch(assetUrl, { redirect: 'follow', headers: { 'User-Agent': 'WinForgeStudio/2.0' } });
  if (!res.ok) throw new Error(`HTTP ${res.status} downloading ${assetUrl}`);
  await pipeline(Readable.fromWeb(res.body), fs.createWriteStream(tmp));
  fs.renameSync(tmp, destPath);
  const sz = fs.statSync(destPath).size;

  return {
    repo: app.repo,
    name: app.name,
    tag,
    fileName,
    sizeMb: Math.round((sz / (1024 * 1024)) * 100) / 100,
    fromCache: false
  };
}

export function getGitHubCacheSummary(cacheDir) {
  if (!fs.existsSync(cacheDir)) return { files: [], totalMb: 0 };
  const entries = fs.readdirSync(cacheDir).filter((f) => !f.endsWith('.part'));
  let totalBytes = 0;
  const files = entries.map((f) => {
    const sz = fs.statSync(path.join(cacheDir, f)).size;
    totalBytes += sz;
    return { fileName: f, sizeMb: Math.round((sz / (1024 * 1024)) * 100) / 100 };
  });
  return {
    files,
    totalMb: Math.round((totalBytes / (1024 * 1024)) * 100) / 100
  };
}
