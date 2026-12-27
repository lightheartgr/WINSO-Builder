import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { Readable } from 'stream';
import { pipeline } from 'stream/promises';

const SCOOP_SEARCH_URL = 'https://scoopsearch.search.windows.net/indexes/apps/docs/search?api-version=2020-06-30';
const SCOOP_SEARCH_KEY = 'DC6D2BBE65FC7313F2C52BBD2B0286ED';

export const OFFICIAL_BUCKETS = {
  'https://github.com/ScoopInstaller/Main': 'main',
  'https://github.com/ScoopInstaller/Extras': 'extras',
  'https://github.com/ScoopInstaller/Versions': 'versions',
  'https://github.com/ScoopInstaller/Nonportable': 'nonportable',
  'https://github.com/ScoopInstaller/Java': 'java',
  'https://github.com/ScoopInstaller/PHP': 'php',
  'https://github.com/ScoopInstaller/Nirsoft': 'nirsoft',
  'https://github.com/ScoopInstaller/Sysinternals': 'sysinternals',
  'https://github.com/matthewjberger/scoop-nerd-fonts': 'nerd-fonts',
  'https://github.com/Calinou/scoop-games': 'games'
};

export const POPULAR_SCOOP_APPS = [
  { name: 'googlechrome', label: 'Google Chrome', bucket: 'extras' },
  { name: 'firefox', label: 'Mozilla Firefox', bucket: 'extras' },
  { name: 'brave', label: 'Brave Browser', bucket: 'extras' },
  { name: 'vlc', label: 'VLC Media Player', bucket: 'extras' },
  { name: '7zip', label: '7-Zip', bucket: 'main' },
  { name: 'notepadplusplus', label: 'Notepad++', bucket: 'extras' },
  { name: 'vscode', label: 'VS Code', bucket: 'extras' },
  { name: 'git', label: 'Git', bucket: 'main' },
  { name: 'python', label: 'Python', bucket: 'main' },
  { name: 'sumatrapdf', label: 'SumatraPDF', bucket: 'extras' },
  { name: 'qbittorrent', label: 'qBittorrent', bucket: 'extras' },
  { name: 'everything', label: 'Everything Search', bucket: 'extras' },
  { name: 'powertoys', label: 'PowerToys', bucket: 'extras' },
  { name: 'obs-studio', label: 'OBS Studio', bucket: 'extras' },
  { name: 'libreoffice', label: 'LibreOffice', bucket: 'extras' },
  { name: 'discord', label: 'Discord', bucket: 'extras' },
  { name: 'telegram', label: 'Telegram', bucket: 'extras' },
  { name: 'anydesk', label: 'AnyDesk', bucket: 'extras' },
  { name: 'sharex', label: 'ShareX', bucket: 'extras' },
  { name: 'rufus', label: 'Rufus', bucket: 'extras' },
  { name: 'hwinfo', label: 'HWiNFO', bucket: 'extras' },
  { name: 'cpu-z', label: 'CPU-Z', bucket: 'extras' },
  { name: 'winrar', label: 'WinRAR', bucket: 'nonportable' }
];

function resolveBucketName(repoUrl = '') {
  const clean = repoUrl.replace(/\/+$/, '');
  for (const [k, v] of Object.entries(OFFICIAL_BUCKETS)) {
    if (k.toLowerCase() === clean.toLowerCase()) return { bucket: v, isKnown: true };
  }
  const seg = clean.split('/').pop() || 'custom';
  return {
    bucket: seg.toLowerCase().replace(/^scoop-/, '').replace(/[^a-z0-9_-]/g, ''),
    isKnown: false
  };
}

function buildRawManifestUrl(meta = {}) {
  const repo = (meta.Repository || '').replace(/\/+$/, '');
  const branch = meta.BranchName || 'master';
  const filePath = meta.FilePath || '';
  const ghMatch = repo.match(/^https?:\/\/github\.com\/([^/]+)\/([^/]+)$/i);
  if (ghMatch && filePath) {
    return `https://raw.githubusercontent.com/${ghMatch[1]}/${ghMatch[2]}/${branch}/${filePath}`;
  }
  return '';
}

export async function searchScoop(query, { officialOnly = true, bucket = '', top = 30 } = {}) {
  const q = String(query || '').trim();
  const filters = [];
  if (officialOnly) {
    filters.push('Metadata/OfficialRepositoryNumber eq 1');
  }
  if (bucket && bucket !== 'all') {
    const repoMatch = Object.entries(OFFICIAL_BUCKETS).find(([, b]) => b === bucket);
    if (repoMatch) {
      filters.push(`Metadata/Repository eq '${repoMatch[0]}'`);
    }
  }

  const body = {
    search: q || '*',
    top: Math.min(Number(top) || 30, 50),
    orderby: q ? 'search.score() desc, Metadata/OfficialRepositoryNumber desc, Metadata/RepositoryStars desc' : 'Metadata/OfficialRepositoryNumber desc, Metadata/RepositoryStars desc'
  };
  if (filters.length) body.filter = filters.join(' and ');

  const res = await fetch(SCOOP_SEARCH_URL, {
    method: 'POST',
    headers: {
      'api-key': SCOOP_SEARCH_KEY,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify(body)
  });

  if (!res.ok) {
    const txt = await res.text().catch(() => '');
    throw new Error(`Scoop Search API error (${res.status}): ${txt.slice(0, 200)}`);
  }

  const json = await res.json();
  const seen = new Set();
  const results = [];

  for (const item of json.value || []) {
    const meta = item.Metadata || {};
    const { bucket: bucketName, isKnown } = resolveBucketName(meta.Repository || '');
    const uniqueKey = `${bucketName}/${item.Name}`.toLowerCase();
    if (seen.has(uniqueKey)) continue;
    seen.add(uniqueKey);

    results.push({
      name: item.Name,
      version: item.Version || '',
      description: item.Description || '',
      homepage: item.Homepage || '',
      license: typeof item.License === 'string' ? item.License : (item.License?.identifier || ''),
      bucket: bucketName,
      repoUrl: meta.Repository || '',
      isOfficialBucket: Boolean(meta.OfficialRepository) && isKnown,
      stars: meta.RepositoryStars || 0,
      manifestUrl: buildRawManifestUrl(meta)
    });
  }

  return results;
}

export async function fetchScoopManifest(app) {
  let url = app.manifestUrl;
  if (!url && app.bucket && app.name) {
    const repoEntry = Object.entries(OFFICIAL_BUCKETS).find(([, b]) => b === app.bucket);
    if (repoEntry) {
      const ghMatch = repoEntry[0].match(/github\.com\/([^/]+)\/([^/]+)/i);
      if (ghMatch) {
        url = `https://raw.githubusercontent.com/${ghMatch[1]}/${ghMatch[2]}/master/bucket/${app.name}.json`;
      }
    }
  }
  if (!url) throw new Error(`Manifest URL not found for ${app.name}`);

  const res = await fetch(url);
  if (!res.ok) throw new Error(`Failed to fetch manifest (${res.status}) for ${app.name}`);
  return res.json();
}

/**
 * Exact Scoop cache filename algorithm (matching ScoopInstaller/Scoop lib/core.ps1 cache_path):
 *   $sha = SHA256(UTF8($url)).ToLower().Substring(0, 7)
 *   $ext = Path.GetExtension($url)
 *   filename = "$app#$version#$sha$ext"
 */
export function computeScoopCacheFilename(appName, version, url) {
  const sha = crypto.createHash('sha256').update(Buffer.from(url, 'utf8')).digest('hex').slice(0, 7);
  // Match .NET [System.IO.Path]::GetExtension($url) behavior safely for URLs
  const cleanForExt = url.split('?')[0];
  const lastSlash = Math.max(cleanForExt.lastIndexOf('/'), cleanForExt.lastIndexOf('\\'));
  const tail = cleanForExt.slice(lastSlash + 1);
  const dotIdx = tail.lastIndexOf('.');
  const ext = dotIdx > 0 ? tail.slice(dotIdx) : '';
  return `${appName}#${version}#${sha}${ext}`;
}

export function extractManifestUrls(manifest) {
  let urls = [];
  if (manifest.architecture?.['64bit']?.url) {
    urls = Array.isArray(manifest.architecture['64bit'].url)
      ? manifest.architecture['64bit'].url
      : [manifest.architecture['64bit'].url];
  } else if (manifest.url) {
    urls = Array.isArray(manifest.url) ? manifest.url : [manifest.url];
  }
  return urls.filter((u) => typeof u === 'string' && /^https?:\/\//i.test(u));
}

export async function downloadFileTo(url, destPath) {
  fs.mkdirSync(path.dirname(destPath), { recursive: true });
  const tmpPath = destPath + '.part';
  const fetchUrl = url.split('#')[0];

  const res = await fetch(fetchUrl, {
    redirect: 'follow',
    headers: { 'User-Agent': 'Scoop/1.0 (+http://scoop.sh/) WinForgeStudio/1.0' }
  });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} downloading ${fetchUrl}`);
  }

  const outStream = fs.createWriteStream(tmpPath);
  await pipeline(Readable.fromWeb(res.body), outStream);
  fs.renameSync(tmpPath, destPath);
  return fs.statSync(destPath).size;
}

export async function cacheScoopApp(app, cacheDir) {
  fs.mkdirSync(cacheDir, { recursive: true });
  const manifest = await fetchScoopManifest(app);
  const version = manifest.version || app.version;
  const urls = extractManifestUrls(manifest);

  if (urls.length === 0) {
    throw new Error(`Manifest for ${app.name} does not contain a 64-bit download URL.`);
  }

  const cachedFiles = [];
  let totalBytes = 0;

  for (const rawUrl of urls) {
    const fileName = computeScoopCacheFilename(app.name, version, rawUrl);
    const fullPath = path.join(cacheDir, fileName);
    if (fs.existsSync(fullPath) && fs.statSync(fullPath).size > 0) {
      const sz = fs.statSync(fullPath).size;
      totalBytes += sz;
      cachedFiles.push({ fileName, sizeBytes: sz, fromCache: true });
    } else {
      const sz = await downloadFileTo(rawUrl, fullPath);
      totalBytes += sz;
      cachedFiles.push({ fileName, sizeBytes: sz, fromCache: false });
    }
  }

  return {
    name: app.name,
    bucket: app.bucket,
    version,
    files: cachedFiles,
    totalMb: Math.round((totalBytes / (1024 * 1024)) * 100) / 100
  };
}

export function getCacheSummary(cacheDir) {
  if (!fs.existsSync(cacheDir)) return { files: [], totalMb: 0 };
  const entries = fs.readdirSync(cacheDir).filter((f) => !f.endsWith('.part'));
  let totalBytes = 0;
  const files = entries.map((f) => {
    const sz = fs.statSync(path.join(cacheDir, f)).size;
    totalBytes += sz;
    const [appName, version] = f.split('#');
    return { fileName: f, appName, version, sizeMb: Math.round((sz / (1024 * 1024)) * 100) / 100 };
  });
  return {
    files,
    totalMb: Math.round((totalBytes / (1024 * 1024)) * 100) / 100
  };
}
