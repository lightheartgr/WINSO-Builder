const TAB_META = {
  iso: ['01. Source ISO & Windows Edition', 'Select an official Windows 10/11 ISO, inspect its editions, and configure output settings.'],
  debloat: ['02. Debloat & Windows Features', 'Remove unwanted Appx packages, OneDrive, Copilot, Recall, Widgets, and capabilities offline.'],
  apps: ['03. Scoop Store, K-Lite, WinRAR, Office & Drivers', 'Search Scoop apps (with auto-updates), add K-Lite + MPC-HC, WinRAR rarreg.key, offline installers, Office & drivers.'],
  github: ['04. Craft Apps Suite & GitHub Releases Store', 'Select pure-Rust apps from the Craft Apps suite or any Windows release from GitHub.'],
  lowram: ['05. Low-RAM Systems & Rust Mode', 'Optimizations for 4GB-8GB RAM PCs, official WinRust integration, and pure-Rust app replacements.'],
  defaults: ['06. Default Applications', 'Set default Web Browser, PDF viewer, Media player (MPC-HC/VLC), Image viewer, Text editor, and Archiver.'],
  taskbar: ['07. Taskbar & Pinned Apps', 'Customize taskbar appearance and pin your favorite apps for Windows 10 & 11.'],
  activation: ['08. Windows & Office Activation', 'Configure official activation via OEM BIOS Key (OA3x), Retail/MAK Product Keys, or Enterprise KMS Server.'],
  tweaks: ['09. Unattend, Wi-Fi, Disk Partitioning, Tweaks & DNS', 'Windows 11 bypass, disk partitioning (Interactive/GPT/MBR), Wi-Fi auto-connect, local account, Dark Mode, DNS & scripts.'],
  build: ['10. Preview, Build, Multi-ISO Batch & USB', 'Inspect generated scripts, build one or multiple ISOs (Batch), and write to Ventoy or bootable USB.']
};

let CATALOG = null;
let SYSTEM_INFO = null;
let PREVIEW_FILES = {};
let ACTIVE_PREVIEW_KEY = 'autounattend.xml';

// Dynamic array state
let stateScoopApps = [];
let scoopCacheMap = new Map();
let scoopLastResults = [];
let stateGithubApps = [];
let ghCatalog = { craftApps: [], rustReplacements: [] };
let ghCacheFiles = new Set();
let stateInstallers = [];
let stateDrivers = [];
let stateExtraCopies = [];
let stateCustomAssoc = [];
let stateTaskbarPins = [
  { name: 'File Explorer', type: 'desktop', target: '%APPDATA%\\Microsoft\\Windows\\Start Menu\\Programs\\File Explorer.lnk' }
];
let stateCustomRegs = [];
let stateWifiXmlFiles = [];

const $ = (id) => document.getElementById(id);

function toast(msg, type = 'info') {
  const c = $('toastContainer');
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  el.textContent = msg;
  c.appendChild(el);
  setTimeout(() => el.remove(), 4200);
}

// Work that would be easy to lose track of if the window closed by accident
const LONG_JOB_URLS = /^\/api\/(usb\/(ventoy-copy|create-bootable)|repo\/sync-|(scoop|github)\/download|system\/export-drivers)/;
const busy = { build: false, winDownload: false, jobs: 0 };

async function api(url, opts = {}) {
  const isLongJob = LONG_JOB_URLS.test(url);
  if (isLongJob) busy.jobs++;
  try {
    const res = await fetch(url, {
      headers: { 'Content-Type': 'application/json' },
      ...opts
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
    return data;
  } finally {
    if (isLongJob) busy.jobs--;
  }
}

// === BUILT-IN INSTANT DARK FILE & FOLDER PICKER ===
function parseFilterExts(filter = '') {
  if (!filter || filter.includes('*.*') && !filter.startsWith('ISO') && !filter.startsWith('Installers') && !filter.startsWith('EXE') && !filter.startsWith('WinRAR') && !filter.startsWith('Images') && !filter.startsWith('BIN') && !filter.startsWith('Registry') && !filter.startsWith('Batch')) {
    return '';
  }
  const firstSegment = String(filter).split('|')[1] || '';
  if (!firstSegment || firstSegment.includes('*.*')) return '';
  const exts = firstSegment
    .split(';')
    .map((s) => s.trim())
    .map((s) => {
      const idx = s.lastIndexOf('.');
      return idx >= 0 ? s.slice(idx).toLowerCase() : '';
    })
    .filter((e) => e && e !== '.*');
  return exts.join(',');
}

function formatBytes(b) {
  if (!b) return '';
  if (b >= 1024 ** 3) return `${(b / 1024 ** 3).toFixed(2)} GB`;
  if (b >= 1024 ** 2) return `${(b / 1024 ** 2).toFixed(1)} MB`;
  if (b >= 1024) return `${Math.round(b / 1024)} KB`;
  return `${b} B`;
}

let fsModalState = {
  mode: 'file',
  exts: '',
  currentPath: '',
  parentPath: '',
  selectedPath: '',
  resolve: null
};

async function loadFsDirectory(targetPath) {
  const listEl = $('fsList');
  listEl.innerHTML = '<div class="empty-state">Loading...</div>';
  try {
    const qs = new URLSearchParams({ path: targetPath || '' });
    if (fsModalState.mode !== 'folder' && fsModalState.exts) qs.set('exts', fsModalState.exts);
    const data = await api(`/api/fs/list?${qs.toString()}`);

    fsModalState.currentPath = data.currentPath || '';
    fsModalState.parentPath = data.parentPath || '';
    $('fsPathInput').value = fsModalState.currentPath || 'Drives (This PC)';

    if (Array.isArray(data.quickPaths) && data.quickPaths.length) {
      const qb = $('fsQuickBar');
      qb.innerHTML = data.quickPaths.map(
        (q) => `<button type="button" class="pin-preset-btn" data-qpath="${escapeAttr(q.path)}">${escapeAttr(q.label)}</button>`
      ).join('');
      qb.querySelectorAll('button').forEach((b) => {
        b.onclick = () => loadFsDirectory(b.dataset.qpath);
      });
    }

    if (fsModalState.mode === 'folder') {
      fsModalState.selectedPath = fsModalState.currentPath;
      $('fsSelectedPreview').textContent = fsModalState.selectedPath || 'Select folder';
    } else if (fsModalState.mode === 'save') {
      $('fsSelectedPreview').textContent = '';
    } else {
      fsModalState.selectedPath = '';
      $('fsSelectedPreview').textContent = 'Select file...';
    }

    listEl.innerHTML = '';
    const items = (data.items || []).filter((it) => fsModalState.mode !== 'folder' || it.isDir);
    if (items.length === 0) {
      listEl.innerHTML = '<div class="empty-state">Empty folder (or no matching files).</div>';
      return;
    }

    for (const it of items) {
      const row = document.createElement('div');
      row.className = 'fs-item';
      const icon = it.isDrive ? '&#128190;' : (it.isDir ? '&#128193;' : '&#128196;');
      row.innerHTML = `
        <div class="fs-item-name"><span>${icon}</span> <span>${escapeAttr(it.name)}</span></div>
        <div class="fs-item-size">${it.isDir ? (it.isDrive ? 'Drive' : 'Folder') : formatBytes(it.sizeBytes)}</div>
      `;
      row.onclick = () => {
        listEl.querySelectorAll('.fs-item').forEach((el) => el.classList.remove('selected'));
        row.classList.add('selected');
        if (it.isDir) {
          if (fsModalState.mode === 'folder') {
            fsModalState.selectedPath = it.path;
            $('fsSelectedPreview').textContent = it.path;
          }
        } else {
          fsModalState.selectedPath = it.path;
          if (fsModalState.mode === 'save') {
            $('fsSaveName').value = it.name;
          } else {
            $('fsSelectedPreview').textContent = it.path;
          }
        }
      };
      row.ondblclick = () => {
        if (it.isDir) {
          loadFsDirectory(it.path);
        } else if (fsModalState.mode === 'file') {
          closeFsModal(it.path);
        }
      };
      listEl.appendChild(row);
    }
  } catch (err) {
    listEl.innerHTML = `<div class="empty-state">Error: ${escapeAttr(err.message)}</div>`;
  }
}

function closeFsModal(resultPath) {
  $('fsModalBackdrop').classList.add('hidden');
  const cb = fsModalState.resolve;
  fsModalState.resolve = null;
  if (cb) cb(resultPath || '');
}

function initFsModalEvents() {
  $('fsModalClose').onclick = () => closeFsModal('');
  $('fsBtnCancel').onclick = () => closeFsModal('');
  $('fsBtnDrives').onclick = () => loadFsDirectory('');
  $('fsBtnUp').onclick = () => loadFsDirectory(fsModalState.parentPath);
  $('fsBtnGo').onclick = () => {
    const p = $('fsPathInput').value.trim();
    loadFsDirectory(p === 'Drives (This PC)' ? '' : p);
  };
  $('fsPathInput').onkeydown = (e) => { if (e.key === 'Enter') $('fsBtnGo').click(); };
  $('fsBtnNewFolder').onclick = async () => {
    if (!fsModalState.currentPath) return toast('Open a drive or folder first.', 'err');
    const name = prompt('New folder name:');
    if (!name || !name.trim()) return;
    const sep = fsModalState.currentPath.endsWith('\\') ? '' : '\\';
    const full = `${fsModalState.currentPath}${sep}${name.trim()}`;
    try {
      await api('/api/fs/mkdir', { method: 'POST', body: JSON.stringify({ path: full }) });
      await loadFsDirectory(fsModalState.currentPath);
    } catch (err) {
      toast(err.message, 'err');
    }
  };
  $('fsBtnConfirm').onclick = () => {
    if (fsModalState.mode === 'save') {
      if (!fsModalState.currentPath) return toast('Open a destination folder first.', 'err');
      const fn = $('fsSaveName').value.trim();
      if (!fn) return toast('Enter a file name.', 'err');
      const sep = fsModalState.currentPath.endsWith('\\') ? '' : '\\';
      closeFsModal(`${fsModalState.currentPath}${sep}${fn}`);
    } else if (fsModalState.mode === 'folder') {
      const chosen = fsModalState.selectedPath || fsModalState.currentPath;
      if (!chosen) return toast('Select a folder.', 'err');
      closeFsModal(chosen);
    } else {
      if (!fsModalState.selectedPath) return toast('Select a file first (or double-click it).', 'err');
      closeFsModal(fsModalState.selectedPath);
    }
  };
}

async function browseNative(options = {}) {
  try {
    const res = await api('/api/browse', { method: 'POST', body: JSON.stringify(options) });
    return res.path || '';
  } catch (err) {
    return await openBuiltInFsModal(options);
  }
}

function openBuiltInFsModal(options = {}) {
  return new Promise((resolve) => {
    fsModalState = {
      mode: options.mode || 'file',
      exts: parseFilterExts(options.filter || ''),
      currentPath: '',
      parentPath: '',
      selectedPath: '',
      resolve
    };
    $('fsModalTitle').textContent = options.title || (options.mode === 'folder' ? 'Select Folder' : 'Select File');
    const isSave = fsModalState.mode === 'save';
    $('fsSaveWrap').classList.toggle('hidden', !isSave);
    $('fsSelectedPreview').classList.toggle('hidden', isSave);
    if (isSave) $('fsSaveName').value = options.defaultName || 'Windows_Custom_WinForge.iso';
    $('fsBtnConfirm').textContent = isSave ? 'Save Here' : (fsModalState.mode === 'folder' ? 'Select Folder' : 'Select File');
    $('fsModalBackdrop').classList.remove('hidden');
    loadFsDirectory('');
  });
}

function guessSilentArgs(filePath) {
  const low = filePath.toLowerCase();
  if (low.endsWith('.msi')) return '/qn /norestart';
  if (/\.(ps1|bat|cmd)$/.test(low)) return '';
  if (!CATALOG) return '/S';
  for (const h of CATALOG.SILENT_INSTALLER_HINTS) {
    if (h.pattern !== 'msi' && low.includes(h.pattern)) return h.args;
  }
  return '/S';
}

const WIZARD_STEPS = [
  { id: 'iso', short: 'Source ISO & Edition' },
  { id: 'debloat', short: 'Debloat & Features' },
  { id: 'apps', short: 'Scoop, K-Lite, WinRAR & Apps' },
  { id: 'github', short: 'Craft Apps & GitHub Store' },
  { id: 'lowram', short: 'Low-RAM & Rust Mode' },
  { id: 'defaults', short: 'Default Apps' },
  { id: 'taskbar', short: 'Taskbar & Pins' },
  { id: 'activation', short: 'Activation (Win & Office)' },
  { id: 'tweaks', short: 'Unattend, Wi-Fi, Disk & DNS' },
  { id: 'build', short: 'Preview, Build & USB' }
];

let currentStepIndex = 0;
const visitedSteps = new Set([0]);

// === NAVIGATION & WIZARD ENGINE ===
function renderWizardChrome() {
  const total = WIZARD_STEPS.length;
  const stepNum = currentStepIndex + 1;
  const pct = Math.round((stepNum / total) * 100);

  if ($('wizardStepBadge')) {
    $('wizardStepBadge').textContent = `Step ${stepNum} of ${total} — ${WIZARD_STEPS[currentStepIndex].short}`;
  }
  if ($('wizardPercent')) $('wizardPercent').textContent = `${pct}%`;
  if ($('wizardProgressFill')) $('wizardProgressFill').style.width = `${pct}%`;

  // Live compact summary in top stepper
  const sumEl = $('wizardLiveSummary');
  if (sumEl) {
    const isoName = ($('isoSourcePath')?.value || '').split(/[\\/]/).pop() || 'No ISO selected yet';
    const appxN = document.querySelectorAll('.appx-check:checked').length;
    sumEl.textContent = `ISO: ${isoName}  •  Debloat: ${appxN} apps  •  Scoop: ${stateScoopApps.length}  •  GitHub/Craft: ${stateGithubApps.length}  •  Pins: ${stateTaskbarPins.length}`;
  }

  // Sidebar checkmarks for completed steps
  document.querySelectorAll('.nav-item').forEach((btn, idx) => {
    const isDone = visitedSteps.has(idx) && idx < currentStepIndex;
    btn.classList.toggle('completed', isDone);
    let chk = btn.querySelector('.nav-check');
    if (isDone && !chk) {
      chk = document.createElement('span');
      chk.className = 'nav-check';
      chk.textContent = '✓';
      btn.appendChild(chk);
    } else if (!isDone && chk) {
      chk.remove();
    }
  });

  // Footer Prev / Next buttons
  const prevBtn = $('btnWizPrev');
  const nextBtn = $('btnWizNext');
  if (prevBtn) {
    prevBtn.disabled = currentStepIndex === 0;
    prevBtn.innerHTML = currentStepIndex > 0
      ? `&larr; Previous: ${String(currentStepIndex).padStart(2, '0')}. ${escapeAttr(WIZARD_STEPS[currentStepIndex - 1].short)}`
      : '&larr; Previous';
  }
  if (nextBtn) {
    if (currentStepIndex < total - 1) {
      nextBtn.className = 'btn btn-primary';
      const nxt = WIZARD_STEPS[currentStepIndex + 1];
      nextBtn.innerHTML = `Next: ${String(currentStepIndex + 2).padStart(2, '0')}. ${escapeAttr(nxt.short)} &rarr;`;
    } else {
      nextBtn.className = 'btn btn-success';
      nextBtn.innerHTML = '&#9654; Build Custom ISO';
    }
  }

  // Wizard step dots
  const dots = $('wizardDots');
  if (dots) {
    dots.innerHTML = '';
    WIZARD_STEPS.forEach((st, idx) => {
      const b = document.createElement('button');
      b.type = 'button';
      const isActive = idx === currentStepIndex;
      const isDone = visitedSteps.has(idx) && idx < currentStepIndex;
      b.className = `wiz-dot ${isActive ? 'active' : (isDone ? 'done' : '')}`;
      b.title = `${String(idx + 1).padStart(2, '0')}. ${st.short}`;
      b.textContent = isDone ? '✓' : String(idx + 1);
      b.onclick = () => switchTab(st.id);
      dots.appendChild(b);
    });
  }
}

function renderWizardSummaryCard() {
  const grid = $('wizardSummaryGrid');
  if (!grid) return;
  const cfg = collectConfig();
  const isoFile = cfg.iso.sourcePath ? cfg.iso.sourcePath.split(/[\\/]/).pop() : 'Not selected!';
  const outFile = cfg.iso.outputPath ? cfg.iso.outputPath.split(/[\\/]/).pop() : '—';

  const tiles = [
    {
      tab: 'iso',
      k: '01. Source ISO & Smart Auto-Profile',
      v: cfg.smartUniversal?.enabled
        ? `Smart Universal (${cfg.smartUniversal.lowRamProfile || 'Low'} / ${cfg.smartUniversal.highSpecProfile || 'High'})`
        : isoFile,
      sub: `ISO: ${isoFile} · Index #${cfg.iso.editionIndex} · ${cfg.iso.compression === 'recovery' ? 'ESD' : 'WIM'} · Output: ${outFile}`
    },
    {
      tab: 'debloat',
      k: '02. Debloat & Features',
      v: `${cfg.debloat.appxPackages.length} Appx removed`,
      sub: `OneDrive: ${cfg.debloat.removeOneDrive ? 'Off' : 'On'} · Copilot: ${cfg.debloat.disableCopilot ? 'Off' : 'On'} · Features: ${cfg.features.enable.length}`
    },
    {
      tab: 'apps',
      k: '03. Scoop, WinPulse, K-Lite & Apps',
      v: `${cfg.scoop.apps.length} Scoop · WinPulse: ${cfg.winPulse?.enabled ? 'Yes' : 'No'} · ${cfg.installers.length} Offline`,
      sub: `K-Lite: ${cfg.klite.enabled ? 'Yes' : 'No'} · WinRAR Key: ${cfg.winrar.keyPath ? 'Yes' : 'No'} · Drivers: ${cfg.drivers.length}`
    },
    {
      tab: 'github',
      k: '04. Craft Apps & GitHub',
      v: `${cfg.githubApps.apps.length} selected GitHub/Craft apps`,
      sub: cfg.githubApps.apps.slice(0, 3).map((a) => a.name).join(', ') || 'None'
    },
    {
      tab: 'lowram',
      k: '05. Low-RAM & WinRust',
      v: cfg.lowRam.winRustEnabled
        ? `WinRust: Enabled (${cfg.lowRam.ramTriggerMode === 'auto' ? `≤ ${cfg.lowRam.ramThresholdGb}GB RAM` : 'Always'})`
        : 'Standard System',
      sub: `Brave RAM-Saver: ${cfg.lowRam.browserRamSaver ? 'Yes' : 'No'} · SvcHost Merge: ${cfg.lowRam.mergeSvcHost ? 'Yes' : 'No'}`
    },
    {
      tab: 'defaults',
      k: '06. Default Apps',
      v: `Browser: ${cfg.defaultApps.browser || 'Edge'} · Media: ${cfg.defaultApps.media || 'Default'}`,
      sub: `PDF: ${cfg.defaultApps.pdf || 'Edge'} · Archives: ${cfg.defaultApps.archives || 'Default'}`
    },
    {
      tab: 'taskbar',
      k: '07. Taskbar & Pins',
      v: `${cfg.taskbar.pins.length} pinned applications`,
      sub: `${cfg.taskbar.replaceExisting ? 'Replace default pins' : 'Append'} · ${cfg.taskbar.alignLeft ? 'Left' : 'Center'}`
    },
    {
      tab: 'activation',
      k: '08. Windows & Office Activation',
      v: `Windows: ${cfg.activation.windows.mode.toUpperCase()}`,
      sub: `Office: ${cfg.activation.office.mode.toUpperCase()}`
    },
    {
      tab: 'tweaks',
      k: '09. Unattend, Account, Wi-Fi & Disk',
      v: `Account: ${cfg.unattend.accountMode === 'ask-local' ? 'Local Account Prompt' : (cfg.unattend.accountMode === 'normal-oobe' ? 'Standard OOBE' : `Zero-Touch (${cfg.unattend.username || 'User'})`)}`,
      sub: `Disk: ${cfg.unattend.partitionMode} · Wi-Fi: ${cfg.wifi.enabled ? (cfg.wifi.ssid || 'XML') : 'No'} · DNS: ${cfg.tweaks.dnsProvider || 'DHCP'}`
    }
  ];

  grid.innerHTML = '';
  for (const t of tiles) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'wiz-sum-tile';
    btn.innerHTML = `
      <div class="sum-k">${escapeAttr(t.k)}</div>
      <div class="sum-v">${escapeAttr(t.v)}</div>
      <div class="sum-sub">${escapeAttr(t.sub)}</div>
    `;
    btn.onclick = () => switchTab(t.tab);
    grid.appendChild(btn);
  }
}

function switchTab(tabId) {
  const idx = WIZARD_STEPS.findIndex((s) => s.id === tabId);
  if (idx >= 0) {
    currentStepIndex = idx;
    visitedSteps.add(idx);
  }
  document.querySelectorAll('.nav-item').forEach((b) => b.classList.toggle('active', b.dataset.tab === tabId));
  document.querySelectorAll('.tab-panel').forEach((p) => p.classList.toggle('active', p.id === `tab-${tabId}`));
  const [title, desc] = TAB_META[tabId] || ['', ''];
  $('pageTitle').textContent = title;
  $('pageDesc').textContent = desc;

  const scroller = document.querySelector('.content-scroll');
  if (scroller) scroller.scrollTop = 0;

  renderWizardChrome();

  if (tabId === 'build') {
    renderWizardSummaryCard();
    refreshPreview();
    if (!$('usbIsoPath').value && $('isoOutputPath').value) $('usbIsoPath').value = $('isoOutputPath').value;
    refreshUsbDrivesUI();
  }
}

// === RENDER CATALOG SECTIONS ===
function renderCatalogUI() {
  // Appx list
  const appxBox = $('appxList');
  appxBox.innerHTML = '';
  for (const app of CATALOG.APPX_CATALOG) {
    const lbl = document.createElement('label');
    lbl.className = 'check-item';
    lbl.dataset.search = `${app.name} ${app.id} ${app.category}`.toLowerCase();
    const checked = app.presets.includes('balanced') ? 'checked' : '';
    lbl.innerHTML = `
      <input type="checkbox" class="appx-check" value="${app.id}" ${checked} />
      <div>
        <span>${app.name}</span>
        <small>${app.category} &middot; ${app.id}</small>
      </div>
    `;
    appxBox.appendChild(lbl);
  }

  // Capabilities list
  const capBox = $('capabilitiesList');
  capBox.innerHTML = '';
  for (const cap of CATALOG.CAPABILITIES_REMOVE_CATALOG) {
    const lbl = document.createElement('label');
    lbl.className = 'check-item';
    lbl.innerHTML = `<input type="checkbox" class="cap-check" value="${cap.id}" /> <span>${cap.name}</span>`;
    capBox.appendChild(lbl);
  }

  // Features Enable list
  const featBox = $('featuresEnableList');
  featBox.innerHTML = '';
  for (const f of CATALOG.FEATURES_ENABLE_CATALOG) {
    const lbl = document.createElement('label');
    lbl.className = 'check-item';
    lbl.innerHTML = `<input type="checkbox" class="feat-check" value="${f.id}" /> <span>${f.name}</span>`;
    featBox.appendChild(lbl);
  }

  // Default Apps grid
  const defGrid = $('defaultAppsGrid');
  defGrid.innerHTML = '';
  for (const [key, def] of Object.entries(CATALOG.DEFAULT_APPS_CATALOG)) {
    const row = document.createElement('div');
    row.className = 'form-row';
    const opts = def.options.map((o) => `<option value="${o.id}">${o.name}</option>`).join('');
    row.innerHTML = `
      <label>${def.label}</label>
      <select id="defApp_${key}" data-defcat="${key}">${opts}</select>
    `;
    defGrid.appendChild(row);
  }

  // Taskbar Pin Presets
  const pinBox = $('taskbarPresets');
  pinBox.innerHTML = '';
  for (const p of CATALOG.TASKBAR_PIN_PRESETS) {
    const btn = document.createElement('button');
    btn.className = 'pin-preset-btn';
    btn.type = 'button';
    btn.textContent = `+ ${p.name}`;
    btn.onclick = () => {
      if (stateTaskbarPins.some((x) => x.target === p.target)) {
        toast(`"${p.name}" is already in the taskbar pins list.`);
        return;
      }
      stateTaskbarPins.push({ name: p.name, type: p.type, target: p.target });
      renderTaskbarPins();
    };
    pinBox.appendChild(btn);
  }

  // Locales & Timezones
  const locSel = $('unUiLanguage');
  locSel.innerHTML = CATALOG.LOCALES.map((l) => `<option value="${l.id}">${l.label}</option>`).join('');
  const tzSel = $('unTimeZone');
  tzSel.innerHTML = CATALOG.TIMEZONES.map((t) => `<option value="${t.id}">${t.label}</option>`).join('');
}

function applyDebloatPreset(preset) {
  document.querySelectorAll('.appx-check').forEach((chk) => {
    const def = CATALOG.APPX_CATALOG.find((a) => a.id === chk.value);
    if (!def) return;
    chk.checked = preset !== 'none' && def.presets.includes(preset);
  });
  const enableSys = preset !== 'none';
  $('debRemoveOneDrive').checked = preset === 'balanced' || preset === 'aggressive';
  $('debDisableCopilot').checked = enableSys;
  $('debDisableRecall').checked = enableSys;
  $('debDisableWidgets').checked = preset === 'balanced' || preset === 'aggressive';
  $('debDisableConsumer').checked = enableSys;
  $('debDisableStartAds').checked = enableSys;
  $('debTelemetryTasks').checked = enableSys;
  $('debWin11AiUi').checked = preset === 'balanced' || preset === 'aggressive';
  $('debEdgeDebloat').checked = enableSys;
  $('debRemoveEdge').checked = preset === 'aggressive';
  $('debCleanContextMenu').checked = preset === 'balanced' || preset === 'aggressive';
  $('debDismResetBase').checked = preset === 'aggressive';
  $('debXboxNonGaming').checked = preset === 'balanced' || preset === 'aggressive';
  $('debExtraPrivacy').checked = enableSys;
  toast(`Applied preset: ${preset.toUpperCase()}`, 'ok');
}

// === SCOOP LIVE SEARCH & QUEUE ===
function updateScoopCacheMap(cacheSummary) {
  scoopCacheMap = new Map();
  for (const f of (cacheSummary?.files || [])) {
    const key = String(f.appName || '').toLowerCase();
    const prev = scoopCacheMap.get(key) || { sizeMb: 0, count: 0, version: f.version };
    scoopCacheMap.set(key, {
      sizeMb: Math.round((prev.sizeMb + (f.sizeMb || 0)) * 100) / 100,
      count: prev.count + 1,
      version: f.version || prev.version
    });
  }
  const badge = $('scoopCacheBadge');
  if (badge) {
    badge.textContent = `Cache: ${cacheSummary?.totalMb || 0} MB (${(cacheSummary?.files || []).length} files)`;
  }
}

function isScoopAppSelected(app) {
  return stateScoopApps.some(
    (x) => x.name.toLowerCase() === app.name.toLowerCase() && (x.bucket || '').toLowerCase() === (app.bucket || '').toLowerCase()
  );
}

function addScoopApp(app) {
  if (isScoopAppSelected(app)) {
    toast(`"${app.name}" is already selected.`);
    return;
  }
  stateScoopApps.push({
    name: app.name,
    version: app.version || '',
    bucket: app.bucket || 'main',
    repoUrl: app.repoUrl || '',
    isOfficialBucket: app.isOfficialBucket !== false,
    manifestUrl: app.manifestUrl || '',
    description: app.description || ''
  });
  renderScoopSelected();
  if (scoopLastResults.length) renderScoopResults(scoopLastResults);
  toast(`Added: ${app.bucket}/${app.name}`, 'ok');
}

function renderScoopResults(results) {
  scoopLastResults = results;
  const wrap = $('scoopResultsWrap');
  const grid = $('scoopResultsGrid');
  wrap.classList.remove('hidden');
  $('scoopResultsTitle').textContent = `Scoop Search Results (${results.length})`;
  grid.innerHTML = '';

  if (results.length === 0) {
    grid.innerHTML = '<div class="empty-state" style="grid-column:1/-1;">No applications found for this query. Try another keyword or uncheck "Official buckets only".</div>';
    return;
  }

  for (const app of results) {
    const added = isScoopAppSelected(app);
    const card = document.createElement('div');
    card.className = 'scoop-res-item';
    card.innerHTML = `
      <div>
        <div class="scoop-res-head">
          <div class="scoop-res-title">${escapeAttr(app.name)}</div>
          <span class="pill pill-muted">${escapeAttr(app.bucket)}</span>
        </div>
        <div class="scoop-res-meta">
          <span class="pill pill-ok">v${escapeAttr(app.version || '?')}</span>
          ${app.license ? `<span class="pill pill-muted">${escapeAttr(app.license)}</span>` : ''}
        </div>
        <div class="scoop-res-desc mt-12">${escapeAttr(app.description || 'No description')}</div>
      </div>
      <div class="scoop-res-foot">
        ${app.homepage ? `<a href="${escapeAttr(app.homepage)}" target="_blank" rel="noreferrer">Website &nearr;</a>` : '<span></span>'}
        <button class="btn btn-sm ${added ? 'btn-secondary' : 'btn-primary'}" type="button" ${added ? 'disabled' : ''}>
          ${added ? '&#10003; Selected' : '+ Add'}
        </button>
      </div>
    `;
    const btn = card.querySelector('button');
    if (!added) btn.onclick = () => addScoopApp(app);
    grid.appendChild(card);
  }
}

function renderScoopSelected() {
  const list = $('scoopSelectedList');
  const empty = $('scoopSelectedEmpty');
  $('scoopSelectedCount').textContent = String(stateScoopApps.length);
  list.innerHTML = '';
  empty.classList.toggle('hidden', stateScoopApps.length > 0);

  stateScoopApps.forEach((app, idx) => {
    const cached = scoopCacheMap.get(app.name.toLowerCase());
    const row = document.createElement('div');
    row.className = 'list-row scoop-sel-row';
    row.innerHTML = `
      <div>
        <strong>${escapeAttr(app.name)}</strong>
        <span class="pill pill-muted" style="margin-left:6px;">${escapeAttr(app.bucket || 'main')}</span>
        ${app.version ? `<span class="pill pill-muted" style="margin-left:4px;">v${escapeAttr(app.version)}</span>` : ''}
        ${app.description ? `<div style="font-size:11.5px;color:var(--text-muted);margin-top:2px;">${escapeAttr(app.description)}</div>` : ''}
      </div>
      <span class="pill ${cached ? 'pill-ok' : 'pill-warn'}">
        ${cached ? `Cached &#10003; (${cached.sizeMb} MB)` : 'Will download during Build / Cache'}
      </span>
      <button class="btn btn-ghost btn-sm" type="button" data-act="dl" title="Download to cache now">&#8681;</button>
      <button class="btn btn-danger btn-sm" type="button" data-act="del" title="Remove">&times;</button>
    `;
    row.querySelector('[data-act="dl"]').onclick = async (e) => {
      const b = e.currentTarget;
      b.disabled = true;
      b.textContent = '...';
      try {
        const res = await api('/api/scoop/download', {
          method: 'POST',
          body: JSON.stringify({ apps: [app], includePrereqs: false })
        });
        updateScoopCacheMap(res.cache);
        renderScoopSelected();
        const r0 = res.results?.[0];
        if (r0?.ok) toast(`Downloaded: ${app.name} (${r0.totalMb} MB)`, 'ok');
        else toast(`Download error for ${app.name}: ${r0?.error || 'unknown'}`, 'err');
      } catch (err) {
        toast(err.message, 'err');
      } finally {
        b.disabled = false;
        b.textContent = '⇩';
      }
    };
    row.querySelector('[data-act="del"]').onclick = () => {
      stateScoopApps.splice(idx, 1);
      renderScoopSelected();
      if (scoopLastResults.length) renderScoopResults(scoopLastResults);
    };
    list.appendChild(row);
  });
}

async function runScoopSearch() {
  const q = $('scoopSearchInput').value.trim();
  const bucket = $('scoopBucketFilter').value;
  const officialOnly = $('scoopOfficialOnly').checked;
  const btn = $('btnScoopSearch');
  btn.disabled = true;
  btn.textContent = 'Searching...';
  try {
    const qs = new URLSearchParams({ q, bucket, officialOnly: String(officialOnly), top: '30' });
    const data = await api(`/api/scoop/search?${qs.toString()}`);
    renderScoopResults(data.results || []);
  } catch (err) {
    toast(`Scoop Search error: ${err.message}`, 'err');
  } finally {
    btn.disabled = false;
    btn.textContent = 'Search';
  }
}

async function initScoopPanel() {
  try {
    const data = await api('/api/scoop/popular');
    updateScoopCacheMap(data.cache);
    const box = $('scoopPopularChips');
    box.innerHTML = '';
    for (const pop of data.popular || []) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'pin-preset-btn';
      btn.textContent = `+ ${pop.label}`;
      btn.onclick = async () => {
        btn.disabled = true;
        try {
          const qs = new URLSearchParams({ q: pop.name, bucket: pop.bucket, officialOnly: 'true', top: '10' });
          const res = await api(`/api/scoop/search?${qs.toString()}`);
          const exact = (res.results || []).find(
            (r) => r.name.toLowerCase() === pop.name.toLowerCase() && r.bucket.toLowerCase() === pop.bucket.toLowerCase()
          ) || (res.results || [])[0];
          if (exact) {
            addScoopApp(exact);
          } else {
            addScoopApp({
              name: pop.name,
              bucket: pop.bucket,
              isOfficialBucket: true,
              manifestUrl: `https://raw.githubusercontent.com/ScoopInstaller/${pop.bucket === 'main' ? 'Main' : pop.bucket === 'nonportable' ? 'Nonportable' : 'Extras'}/master/bucket/${pop.name}.json`
            });
          }
        } catch (err) {
          toast(err.message, 'err');
        } finally {
          btn.disabled = false;
        }
      };
      box.appendChild(btn);
    }
    renderScoopSelected();
  } catch { /* ignore offline start */ }
}

// === GITHUB RELEASES, CRAFT APPS & LOW-RAM RUST ===
function updateGhCacheBadge(cache) {
  ghCacheFiles = new Set((cache?.files || []).map((f) => f.fileName));
  const b = $('ghCacheBadge');
  if (b) b.textContent = `GitHub Cache: ${cache?.totalMb || 0} MB (${(cache?.files || []).length} files)`;
}

function addGitHubAppEntry(entry) {
  const exists = stateGithubApps.some((x) => (x.repo || '').toLowerCase() === (entry.repo || '').toLowerCase());
  if (exists) {
    toast(`"${entry.name || entry.repo}" is already in the GitHub Apps list.`);
    return;
  }
  stateGithubApps.push({
    repo: entry.repo || '',
    name: entry.name || (entry.repo || '').split('/').pop() || 'App',
    tag: entry.tag || '',
    assetName: entry.assetName || '',
    assetUrl: entry.assetUrl || '',
    installType: entry.installType || 'exe-silent',
    silentArgs: entry.silentArgs ?? '/S'
  });
  renderGitHubSelected();
  toast(`Added: ${entry.name || entry.repo}`, 'ok');
}

async function resolveAndAddGitHubRepo(repoStr, friendlyName = '') {
  try {
    const data = await api(`/api/github/release?repo=${encodeURIComponent(repoStr)}`);
    addGitHubAppEntry({
      repo: data.repo,
      name: friendlyName || data.name,
      tag: data.tag,
      assetName: data.bestAsset?.name || '',
      assetUrl: data.bestAsset?.url || '',
      installType: data.installType,
      silentArgs: data.silentArgs
    });
  } catch (err) {
    // Allow queueing repo even if GitHub rate-limited or no release yet (will resolve at build/FirstLogon)
    addGitHubAppEntry({
      repo: repoStr,
      name: friendlyName || repoStr.split('/').pop(),
      tag: 'latest',
      assetName: '',
      assetUrl: '',
      installType: 'msi',
      silentArgs: '/qn /norestart'
    });
    toast(`Added ${repoStr} (note: ${err.message})`, 'info');
  }
}

function renderGitHubSelected() {
  const list = $('ghSelectedList');
  const empty = $('ghSelectedEmpty');
  $('ghSelectedCount').textContent = String(stateGithubApps.length);
  list.innerHTML = '';
  empty.classList.toggle('hidden', stateGithubApps.length > 0);

  stateGithubApps.forEach((app, idx) => {
    const safeRepo = (app.repo || app.name || 'app').replace(/[^a-zA-Z0-9_-]/g, '_');
    const isCached = app.assetName && ghCacheFiles.has(`${safeRepo}__${app.assetName}`);
    const row = document.createElement('div');
    row.className = 'list-row gh-sel-row';
    row.innerHTML = `
      <div>
        <strong>${escapeAttr(app.name)}</strong>
        <span class="pill pill-muted" style="margin-left:6px;">${escapeAttr(app.repo)}</span>
        ${app.tag ? `<span class="pill pill-ok" style="margin-left:4px;">${escapeAttr(app.tag)}</span>` : ''}
        <div style="font-size:11.5px;color:var(--text-muted);margin-top:2px;">
          Asset: <code>${escapeAttr(app.assetName || 'auto-latest-windows-x64')}</code>
          ${isCached ? ' &middot; <span style="color:#4ade80;">Cached &#10003;</span>' : ''}
        </div>
      </div>
      <select data-field="installType">
        <option value="msi" ${app.installType === 'msi' ? 'selected' : ''}>MSI Silent</option>
        <option value="exe-silent" ${app.installType === 'exe-silent' ? 'selected' : ''}>EXE Silent</option>
        <option value="portable-zip" ${app.installType === 'portable-zip' ? 'selected' : ''}>Portable ZIP</option>
        <option value="portable-exe" ${app.installType === 'portable-exe' ? 'selected' : ''}>Portable EXE</option>
      </select>
      <input type="text" data-field="silentArgs" value="${escapeAttr(app.silentArgs || '')}" placeholder="Args (e.g. /S)" />
      <button class="btn btn-ghost btn-sm" type="button" data-act="dl" title="Download to cache now">&#8681;</button>
      <button class="btn btn-danger btn-sm" type="button" data-act="del">&times;</button>
    `;
    row.querySelector('[data-field="installType"]').onchange = (e) => { stateGithubApps[idx].installType = e.target.value; };
    row.querySelector('[data-field="silentArgs"]').oninput = (e) => { stateGithubApps[idx].silentArgs = e.target.value; };
    row.querySelector('[data-act="dl"]').onclick = async (e) => {
      const b = e.currentTarget;
      b.disabled = true; b.textContent = '...';
      try {
        const res = await api('/api/github/download', { method: 'POST', body: JSON.stringify({ apps: [app] }) });
        updateGhCacheBadge(res.cache);
        const r0 = res.results?.[0];
        if (r0?.ok) {
          if (r0.fileName && !app.assetName) app.assetName = r0.fileName.split('__').slice(1).join('__');
          toast(`Downloaded: ${app.name} (${r0.sizeMb} MB)`, 'ok');
        } else {
          toast(`Download error for ${app.name}: ${r0?.error || ''}`, 'err');
        }
        renderGitHubSelected();
      } catch (err) {
        toast(err.message, 'err');
      } finally {
        b.disabled = false; b.textContent = '⇩';
      }
    };
    row.querySelector('[data-act="del"]').onclick = () => {
      stateGithubApps.splice(idx, 1);
      renderGitHubSelected();
      renderCraftGridOnly();
    };
    list.appendChild(row);
  });
}

let craftActiveCategory = 'all';

function renderCraftGridOnly() {
  const craftGrid = $('craftAppsGrid');
  if (!craftGrid) return;
  craftGrid.innerHTML = '';
  const selectedRepos = new Set(stateGithubApps.map((x) => (x.repo || '').toLowerCase()));
  const items = (ghCatalog.craftApps || []).filter(
    (app) => craftActiveCategory === 'all' || app.category === craftActiveCategory
  );

  for (const app of items) {
    const isAdded = selectedRepos.has(app.repo.toLowerCase());
    const card = document.createElement('div');
    card.className = 'craft-item';
    if (isAdded) card.style.borderColor = '#22c55e';
    card.innerHTML = `
      <div>
        <div class="scoop-res-head">
          <strong>${escapeAttr(app.name)}</strong>
          <span class="pill ${isAdded ? 'pill-ok' : (app.recommended ? 'pill-ok' : 'pill-muted')}">${isAdded ? '&#10003; Selected' : escapeAttr(app.category)}</span>
        </div>
        <div class="meta-line mt-12">${escapeAttr(app.desc)}</div>
      </div>
      <div class="scoop-res-foot">
        <a href="https://github.com/${escapeAttr(app.repo)}" target="_blank" rel="noreferrer">${escapeAttr(app.repo)} &nearr;</a>
        <button class="btn btn-sm ${isAdded ? 'btn-danger' : 'btn-primary'}" type="button">
          ${isAdded ? 'Remove' : '+ Add'}
        </button>
      </div>
    `;
    const btn = card.querySelector('button');
    btn.onclick = async () => {
      if (isAdded) {
        stateGithubApps = stateGithubApps.filter((x) => (x.repo || '').toLowerCase() !== app.repo.toLowerCase());
        renderGitHubSelected();
        renderCraftGridOnly();
        return;
      }
      btn.disabled = true; btn.textContent = '...';
      await resolveAndAddGitHubRepo(app.repo, app.name);
      renderCraftGridOnly();
    };
    craftGrid.appendChild(card);
  }
}

function renderCraftAndRustCatalogs() {
  renderCraftGridOnly();

  const rustGrid = $('rustReplacementsGrid');
  rustGrid.innerHTML = '';
  for (const r of ghCatalog.rustReplacements || []) {
    const card = document.createElement('div');
    card.className = 'rust-item';
    card.innerHTML = `
      <div>
        <div class="scoop-res-head">
          <strong>${escapeAttr(r.name)}</strong>
          <span class="pill pill-ok">${escapeAttr(r.ramNote)}</span>
        </div>
        <div class="meta-line mt-12">Replaces: <strong>${escapeAttr(r.replaces)}</strong></div>
      </div>
      <div class="scoop-res-foot">
        <span class="pill pill-muted">${r.source === 'github' ? 'GitHub Release' : 'Scoop'}</span>
        <button class="btn btn-primary btn-sm" type="button">+ Add Replacement</button>
      </div>
    `;
    card.querySelector('button').onclick = async () => {
      if (r.source === 'scoop') {
        addScoopApp({
          name: r.pkg,
          bucket: r.bucket,
          isOfficialBucket: true,
          manifestUrl: r.manifestUrl,
          description: `${r.name} — replaces ${r.replaces}`
        });
        if (r.id === 'sumatrapdf') {
          const pdfSel = $('defApp_pdf');
          if (pdfSel) pdfSel.value = 'sumatra';
        }
      } else if (r.source === 'scoop-multi') {
        for (const a of r.apps) {
          addScoopApp({ name: a.name, bucket: a.bucket, isOfficialBucket: true, manifestUrl: a.manifestUrl, description: 'Rust Core CLI Tool' });
        }
      } else if (r.source === 'github') {
        await resolveAndAddGitHubRepo(r.repo, r.name);
        if (r.id === 'pdfcraft') {
          const pdfSel = $('defApp_pdf');
          if (pdfSel) pdfSel.value = 'pdfcraft';
        }
      }
    };
    rustGrid.appendChild(card);
  }
}

async function initGitHubAndCraftPanel() {
  try {
    ghCatalog = await api('/api/github/catalog');
    updateGhCacheBadge(ghCatalog.cache);
    renderCraftAndRustCatalogs();
    renderGitHubSelected();
  } catch { /* ignore */ }
}

function toggleKliteSection() {
  const on = $('kliteEnabled').checked;
  $('kliteFields').classList.toggle('disabled-section', !on);
  const mode = $('kliteMode').value;
  $('kliteEditionRow').classList.toggle('hidden', mode !== 'winget');
  $('kliteOfflineRow').classList.toggle('hidden', mode !== 'offline');
  if (on && $('kliteSetDefault').checked) {
    const mSel = $('defApp_media');
    if (mSel) mSel.value = 'mpchc';
  }
}

function toggleWinRustSection() {
  $('winRustFields').classList.toggle('disabled-section', !$('lrWinRustEnabled').checked);
}

function updateRamTriggerUI() {
  $('lrRamThresholdRow').classList.toggle('hidden', $('lrRamTriggerMode').value !== 'auto');
}

function toggleWifiSection() {
  $('wifiFields').classList.toggle('disabled-section', !$('wifiEnabled').checked);
}

function toggleSmartUniversalSection() {
  $('smartUniversalFields').classList.toggle('disabled-section', !$('smartUniversalEnabled').checked);
}

function toggleWinPulseSection() {
  $('winPulseFields').classList.toggle('disabled-section', !$('winPulseEnabled').checked);
}

function toggleIotCompatSection() {
  $('iotCompatFields').classList.toggle('disabled-section', !$('iotCompatEnabled').checked);
}

function updatePartitionUI() {
  const m = $('unPartitionMode').value;
  $('unCDriveGbRow').classList.toggle('hidden', m !== 'gpt-split');
  $('unPartitionWarn').classList.toggle('hidden', m === 'interactive');
}

function updateAccountModeUI() {
  const m = $('unAccountMode').value;
  $('unAutoLocalFields').classList.toggle('hidden', m !== 'auto-local');
  const msa = $('unBypassMSA');
  if (msa) {
    if (m === 'normal-oobe') { msa.checked = false; msa.disabled = true; }
    else { msa.disabled = false; }
  }
}

function renderWifiXmlList() {
  const el = $('wifiXmlList');
  if (!el) return;
  if (stateWifiXmlFiles.length === 0) {
    el.innerHTML = '';
    return;
  }
  el.innerHTML = 'Exported Wi-Fi XMLs: ' + stateWifiXmlFiles.map((f) => `<code>${escapeAttr(f.split(/[\\/]/).pop())}</code>`).join(' ');
}

async function refreshUsbDrivesUI() {
  const box = $('usbDrivesList');
  try {
    const { drives } = await api('/api/usb/list');
    if (!drives || drives.length === 0) {
      box.innerHTML = '<div class="empty-state">No USB drive detected. Plug in a USB / Ventoy drive and click "Scan USB".</div>';
      return;
    }
    box.innerHTML = '';
    for (const d of drives) {
      const row = document.createElement('div');
      row.className = 'list-row usb-row';
      row.innerHTML = `
        <div>
          <strong>Disk ${d.diskNumber} — ${escapeAttr(d.friendlyName)}</strong>
          ${d.isVentoy ? '<span class="pill pill-ok" style="margin-left:6px;">Ventoy Detected &#10003;</span>' : ''}
          <div style="font-size:11.5px;color:var(--text-muted);margin-top:2px;">
            ${d.sizeGb} GB &middot; ${d.driveLetter || '(no drive letter)'} ${d.volumeLabel ? `[${escapeAttr(d.volumeLabel)}]` : ''} &middot; Free: ${d.freeGb} GB
          </div>
        </div>
        <div class="btn-group">
          ${d.driveLetter ? `<button class="btn btn-primary btn-sm" type="button" data-act="ventoy">Copy ISO + SHA-256</button>` : ''}
          ${d.driveLetter ? `<button class="btn btn-secondary btn-sm" type="button" data-act="syncrepo">Sync WINSO_Repo</button>` : ''}
          <button class="btn btn-danger btn-sm" type="button" data-act="format">Bootable USB (Wipe)</button>
        </div>
      `;
      const vBtn = row.querySelector('[data-act="ventoy"]');
      if (vBtn) {
        vBtn.onclick = async () => {
          const isoPath = $('usbIsoPath').value.trim() || $('isoOutputPath').value.trim();
          if (!isoPath) return toast('Specify an ISO path first.', 'err');
          vBtn.disabled = true; vBtn.textContent = 'Copying & SHA-256...';
          try {
            const r = await api('/api/usb/ventoy-copy', {
              method: 'POST',
              body: JSON.stringify({ isoPath, driveLetter: d.driveLetter, subFolder: d.isVentoy ? 'ISOs' : '' })
            });
            toast(`Copied & verified (SHA-256 OK): ${r.destination}`, 'ok');
          } catch (err) {
            toast(err.message, 'err');
          } finally {
            vBtn.disabled = false; vBtn.textContent = 'Copy ISO + SHA-256';
          }
        };
      }
      const sBtn = row.querySelector('[data-act="syncrepo"]');
      if (sBtn) {
        sBtn.onclick = async () => {
          sBtn.disabled = true; sBtn.textContent = 'Syncing...';
          try {
            const r = await api('/api/repo/sync-to-usb', {
              method: 'POST',
              body: JSON.stringify({
                repoDir: $('ventoyRepoLocalDir').value.trim(),
                driveLetter: d.driveLetter,
                folderName: $('ventoyRepoUsbFolder').value.trim() || 'WINSO_Repo'
              })
            });
            toast(`Synced ${r.destination} (${r.totalMb} MB — ${r.changed ? 'copied changed files only!' : 'already up to date!'})`, 'ok');
          } catch (err) {
            toast(err.message, 'err');
          } finally {
            sBtn.disabled = false; sBtn.textContent = 'Sync WINSO_Repo';
          }
        };
      }
      const fBtn = row.querySelector('[data-act="format"]');
      fBtn.onclick = async () => {
        const isoPath = $('usbIsoPath').value.trim() || $('isoOutputPath').value.trim();
        if (!isoPath) return toast('Specify an ISO path first.', 'err');
        if (!confirm(`WARNING: ALL data on USB Disk ${d.diskNumber} (${d.friendlyName} - ${d.sizeGb} GB) will be ERASED to create a bootable UEFI/BIOS USB drive.\n\nContinue?`)) return;
        fBtn.disabled = true; fBtn.textContent = 'Creating USB...';
        try {
          const r = await api('/api/usb/create-bootable', {
            method: 'POST',
            body: JSON.stringify({ isoPath, diskNumber: d.diskNumber })
          });
          toast(`Bootable USB ready at ${r.driveLetter}${r.splitWim ? ' (with automatic .swm split for UEFI FAT32!)' : ''}!`, 'ok');
          refreshUsbDrivesUI();
        } catch (err) {
          toast(err.message, 'err');
        } finally {
          fBtn.disabled = false; fBtn.textContent = 'Bootable USB (Wipe)';
        }
      };
      box.appendChild(row);
    }
  } catch (err) {
    box.innerHTML = `<div class="empty-state">USB scan error: ${escapeAttr(err.message)}</div>`;
  }
}

// === DYNAMIC LIST RENDERERS ===
function renderInstallers() {
  const c = $('installersContainer');
  const empty = $('installersEmpty');
  c.innerHTML = '';
  empty.classList.toggle('hidden', stateInstallers.length > 0);

  stateInstallers.forEach((item, idx) => {
    const row = document.createElement('div');
    row.className = 'list-row installer-row';
    row.innerHTML = `
      <input type="text" placeholder="Name (e.g. Chrome)" value="${escapeAttr(item.name)}" data-field="name" />
      <input type="text" placeholder="Path to .exe / .msi" value="${escapeAttr(item.path)}" data-field="path" />
      <input type="text" placeholder="Silent args (e.g. /S)" value="${escapeAttr(item.args)}" data-field="args" />
      <select data-field="phase">
        <option value="setupcomplete" ${item.phase !== 'firstlogon' ? 'selected' : ''}>SetupComplete (SYSTEM)</option>
        <option value="firstlogon" ${item.phase === 'firstlogon' ? 'selected' : ''}>FirstLogon (User)</option>
      </select>
      <button class="btn btn-danger btn-sm" type="button" title="Delete">&times;</button>
    `;
    row.querySelectorAll('[data-field]').forEach((el) => {
      el.oninput = () => { stateInstallers[idx][el.dataset.field] = el.value; };
    });
    row.querySelector('button').onclick = () => {
      stateInstallers.splice(idx, 1);
      renderInstallers();
    };
    c.appendChild(row);
  });
}

function renderDrivers() {
  const c = $('driversContainer');
  c.innerHTML = '';
  stateDrivers.forEach((item, idx) => {
    const row = document.createElement('div');
    row.className = 'list-row driver-row';
    row.innerHTML = `
      <input type="text" value="${escapeAttr(item.path)}" placeholder="Drivers folder (.inf)" />
      <label class="inline-switch" style="font-size:12px;">
        <input type="checkbox" ${item.includeBoot ? 'checked' : ''} />
        <span>+ boot.wim</span>
      </label>
      <button class="btn btn-danger btn-sm" type="button">&times;</button>
    `;
    row.querySelector('input[type="text"]').oninput = (e) => { stateDrivers[idx].path = e.target.value; };
    row.querySelector('input[type="checkbox"]').onchange = (e) => { stateDrivers[idx].includeBoot = e.target.checked; };
    row.querySelector('button').onclick = () => { stateDrivers.splice(idx, 1); renderDrivers(); };
    c.appendChild(row);
  });
}

function renderExtraCopies() {
  const c = $('extraCopiesContainer');
  c.innerHTML = '';
  stateExtraCopies.forEach((item, idx) => {
    const row = document.createElement('div');
    row.className = 'list-row extra-row';
    row.innerHTML = `
      <input type="text" value="${escapeAttr(item.source)}" placeholder="Source folder or file" />
      <input type="text" value="${escapeAttr(item.destRel)}" placeholder="Target path on C:\\ (e.g. Tools)" />
      <button class="btn btn-danger btn-sm" type="button">&times;</button>
    `;
    const inputs = row.querySelectorAll('input');
    inputs[0].oninput = (e) => { stateExtraCopies[idx].source = e.target.value; };
    inputs[1].oninput = (e) => { stateExtraCopies[idx].destRel = e.target.value; };
    row.querySelector('button').onclick = () => { stateExtraCopies.splice(idx, 1); renderExtraCopies(); };
    c.appendChild(row);
  });
}

function renderCustomAssoc() {
  const c = $('customAssocContainer');
  c.innerHTML = '';
  stateCustomAssoc.forEach((item, idx) => {
    const row = document.createElement('div');
    row.className = 'list-row assoc-row';
    row.innerHTML = `
      <input type="text" value="${escapeAttr(item.identifier)}" placeholder=".ext" />
      <input type="text" value="${escapeAttr(item.progId)}" placeholder="ProgId (e.g. VLC.mkv)" />
      <input type="text" value="${escapeAttr(item.appName)}" placeholder="App Name" />
      <button class="btn btn-danger btn-sm" type="button">&times;</button>
    `;
    const inputs = row.querySelectorAll('input');
    inputs[0].oninput = (e) => { stateCustomAssoc[idx].identifier = e.target.value; };
    inputs[1].oninput = (e) => { stateCustomAssoc[idx].progId = e.target.value; };
    inputs[2].oninput = (e) => { stateCustomAssoc[idx].appName = e.target.value; };
    row.querySelector('button').onclick = () => { stateCustomAssoc.splice(idx, 1); renderCustomAssoc(); };
    c.appendChild(row);
  });
}

function renderTaskbarPins() {
  const c = $('taskbarPinsList');
  c.innerHTML = '';
  stateTaskbarPins.forEach((item, idx) => {
    const row = document.createElement('div');
    row.className = 'list-row pin-row';
    row.innerHTML = `
      <input type="text" value="${escapeAttr(item.name)}" placeholder="Label" />
      <select>
        <option value="desktop" ${item.type !== 'uwp' ? 'selected' : ''}>.lnk App</option>
        <option value="uwp" ${item.type === 'uwp' ? 'selected' : ''}>UWP ID</option>
      </select>
      <input type="text" value="${escapeAttr(item.target)}" placeholder="%ALLUSERSPROFILE%\\...\\App.lnk" />
      <div class="btn-group">
        <button class="btn btn-ghost btn-sm" type="button" data-act="up" title="Move up">&uarr;</button>
        <button class="btn btn-ghost btn-sm" type="button" data-act="down" title="Move down">&darr;</button>
        <button class="btn btn-danger btn-sm" type="button" data-act="del">&times;</button>
      </div>
    `;
    const inputs = row.querySelectorAll('input');
    const sel = row.querySelector('select');
    inputs[0].oninput = (e) => { stateTaskbarPins[idx].name = e.target.value; };
    sel.onchange = (e) => { stateTaskbarPins[idx].type = e.target.value; };
    inputs[1].oninput = (e) => { stateTaskbarPins[idx].target = e.target.value; };
    row.querySelector('[data-act="up"]').onclick = () => {
      if (idx > 0) {
        [stateTaskbarPins[idx - 1], stateTaskbarPins[idx]] = [stateTaskbarPins[idx], stateTaskbarPins[idx - 1]];
        renderTaskbarPins();
      }
    };
    row.querySelector('[data-act="down"]').onclick = () => {
      if (idx < stateTaskbarPins.length - 1) {
        [stateTaskbarPins[idx + 1], stateTaskbarPins[idx]] = [stateTaskbarPins[idx], stateTaskbarPins[idx + 1]];
        renderTaskbarPins();
      }
    };
    row.querySelector('[data-act="del"]').onclick = () => {
      stateTaskbarPins.splice(idx, 1);
      renderTaskbarPins();
    };
    c.appendChild(row);
  });
}

function renderCustomRegs() {
  const c = $('customRegsContainer');
  c.innerHTML = '';
  stateCustomRegs.forEach((fp, idx) => {
    const row = document.createElement('div');
    row.className = 'list-row reg-row';
    row.innerHTML = `
      <input type="text" value="${escapeAttr(fp)}" placeholder="Path to .reg file" />
      <button class="btn btn-danger btn-sm" type="button">&times;</button>
    `;
    row.querySelector('input').oninput = (e) => { stateCustomRegs[idx] = e.target.value; };
    row.querySelector('button').onclick = () => { stateCustomRegs.splice(idx, 1); renderCustomRegs(); };
    c.appendChild(row);
  });
}

function escapeAttr(v = '') {
  return String(v).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
}

// === COLLECT & APPLY FULL CONFIG ===
function collectConfig() {
  const defaultApps = { customEntries: stateCustomAssoc };
  document.querySelectorAll('[data-defcat]').forEach((sel) => {
    defaultApps[sel.dataset.defcat] = sel.value;
  });

  const appxPackages = [...document.querySelectorAll('.appx-check:checked')].map((c) => c.value);
  const customAppxPatterns = $('customAppxPatterns').value.split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
  const capabilities = [...document.querySelectorAll('.cap-check:checked')].map((c) => c.value);
  const enableFeatures = [...document.querySelectorAll('.feat-check:checked')].map((c) => c.value);
  const officeExcludes = [...document.querySelectorAll('#officeExcludeApps input:checked')].map((c) => c.value);

  return {
    iso: {
      sourcePath: $('isoSourcePath').value.trim(),
      outputPath: $('isoOutputPath').value.trim(),
      workDir: $('isoWorkDir').value.trim(),
      volumeLabel: $('isoVolumeLabel').value.trim(),
      editionIndex: Number($('isoEditionIndex').value) || 1,
      compression: $('isoCompression').value,
      keepSingleIndex: $('isoKeepSingleIndex').checked,
      skipBootPrompt: $('isoSkipBootPrompt').checked,
      cleanWorkDir: $('isoCleanWorkDir').checked,
      oscdimgPath: SYSTEM_INFO?.oscdimgPath || ''
    },
    smartUniversal: {
      enabled: $('smartUniversalEnabled').checked,
      lowRamProfile: $('smartLowProfile').value,
      highSpecProfile: $('smartHighProfile').value,
      ramThresholdGb: Number($('smartRamLimit').value) || 8,
      cpuThresholdThreads: Number($('smartCpuLimit').value) || 4,
      highRamMinGb: Number($('smartHighRamMin').value) || 12,
      highCpuMinThreads: Number($('smartHighCpuMin').value) || 6,
      autoLaptopDesktop: $('smartAutoLaptopDesktop').checked,
      autoSmallSsdCompact: $('smartAutoSmallSsd').checked
    },
    iotCompat: {
      enabled: $('iotCompatEnabled').checked,
      mode: $('iotCompatMode').value,
      installMsStore: $('iotInstallMsStore').checked,
      installRuntimes: $('iotInstallRuntimes').checked,
      installMediaExtensions: $('iotInstallMediaExt').checked,
      installLtscEssentials: $('iotInstallEssentials').checked,
      installGamingSupport: $('iotInstallGaming').checked,
      installGreekLangPack: $('iotGreekLangPack').checked
    },
    debloat: {
      removeOneDrive: $('debRemoveOneDrive').checked,
      disableCopilot: $('debDisableCopilot').checked,
      disableRecall: $('debDisableRecall').checked,
      disableWidgets: $('debDisableWidgets').checked,
      disableConsumerFeatures: $('debDisableConsumer').checked,
      disableStartAds: $('debDisableStartAds').checked,
      disableTelemetryTasks: $('debTelemetryTasks').checked,
      cleanWin11AiUi: $('debWin11AiUi').checked,
      edgeDebloat: $('debEdgeDebloat').checked,
      removeEdgeBrowser: $('debRemoveEdge').checked,
      cleanContextMenu: $('debCleanContextMenu').checked,
      dismResetBase: $('debDismResetBase').checked,
      disableXboxNonGaming: $('debXboxNonGaming').checked,
      extraPrivacyInput: $('debExtraPrivacy').checked,
      appxPackages,
      customAppxPatterns,
      capabilities
    },
    features: {
      enable: enableFeatures
    },
    scoop: {
      apps: stateScoopApps,
      bundleOfflineCache: $('scoopBundleOffline').checked,
      createUpdateShortcut: $('scoopUpdateShortcut').checked,
      installGlobal: $('scoopInstallGlobal').checked
    },
    autoUpdate: {
      updateScoopOnInstall: $('autoUpdateScoop').checked,
      updateWingetOnInstall: $('autoUpdateWinget').checked,
      scheduleWeeklyUpdate: $('autoUpdateWeekly').checked
    },
    winPulse: {
      enabled: $('winPulseEnabled').checked,
      sourceDir: $('winPulseSourceDir').value.trim(),
      installDotNet10: $('winPulseDotNet10').checked,
      desktopShortcut: $('winPulseDesktop').checked,
      enableWeeklyNotify: $('winPulseWeeklyNotify').checked
    },
    ventoyRepo: {
      enabled: $('ventoyRepoEnabled').checked,
      keepIsoLight: $('ventoyRepoKeepLight').checked,
      localRepoDir: $('ventoyRepoLocalDir').value.trim(),
      usbFolderName: $('ventoyRepoUsbFolder').value.trim() || 'WINSO_Repo'
    },
    klite: {
      enabled: $('kliteEnabled').checked,
      mode: $('kliteMode').value,
      edition: $('kliteEdition').value,
      offlineExePath: $('kliteOfflinePath').value.trim(),
      setDefaultMediaPlayer: $('kliteSetDefault').checked
    },
    winrar: {
      keyPath: $('winrarKeyPath').value.trim()
    },
    githubApps: {
      apps: stateGithubApps,
      bundleOffline: $('ghBundleOffline').checked
    },
    lowRam: {
      ramTriggerMode: $('lrRamTriggerMode').value,
      ramThresholdGb: Number($('lrRamThresholdGb').value) || 8,
      mergeSvcHost: $('lrMergeSvcHost').checked,
      disableExtraServices: $('lrExtraServices').checked,
      enableMemCompression: $('lrMemCompression').checked,
      disableVisualEffects: $('lrVisualEffects').checked,
      disableBackgroundApps: $('lrBackgroundApps').checked,
      disableGameDvr: $('lrGameDvr').checked,
      disableDeliveryOpt: $('lrDeliveryOpt').checked,
      disableSysMain: $('lrSysMain').checked,
      disableSearchIndex: $('lrSearchIndex').checked,
      replaceSearchWithEverything: $('lrReplaceSearchEverything').checked,
      compactOs: $('lrCompactOs').checked,
      browserRamSaver: $('lrBrowserRamSaver').checked,
      browserDisableHwAccel: $('lrBrowserDisableHwAccel').checked,
      winRustEnabled: $('lrWinRustEnabled').checked,
      bundleWinRustOffline: $('lrWinRustOffline').checked,
      winRustAutoLaunch: $('lrWinRustAutoLaunch').checked
    },
    installers: stateInstallers,
    office: {
      enabled: $('officeEnabled').checked,
      setupFolder: $('officeSetupFolder').value.trim(),
      productId: $('officeProductId').value,
      channel: $('officeChannel').value,
      language: $('officeLanguage').value,
      arch: '64',
      excludeApps: officeExcludes
    },
    drivers: stateDrivers,
    extraCopies: stateExtraCopies,
    wingetPackages: $('wingetPackages').value.split(/\r?\n/).map((s) => s.trim()).filter(Boolean),
    defaultApps,
    taskbar: {
      enabled: $('taskbarEnabled').checked,
      replaceExisting: $('taskbarReplaceExisting').checked,
      alignLeft: $('taskbarAlignLeft').checked,
      hideTaskView: $('taskbarHideTaskView').checked,
      hideChat: $('taskbarHideChat').checked,
      hideWidgets: $('debDisableWidgets').checked,
      endTaskOnTaskbar: $('taskbarEndTask').checked,
      showClockSeconds: $('taskbarShowSeconds').checked,
      searchMode: $('taskbarSearchMode').value,
      start2BinPath: $('taskbarStart2Bin').value.trim(),
      pins: stateTaskbarPins
    },
    activation: {
      windows: {
        mode: $('winActMode').value,
        productKey: $('winActKey').value.trim(),
        kmsServer: $('winActKmsServer').value.trim(),
        kmsPort: $('winActKmsPort').value.trim()
      },
      office: {
        mode: $('officeActMode').value,
        productKey: $('officeActKey').value.trim(),
        kmsServer: $('officeActKmsServer').value.trim()
      }
    },
    unattend: {
      bypassWin11Checks: $('unBypassWin11').checked,
      bypassMicrosoftAccount: $('unBypassMSA').checked,
      skipOobe: $('unSkipOobe').checked,
      skipWirelessSetup: $('unSkipWifi').checked,
      autoSelectEdition: $('unAutoSelectEdition').checked,
      dualKeyboardEnUs: $('unDualKeyboard').checked,
      skipProductKeyPrompt: ['none', 'oem'].includes($('winActMode').value),
      uiLanguage: $('unUiLanguage').value,
      timeZone: $('unTimeZone').value,
      computerName: $('unComputerName').value.trim(),
      accountMode: $('unAccountMode').value,
      username: $('unUsername').value.trim(),
      password: $('unPassword').value,
      autoLogon: $('unAutoLogon').checked,
      autoLogonCount: 1,
      partitionMode: $('unPartitionMode').value,
      cDriveGb: Number($('unCDriveGb').value) || 120
    },
    wifi: {
      enabled: $('wifiEnabled').checked,
      ssid: $('wifiSsid').value.trim(),
      password: $('wifiPassword').value,
      auth: $('wifiAuth').value,
      xmlFiles: stateWifiXmlFiles
    },
    tweaks: {
      classicContextMenu: $('twClassicContext').checked,
      darkMode: $('twDarkMode').checked,
      showFileExtensions: $('twFileExt').checked,
      showHiddenFiles: $('twHiddenFiles').checked,
      openExplorerToThisPc: $('twThisPc').checked,
      showDesktopIcons: $('twDesktopIcons').checked,
      disableTelemetry: $('twTelemetry').checked,
      disableBingSearch: $('twDisableBing').checked,
      disableHibernation: $('twDisableHibernation').checked,
      disableFastStartup: $('twDisableFastStartup').checked,
      disableMouseAccel: $('twDisableMouseAccel').checked,
      cleanupInstallers: $('twCleanupInstallers').checked,
      powerPlan: $('twPowerPlan').value,
      dnsProvider: $('twDnsProvider').value,
      deferFeatureUpdates: $('twDeferFeatureUpdates').checked,
      wallpaperPath: $('twWallpaperPath').value.trim()
    },
    customRegFiles: stateCustomRegs,
    customScripts: {
      setupComplete: $('customSetupComplete').value,
      firstLogon: $('customFirstLogon').value
    }
  };
}

function applyConfig(cfg) {
  if (!cfg) return;
  if (cfg.iso) {
    $('isoSourcePath').value = cfg.iso.sourcePath || '';
    $('isoOutputPath').value = cfg.iso.outputPath || '';
    $('isoWorkDir').value = cfg.iso.workDir || '';
    $('isoVolumeLabel').value = cfg.iso.volumeLabel || 'WINFORGE_CUSTOM';
    $('isoEditionIndex').value = cfg.iso.editionIndex || 1;
    $('isoCompression').value = cfg.iso.compression || 'max';
    $('isoKeepSingleIndex').checked = cfg.iso.keepSingleIndex !== false;
    $('isoSkipBootPrompt').checked = cfg.iso.skipBootPrompt !== false;
    $('isoCleanWorkDir').checked = cfg.iso.cleanWorkDir !== false;
  }
  if (cfg.smartUniversal) {
    $('smartUniversalEnabled').checked = Boolean(cfg.smartUniversal.enabled);
    if (cfg.smartUniversal.lowRamProfile) $('smartLowProfile').value = cfg.smartUniversal.lowRamProfile;
    if (cfg.smartUniversal.highSpecProfile) $('smartHighProfile').value = cfg.smartUniversal.highSpecProfile;
    $('smartRamLimit').value = String(cfg.smartUniversal.ramThresholdGb || 8);
    $('smartCpuLimit').value = String(cfg.smartUniversal.cpuThresholdThreads || 4);
    $('smartHighRamMin').value = String(cfg.smartUniversal.highRamMinGb || 12);
    $('smartHighCpuMin').value = String(cfg.smartUniversal.highCpuMinThreads || 6);
    $('smartAutoLaptopDesktop').checked = cfg.smartUniversal.autoLaptopDesktop !== false;
    $('smartAutoSmallSsd').checked = cfg.smartUniversal.autoSmallSsdCompact !== false;
    toggleSmartUniversalSection();
  }
  if (cfg.iotCompat) {
    $('iotCompatEnabled').checked = cfg.iotCompat.enabled !== false;
    $('iotCompatMode').value = cfg.iotCompat.mode || 'always';
    $('iotInstallMsStore').checked = cfg.iotCompat.installMsStore !== false;
    $('iotInstallRuntimes').checked = cfg.iotCompat.installRuntimes !== false;
    $('iotInstallMediaExt').checked = cfg.iotCompat.installMediaExtensions !== false;
    $('iotInstallEssentials').checked = cfg.iotCompat.installLtscEssentials !== false;
    $('iotInstallGaming').checked = cfg.iotCompat.installGamingSupport !== false;
    $('iotGreekLangPack').checked = Boolean(cfg.iotCompat.installGreekLangPack);
    toggleIotCompatSection();
  }
  if (cfg.debloat) {
    $('debRemoveOneDrive').checked = Boolean(cfg.debloat.removeOneDrive);
    $('debDisableCopilot').checked = Boolean(cfg.debloat.disableCopilot);
    $('debDisableRecall').checked = Boolean(cfg.debloat.disableRecall);
    $('debDisableWidgets').checked = Boolean(cfg.debloat.disableWidgets);
    $('debDisableConsumer').checked = Boolean(cfg.debloat.disableConsumerFeatures);
    $('debDisableStartAds').checked = Boolean(cfg.debloat.disableStartAds);
    $('debTelemetryTasks').checked = cfg.debloat.disableTelemetryTasks !== false;
    $('debWin11AiUi').checked = cfg.debloat.cleanWin11AiUi !== false;
    $('debEdgeDebloat').checked = cfg.debloat.edgeDebloat !== false;
    $('debRemoveEdge').checked = Boolean(cfg.debloat.removeEdgeBrowser);
    $('debCleanContextMenu').checked = cfg.debloat.cleanContextMenu !== false;
    $('debDismResetBase').checked = Boolean(cfg.debloat.dismResetBase);
    $('debXboxNonGaming').checked = cfg.debloat.disableXboxNonGaming !== false;
    $('debExtraPrivacy').checked = cfg.debloat.extraPrivacyInput !== false;
    const appxSet = new Set(cfg.debloat.appxPackages || []);
    document.querySelectorAll('.appx-check').forEach((c) => { c.checked = appxSet.has(c.value); });
    $('customAppxPatterns').value = (cfg.debloat.customAppxPatterns || []).join('\n');
    const capSet = new Set(cfg.debloat.capabilities || []);
    document.querySelectorAll('.cap-check').forEach((c) => { c.checked = capSet.has(c.value); });
  }
  if (cfg.features) {
    const fSet = new Set(cfg.features.enable || []);
    document.querySelectorAll('.feat-check').forEach((c) => { c.checked = fSet.has(c.value); });
  }
  if (cfg.scoop) {
    stateScoopApps = Array.isArray(cfg.scoop.apps) ? cfg.scoop.apps : [];
    $('scoopBundleOffline').checked = cfg.scoop.bundleOfflineCache !== false;
    $('scoopUpdateShortcut').checked = cfg.scoop.createUpdateShortcut !== false;
    $('scoopInstallGlobal').checked = Boolean(cfg.scoop.installGlobal);
    renderScoopSelected();
  }
  if (cfg.autoUpdate) {
    $('autoUpdateScoop').checked = cfg.autoUpdate.updateScoopOnInstall !== false;
    $('autoUpdateWinget').checked = cfg.autoUpdate.updateWingetOnInstall !== false;
    $('autoUpdateWeekly').checked = Boolean(cfg.autoUpdate.scheduleWeeklyUpdate);
  }
  if (cfg.winPulse) {
    $('winPulseEnabled').checked = Boolean(cfg.winPulse.enabled);
    if (cfg.winPulse.sourceDir) $('winPulseSourceDir').value = cfg.winPulse.sourceDir;
    $('winPulseDotNet10').checked = cfg.winPulse.installDotNet10 !== false;
    $('winPulseDesktop').checked = cfg.winPulse.desktopShortcut !== false;
    $('winPulseWeeklyNotify').checked = cfg.winPulse.enableWeeklyNotify !== false;
    toggleWinPulseSection();
  }
  if (cfg.ventoyRepo) {
    $('ventoyRepoEnabled').checked = cfg.ventoyRepo.enabled !== false;
    $('ventoyRepoKeepLight').checked = cfg.ventoyRepo.keepIsoLight !== false;
    if (cfg.ventoyRepo.localRepoDir) $('ventoyRepoLocalDir').value = cfg.ventoyRepo.localRepoDir;
    if (cfg.ventoyRepo.usbFolderName) $('ventoyRepoUsbFolder').value = cfg.ventoyRepo.usbFolderName;
  }
  if (cfg.klite) {
    $('kliteEnabled').checked = Boolean(cfg.klite.enabled);
    $('kliteMode').value = cfg.klite.mode || 'winget';
    $('kliteEdition').value = cfg.klite.edition || 'standard';
    $('kliteOfflinePath').value = cfg.klite.offlineExePath || '';
    $('kliteSetDefault').checked = cfg.klite.setDefaultMediaPlayer !== false;
    toggleKliteSection();
  }
  if (cfg.winrar) {
    $('winrarKeyPath').value = cfg.winrar.keyPath || '';
  }
  if (cfg.githubApps) {
    stateGithubApps = Array.isArray(cfg.githubApps.apps) ? cfg.githubApps.apps : [];
    $('ghBundleOffline').checked = cfg.githubApps.bundleOffline !== false;
    renderGitHubSelected();
  }
  if (cfg.lowRam) {
    $('lrRamTriggerMode').value = cfg.lowRam.ramTriggerMode || 'always';
    $('lrRamThresholdGb').value = String(cfg.lowRam.ramThresholdGb || 8);
    $('lrMergeSvcHost').checked = Boolean(cfg.lowRam.mergeSvcHost);
    $('lrExtraServices').checked = Boolean(cfg.lowRam.disableExtraServices);
    $('lrMemCompression').checked = cfg.lowRam.enableMemCompression !== false;
    $('lrVisualEffects').checked = Boolean(cfg.lowRam.disableVisualEffects);
    $('lrBackgroundApps').checked = Boolean(cfg.lowRam.disableBackgroundApps);
    $('lrGameDvr').checked = Boolean(cfg.lowRam.disableGameDvr);
    $('lrDeliveryOpt').checked = Boolean(cfg.lowRam.disableDeliveryOpt);
    $('lrSysMain').checked = Boolean(cfg.lowRam.disableSysMain);
    $('lrSearchIndex').checked = Boolean(cfg.lowRam.disableSearchIndex);
    $('lrReplaceSearchEverything').checked = Boolean(cfg.lowRam.replaceSearchWithEverything);
    $('lrCompactOs').checked = Boolean(cfg.lowRam.compactOs);
    $('lrBrowserRamSaver').checked = Boolean(cfg.lowRam.browserRamSaver);
    $('lrBrowserDisableHwAccel').checked = Boolean(cfg.lowRam.browserDisableHwAccel);
    $('lrWinRustEnabled').checked = Boolean(cfg.lowRam.winRustEnabled);
    $('lrWinRustOffline').checked = cfg.lowRam.bundleWinRustOffline !== false;
    $('lrWinRustAutoLaunch').checked = Boolean(cfg.lowRam.winRustAutoLaunch);
    updateRamTriggerUI();
    toggleWinRustSection();
  }
  stateInstallers = Array.isArray(cfg.installers) ? cfg.installers : [];
  renderInstallers();

  if (cfg.office) {
    $('officeEnabled').checked = Boolean(cfg.office.enabled);
    $('officeSetupFolder').value = cfg.office.setupFolder || '';
    $('officeProductId').value = cfg.office.productId || 'ProPlus2024Volume';
    $('officeChannel').value = cfg.office.channel || 'PerpetualVL2024';
    $('officeLanguage').value = cfg.office.language || 'el-gr';
    const ex = new Set(cfg.office.excludeApps || []);
    document.querySelectorAll('#officeExcludeApps input').forEach((c) => { c.checked = ex.has(c.value); });
    toggleOfficeSection();
  }

  stateDrivers = Array.isArray(cfg.drivers) ? cfg.drivers : [];
  renderDrivers();
  stateExtraCopies = Array.isArray(cfg.extraCopies) ? cfg.extraCopies : [];
  renderExtraCopies();
  $('wingetPackages').value = (cfg.wingetPackages || []).join('\n');

  if (cfg.defaultApps) {
    document.querySelectorAll('[data-defcat]').forEach((sel) => {
      sel.value = cfg.defaultApps[sel.dataset.defcat] || 'keep';
    });
    stateCustomAssoc = Array.isArray(cfg.defaultApps.customEntries) ? cfg.defaultApps.customEntries : [];
    renderCustomAssoc();
  }

  if (cfg.taskbar) {
    $('taskbarEnabled').checked = cfg.taskbar.enabled !== false;
    $('taskbarReplaceExisting').checked = cfg.taskbar.replaceExisting !== false;
    $('taskbarAlignLeft').checked = Boolean(cfg.taskbar.alignLeft);
    $('taskbarHideTaskView').checked = Boolean(cfg.taskbar.hideTaskView);
    $('taskbarHideChat').checked = Boolean(cfg.taskbar.hideChat);
    $('taskbarEndTask').checked = Boolean(cfg.taskbar.endTaskOnTaskbar);
    $('taskbarShowSeconds').checked = Boolean(cfg.taskbar.showClockSeconds);
    $('taskbarSearchMode').value = cfg.taskbar.searchMode || 'icon';
    $('taskbarStart2Bin').value = cfg.taskbar.start2BinPath || '';
    stateTaskbarPins = Array.isArray(cfg.taskbar.pins) ? cfg.taskbar.pins : [];
    renderTaskbarPins();
  }

  if (cfg.activation) {
    const validWinModes = ['oem', 'key', 'kms', 'none'];
    const validOffModes = ['none', 'mak', 'kms'];
    $('winActMode').value = validWinModes.includes(cfg.activation.windows?.mode) ? cfg.activation.windows.mode : 'oem';
    $('winActKey').value = cfg.activation.windows?.productKey || '';
    $('winActKmsServer').value = cfg.activation.windows?.kmsServer || '';
    $('winActKmsPort').value = cfg.activation.windows?.kmsPort || '1688';
    $('officeActMode').value = validOffModes.includes(cfg.activation.office?.mode) ? cfg.activation.office.mode : 'none';
    $('officeActKey').value = cfg.activation.office?.productKey || '';
    $('officeActKmsServer').value = cfg.activation.office?.kmsServer || '';
    updateActivationVisibility();
  }

  if (cfg.unattend) {
    $('unBypassWin11').checked = Boolean(cfg.unattend.bypassWin11Checks);
    $('unBypassMSA').checked = Boolean(cfg.unattend.bypassMicrosoftAccount);
    $('unSkipOobe').checked = Boolean(cfg.unattend.skipOobe);
    $('unSkipWifi').checked = Boolean(cfg.unattend.skipWirelessSetup);
    $('unAutoSelectEdition').checked = Boolean(cfg.unattend.autoSelectEdition);
    $('unDualKeyboard').checked = Boolean(cfg.unattend.dualKeyboardEnUs);
    $('unUiLanguage').value = cfg.unattend.uiLanguage || 'en-US';
    $('unTimeZone').value = cfg.unattend.timeZone || 'UTC';
    $('unComputerName').value = cfg.unattend.computerName || '';
    $('unAccountMode').value = cfg.unattend.accountMode || (cfg.unattend.username ? 'auto-local' : 'ask-local');
    $('unUsername').value = cfg.unattend.username || 'User';
    $('unPassword').value = cfg.unattend.password || '';
    $('unAutoLogon').checked = Boolean(cfg.unattend.autoLogon);
    $('unPartitionMode').value = cfg.unattend.partitionMode || 'interactive';
    $('unCDriveGb').value = cfg.unattend.cDriveGb || 120;
    updateAccountModeUI();
    updatePartitionUI();
  }
  if (cfg.wifi) {
    $('wifiEnabled').checked = Boolean(cfg.wifi.enabled);
    $('wifiSsid').value = cfg.wifi.ssid || '';
    $('wifiPassword').value = cfg.wifi.password || '';
    $('wifiAuth').value = cfg.wifi.auth || 'WPA2PSK';
    stateWifiXmlFiles = Array.isArray(cfg.wifi.xmlFiles) ? cfg.wifi.xmlFiles : [];
    renderWifiXmlList();
    toggleWifiSection();
  }

  if (cfg.tweaks) {
    $('twClassicContext').checked = Boolean(cfg.tweaks.classicContextMenu);
    $('twDarkMode').checked = Boolean(cfg.tweaks.darkMode);
    $('twFileExt').checked = Boolean(cfg.tweaks.showFileExtensions);
    $('twHiddenFiles').checked = Boolean(cfg.tweaks.showHiddenFiles);
    $('twThisPc').checked = Boolean(cfg.tweaks.openExplorerToThisPc);
    $('twDesktopIcons').checked = Boolean(cfg.tweaks.showDesktopIcons);
    $('twTelemetry').checked = Boolean(cfg.tweaks.disableTelemetry);
    $('twDisableBing').checked = Boolean(cfg.tweaks.disableBingSearch);
    $('twDisableHibernation').checked = Boolean(cfg.tweaks.disableHibernation);
    $('twDisableFastStartup').checked = Boolean(cfg.tweaks.disableFastStartup);
    $('twDisableMouseAccel').checked = Boolean(cfg.tweaks.disableMouseAccel);
    $('twCleanupInstallers').checked = cfg.tweaks.cleanupInstallers !== false;
    $('twPowerPlan').value = cfg.tweaks.powerPlan || 'balanced';
    $('twDnsProvider').value = cfg.tweaks.dnsProvider || '';
    $('twDeferFeatureUpdates').checked = Boolean(cfg.tweaks.deferFeatureUpdates);
    $('twWallpaperPath').value = cfg.tweaks.wallpaperPath || '';
  }

  stateCustomRegs = Array.isArray(cfg.customRegFiles) ? cfg.customRegFiles : [];
  renderCustomRegs();
  $('customSetupComplete').value = cfg.customScripts?.setupComplete || '';
  $('customFirstLogon').value = cfg.customScripts?.firstLogon || '';
}

function toggleOfficeSection() {
  $('officeFields').classList.toggle('disabled-section', !$('officeEnabled').checked);
}

function updateActivationVisibility() {
  const wm = $('winActMode').value;
  $('winActKeyRow').classList.toggle('hidden', wm !== 'key' && wm !== 'kms');
  $('winActKmsRow').classList.toggle('hidden', wm !== 'kms');

  const om = $('officeActMode').value;
  $('officeActKeyRow').classList.toggle('hidden', om !== 'mak');
  $('officeActKmsRow').classList.toggle('hidden', om !== 'kms');
}

// === PREVIEW & BUILD ===
async function refreshPreview() {
  try {
    const cfg = collectConfig();
    const res = await api('/api/preview', { method: 'POST', body: JSON.stringify(cfg) });
    PREVIEW_FILES = res.artifacts || {};
    const tabsBox = $('previewTabs');
    tabsBox.innerHTML = '';
    const keys = Object.keys(PREVIEW_FILES);
    if (!PREVIEW_FILES[ACTIVE_PREVIEW_KEY]) ACTIVE_PREVIEW_KEY = keys[0];

    for (const k of keys) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `preview-tab-btn ${k === ACTIVE_PREVIEW_KEY ? 'active' : ''}`;
      btn.textContent = k;
      btn.onclick = () => {
        ACTIVE_PREVIEW_KEY = k;
        document.querySelectorAll('.preview-tab-btn').forEach((b) => b.classList.toggle('active', b.textContent === k));
        $('codePreview').textContent = PREVIEW_FILES[k] || '(Empty — this option is not enabled)';
      };
      tabsBox.appendChild(btn);
    }
    $('codePreview').textContent = PREVIEW_FILES[ACTIVE_PREVIEW_KEY] || '(Empty)';
  } catch (err) {
    toast(`Preview error: ${err.message}`, 'err');
  }
}

function appendTerminalLine(entry) {
  const box = $('buildTerminal');
  const div = document.createElement('div');
  div.className = `term-line ${entry.level || ''}`;
  div.textContent = entry.text;
  box.appendChild(div);
  box.scrollTop = box.scrollHeight;
}

function updateBuildProgressUI(state) {
  const pct = state.totalSteps ? Math.round((state.step / state.totalSteps) * 100) : 0;
  $('buildProgressBar').style.width = `${pct}%`;
  $('buildStepCounter').textContent = `${state.step || 0} / ${state.totalSteps || 12}`;
  if (state.stepLabel) $('buildStatusLabel').textContent = state.stepLabel;

  const isRunning = state.status === 'running' || state.running;
  busy.build = Boolean(isRunning);
  $('btnStartBuild').disabled = isRunning;
  $('btnCancelBuild').classList.toggle('hidden', !isRunning);
}

function connectBuildStream() {
  const es = new EventSource('/api/build/stream');
  es.addEventListener('init', (ev) => {
    const d = JSON.parse(ev.data);
    updateBuildProgressUI(d);
    if (d.logs && d.logs.length) {
      $('buildTerminal').innerHTML = '';
      d.logs.forEach(appendTerminalLine);
    }
  });
  es.addEventListener('log', (ev) => appendTerminalLine(JSON.parse(ev.data)));
  es.addEventListener('progress', (ev) => updateBuildProgressUI({ ...JSON.parse(ev.data), running: true }));
  es.addEventListener('status', (ev) => {
    const d = JSON.parse(ev.data);
    updateBuildProgressUI(d);
    if (d.status === 'success') toast(`Done! Custom ISO created: ${d.outputIso}`, 'ok');
    if (d.status === 'error') toast('Build failed. Check the terminal logs below.', 'err');
  });
}

let winDlCatalogItems = [];
let winDlCurrentItem = null;

async function loadWinDownloadCatalog() {
  const ver = $('winDlVersion').value;
  $('winDlLang').innerHTML = '<option value="">Loading official Microsoft catalog...</option>';
  $('winDlItemInfo').textContent = 'Contacting Microsoft CDN...';
  try {
    const data = await api(`/api/win-download/catalog?version=${encodeURIComponent(ver)}`);
    winDlCatalogItems = data.items || [];
    if (data.build) $('winDlBuildBadge').textContent = `Microsoft Build ${data.build}`;
    if (!$('winDlSaveDir').value && data.defaultSaveDir) $('winDlSaveDir').value = data.defaultSaveDir;
    filterWinDownloadOptions();
  } catch (err) {
    $('winDlLang').innerHTML = '<option value="">Connection error — launch WINSOBuilder.exe</option>';
    $('winDlItemInfo').textContent = `Catalog load error: ${err.message} (make sure WINSOBuilder.exe is running on port 3849!)`;
  }
}

function filterWinDownloadOptions() {
  const arch = $('winDlArch').value;
  const matched = winDlCatalogItems.filter(
    (it) => it.architecture.toLowerCase() === arch.toLowerCase()
  );
  const langSel = $('winDlLang');
  const prevLang = langSel.value;
  if (matched.length === 0) {
    langSel.innerHTML = '<option value="">No languages available for this architecture</option>';
    winDlCurrentItem = null;
    $('winDlItemInfo').textContent = 'Try 64-bit (x64).';
    return;
  }
  langSel.innerHTML = matched.map(
    (it, idx) => `<option value="${idx}">${escapeAttr(it.language)} (${escapeAttr(it.languageCode)}) — ${it.sizeGb} GB</option>`
  ).join('');
  if (prevLang && matched[Number(prevLang)]) langSel.value = prevLang;
  updateSelectedWinDownloadInfo(matched);
  langSel.onchange = () => updateSelectedWinDownloadInfo(matched);
}

function updateSelectedWinDownloadInfo(matched) {
  const idx = Number($('winDlLang').value) || 0;
  winDlCurrentItem = matched[idx] || null;
  if (!winDlCurrentItem) return;
  const ver = $('winDlVersion').value;
  const verTag = ver === 'win10'
    ? 'Win10'
    : (ver === 'win10-ltsc' ? 'Win10-IoT-LTSC' : (ver === 'win11-iot' ? 'Win11-IoT-LTSC' : 'Win11'));
  const archTag = winDlCurrentItem.architecture === 'x86' ? '32bit' : (winDlCurrentItem.architecture === 'arm64' ? 'ARM64' : '64bit');
  const langTag = winDlCurrentItem.languageCode === 'el-gr' ? 'Gr' : (winDlCurrentItem.languageCode === 'en-us' ? 'En' : winDlCurrentItem.languageCode.split('-')[0].toUpperCase());
  const outIsoName = `${verTag}-${archTag}-${langTag}-WINSO.iso`;
  $('winDlItemInfo').innerHTML =
    `<strong>Output ISO:</strong> <code>${escapeAttr(outIsoName)}</code> &middot; ` +
    `<strong>Size:</strong> ${winDlCurrentItem.sizeGb} GB &middot; ` +
    `<strong>Type:</strong> ${winDlCurrentItem.isDirectIso ? 'Direct Microsoft ISO (no conversion)' : 'Official ESD &rarr; Bootable ISO'} &middot; ` +
    `<strong>Editions:</strong> ${escapeAttr((winDlCurrentItem.editions || []).slice(0, 5).join(', '))}`;
}

function connectWinDownloadStream() {
  const es = new EventSource('/api/win-download/stream');
  es.onmessage = (ev) => {
    const d = JSON.parse(ev.data);
    if (d.status === 'idle') return;
    $('winDlProgressWrap').classList.remove('hidden');
    $('winDlProgressMsg').textContent = d.message || '';
    $('winDlProgressPct').textContent = `${d.percent || 0}%`;
    $('winDlProgressBar').style.width = `${d.percent || 0}%`;
    busy.winDownload = Boolean(d.running);
    $('btnStartWinDownload').disabled = Boolean(d.running);
    $('btnCancelWinDownload').classList.toggle('hidden', !d.running);

    if (d.status === 'success' && d.outputIso) {
      $('isoSourcePath').value = d.outputIso;
      renderWizardChrome();
      toast('Ready! Official Windows ISO auto-selected — inspecting ISO...', 'ok');
      $('btnInspectIso').click();
    } else if (d.status === 'error') {
      toast(`Windows download error: ${d.message}`, 'err');
    }
  };
}

async function refreshVentoyRepoStatus() {
  try {
    const dir = $('ventoyRepoLocalDir').value.trim();
    const qs = dir ? `?dir=${encodeURIComponent(dir)}` : '';
    const st = await api(`/api/repo/status${qs}`);
    if (!$('ventoyRepoLocalDir').value && st.repoDir) $('ventoyRepoLocalDir').value = st.repoDir;
    $('ventoyRepoBadge').textContent = `WINSO_Repo: ${st.totalMb} MB (${st.scoopCount} Scoop · ${st.githubCount} GitHub)`;
  } catch { /* ignore */ }
}

// === MANUAL-ONLY SAVE & IN-APP PROFILE MANAGER ===
let suppressDirtyTrack = true;
let hasUnsavedChanges = false;
let cachedProfilesData = [];
let cachedProfilesMeta = { defaultProfile: '', autoRestore: true };

function setSaveBadge(saved, label = '') {
  const badge = $('autoSaveBadge');
  if (!badge) return;
  if (saved) {
    hasUnsavedChanges = false;
    badge.innerHTML = label ? `&#10003; ${escapeAttr(label)}` : '&#10003; Saved';
    badge.className = 'pill pill-ok';
  } else {
    hasUnsavedChanges = true;
    badge.innerHTML = '&#9679; Unsaved changes';
    badge.className = 'pill pill-warn';
  }
}

function markSettingsDirty() {
  if (suppressDirtyTrack) return;
  setSaveBadge(false);
}

async function saveCurrentSettingsManually() {
  const cfg = collectConfig();
  const activeProfile = ($('profileSelect')?.value || '').trim();
  try {
    if (activeProfile) {
      await api('/api/profiles', { method: 'POST', body: JSON.stringify({ name: activeProfile, config: cfg }) });
      await api('/api/session/autosave', { method: 'POST', body: JSON.stringify({ config: cfg, profileName: activeProfile }) });
      await refreshProfilesList();
      $('profileSelect').value = activeProfile;
      setSaveBadge(true, `Saved (${activeProfile})`);
      toast(`Settings saved to profile "${activeProfile}"!`, 'ok');
    } else {
      await api('/api/session/autosave', { method: 'POST', body: JSON.stringify({ config: cfg }) });
      setSaveBadge(true, 'Saved');
      toast('Current settings saved!', 'ok');
    }
  } catch (err) {
    toast(`Save error: ${err.message}`, 'err');
  }
}

async function restoreLastSessionOnStartup() {
  try {
    const res = await api('/api/session/autosave');
    if (res.meta) {
      cachedProfilesMeta = res.meta;
      if ($('chkAutoRestoreSession')) $('chkAutoRestoreSession').checked = res.meta.autoRestore !== false;
    }
    if (res.config && typeof res.config === 'object') {
      applyConfig(res.config);
      if (res.activeProfile && $('profileSelect')) {
        $('profileSelect').value = res.activeProfile;
      }
      renderWizardChrome();
      const lbl = res.activeProfile
        ? `Loaded: ${res.activeProfile}`
        : (res.source === 'last-session' ? 'Saved' : `Default: ${String(res.source).replace('default:', '')}`);
      setSaveBadge(true, lbl);
    }
  } catch { /* ignore */ }
}

function renderProfileManagerList() {
  const box = $('profileManagerList');
  if (!box) return;
  if (!cachedProfilesData.length) {
    box.innerHTML = '<div class="empty-state">No saved profiles yet. Enter a name above and click "Save Current Settings".</div>';
    return;
  }
  box.innerHTML = '';
  for (const p of cachedProfilesData) {
    const row = document.createElement('div');
    row.className = 'list-row';
    row.style.gridTemplateColumns = '1fr auto';
    const dt = p.updatedAt ? new Date(p.updatedAt).toLocaleString('en-US') : '';
    row.innerHTML = `
      <div>
        <strong>${p.isDefault ? '&#9733; ' : ''}${escapeAttr(p.name)}</strong>
        ${p.isDefault ? '<span class="pill pill-ok" style="margin-left:6px;">Default</span>' : ''}
        <div style="font-size:11.5px;color:var(--text-muted);margin-top:2px;">
          ${escapeAttr(p.summary || 'Saved profile')} ${dt ? `&middot; ${escapeAttr(dt)}` : ''}
        </div>
      </div>
      <div class="btn-group">
        <button class="btn btn-primary btn-sm" type="button" data-act="load">Load</button>
        <button class="btn btn-secondary btn-sm" type="button" data-act="overwrite" title="Overwrite this profile with current settings">Update</button>
        <button class="btn btn-ghost btn-sm" type="button" data-act="default" title="Set as default startup profile">${p.isDefault ? '&#9733;' : '&#9734;'}</button>
        <button class="btn btn-danger btn-sm" type="button" data-act="del" title="Delete profile">&times;</button>
      </div>
    `;
    row.querySelector('[data-act="load"]').onclick = async () => {
      try {
        const cfg = await api(`/api/profiles/${encodeURIComponent(p.name)}`);
        suppressDirtyTrack = true;
        applyConfig(cfg);
        suppressDirtyTrack = false;
        $('profileSelect').value = p.name;
        renderWizardChrome();
        setSaveBadge(true, `Loaded: ${p.name}`);
        $('profileModalBackdrop').classList.add('hidden');
        toast(`Loaded profile "${p.name}"!`, 'ok');
      } catch (err) {
        toast(err.message, 'err');
      }
    };
    row.querySelector('[data-act="overwrite"]').onclick = async () => {
      try {
        const cfg = collectConfig();
        await api('/api/profiles', { method: 'POST', body: JSON.stringify({ name: p.name, config: cfg }) });
        await api('/api/session/autosave', { method: 'POST', body: JSON.stringify({ config: cfg, profileName: p.name }) });
        await refreshProfilesList();
        $('profileSelect').value = p.name;
        renderProfileManagerList();
        setSaveBadge(true, `Saved (${p.name})`);
        toast(`Updated profile "${p.name}" with current settings!`, 'ok');
      } catch (err) {
        toast(err.message, 'err');
      }
    };
    row.querySelector('[data-act="default"]').onclick = async () => {
      try {
        const nextDef = p.isDefault ? '' : p.name;
        await api('/api/profiles/meta', { method: 'POST', body: JSON.stringify({ defaultProfile: nextDef }) });
        await refreshProfilesList();
        renderProfileManagerList();
        toast(nextDef ? `"${nextDef}" set as default profile!` : 'Default profile cleared.', 'ok');
      } catch (err) {
        toast(err.message, 'err');
      }
    };
    row.querySelector('[data-act="del"]').onclick = async () => {
      if (!confirm(`Delete profile "${p.name}"?`)) return;
      try {
        await api(`/api/profiles/${encodeURIComponent(p.name)}`, { method: 'DELETE' });
        await refreshProfilesList();
        renderProfileManagerList();
        toast(`Deleted profile "${p.name}".`, 'info');
      } catch (err) {
        toast(err.message, 'err');
      }
    };
    box.appendChild(row);
  }
}

// === PROFILES ===
async function refreshProfilesList() {
  try {
    const { profiles, meta } = await api('/api/profiles');
    cachedProfilesData = profiles || [];
    if (meta) {
      cachedProfilesMeta = meta;
      if ($('chkAutoRestoreSession')) $('chkAutoRestoreSession').checked = meta.autoRestore !== false;
    }
    const sel = $('profileSelect');
    const cur = sel.value;
    sel.innerHTML = '<option value="">— Profiles —</option>' +
      cachedProfilesData.map((p) => `<option value="${escapeAttr(p.name)}">${p.isDefault ? '★ ' : ''}${escapeAttr(p.name)}</option>`).join('');
    if (cur) sel.value = cur;

    const batchBox = $('batchProfilesList');
    if (batchBox) {
      batchBox.innerHTML = cachedProfilesData.map(
        (p) => `<label><input type="checkbox" class="batch-profile-chk" value="${escapeAttr(p.name)}" checked /> ${escapeAttr(p.name)}</label>`
      ).join('');
    }

    const lowSel = $('smartLowProfile');
    const highSel = $('smartHighProfile');
    if (lowSel && highSel) {
      const prevLow = lowSel.value;
      const prevHigh = highSel.value;
      const optsHtml = cachedProfilesData.map((p) => `<option value="${escapeAttr(p.name)}">${escapeAttr(p.name)}</option>`).join('');
      lowSel.innerHTML = optsHtml;
      highSel.innerHTML = optsHtml;
      const hasLowDef = cachedProfilesData.some((p) => p.name === 'LowRAM_Rust_Win11');
      const hasHighDef = cachedProfilesData.some((p) => p.name === 'Win11_Clean_Pro');
      lowSel.value = prevLow || (hasLowDef ? 'LowRAM_Rust_Win11' : (cachedProfilesData[0]?.name || ''));
      highSel.value = prevHigh || (hasHighDef ? 'Win11_Clean_Pro' : (cachedProfilesData[cachedProfilesData.length - 1]?.name || ''));
    }
  } catch { /* ignore */ }
}

// === SYSTEM CHECK ===
async function checkSystem() {
  try {
    SYSTEM_INFO = await api('/api/system/check');
    const pAdmin = $('pillAdmin');
    pAdmin.textContent = SYSTEM_INFO.isAdmin ? 'OK (Admin)' : 'Not Admin';
    pAdmin.className = `pill ${SYSTEM_INFO.isAdmin ? 'pill-ok' : 'pill-warn'}`;
    $('adminBanner').classList.toggle('hidden', SYSTEM_INFO.isAdmin);

    const pOsc = $('pillOscdimg');
    pOsc.textContent = SYSTEM_INFO.oscdimgFound ? 'Found' : 'ADK Missing';
    pOsc.className = `pill ${SYSTEM_INFO.oscdimgFound ? 'pill-ok' : 'pill-err'}`;

    const pDism = $('pillDism');
    pDism.textContent = SYSTEM_INFO.dismExists ? 'OK' : 'Missing';
    pDism.className = `pill ${SYSTEM_INFO.dismExists ? 'pill-ok' : 'pill-err'}`;

    if (!$('isoWorkDir').value) $('isoWorkDir').value = SYSTEM_INFO.defaultWorkDir;
    if (!$('isoOutputPath').value) {
      $('isoOutputPath').value = `${SYSTEM_INFO.defaultOutputDir}\\Win11-64bit-En-WINSO.iso`;
    }
    if (!$('batchOutputDir').value) {
      $('batchOutputDir').value = `${SYSTEM_INFO.defaultOutputDir}\\WINSO_Batch_ISOs`;
    }
    if (!$('winPulseSourceDir').value && SYSTEM_INFO.winPulsePath) {
      $('winPulseSourceDir').value = SYSTEM_INFO.winPulsePath;
    }
  } catch (err) {
    toast(`System check error: ${err.message}`, 'err');
  }
}

// === WIRE EVENTS ===
function bindEvents() {
  initFsModalEvents();
  document.querySelectorAll('.nav-item').forEach((b) => {
    b.onclick = () => switchTab(b.dataset.tab);
  });
  $('btnQuickBuild').onclick = () => switchTab('build');

  // Wizard Prev / Next buttons
  $('btnWizPrev').onclick = () => {
    if (currentStepIndex > 0) switchTab(WIZARD_STEPS[currentStepIndex - 1].id);
  };
  $('btnWizNext').onclick = () => {
    if (currentStepIndex < WIZARD_STEPS.length - 1) {
      if (currentStepIndex === 0 && !$('isoSourcePath').value.trim()) {
        toast('Note: No source ISO selected yet — you can continue configuring and select it before building.', 'info');
      }
      visitedSteps.add(currentStepIndex);
      switchTab(WIZARD_STEPS[currentStepIndex + 1].id);
    } else {
      $('btnStartBuild').click();
    }
  };

  // Smart Universal ISO & IoT Compat toggles
  $('smartUniversalEnabled').onchange = toggleSmartUniversalSection;
  $('iotCompatEnabled').onchange = toggleIotCompatSection;

  // Browse buttons
  $('btnBrowseSourceIso').onclick = async () => {
    const p = await browseNative({ mode: 'file', title: 'Select Source Windows ISO', filter: 'ISO Files (*.iso)|*.iso|All Files (*.*)|*.*' });
    if (p) $('isoSourcePath').value = p;
  };
  $('btnBrowseOutputIso').onclick = async () => {
    const p = await browseNative({ mode: 'save', title: 'Save Custom ISO', filter: 'ISO Files (*.iso)|*.iso', defaultName: 'Win11-64bit-En-WINSO.iso' });
    if (p) $('isoOutputPath').value = p;
  };
  $('btnBrowseWorkDir').onclick = async () => {
    const p = await browseNative({ mode: 'folder', title: 'Select Temporary Work Folder' });
    if (p) $('isoWorkDir').value = p;
  };
  $('btnBrowseOfficeFolder').onclick = async () => {
    const p = await browseNative({ mode: 'folder', title: 'Select Offline Office Folder (containing setup.exe)' });
    if (p) $('officeSetupFolder').value = p;
  };
  $('btnBrowseStart2Bin').onclick = async () => {
    const p = await browseNative({ mode: 'file', title: 'Select start2.bin', filter: 'BIN Files (*.bin)|*.bin|All Files (*.*)|*.*' });
    if (p) $('taskbarStart2Bin').value = p;
  };
  $('btnBrowseWallpaper').onclick = async () => {
    const p = await browseNative({ mode: 'file', title: 'Select Wallpaper Image', filter: 'Images (*.jpg;*.jpeg;*.png)|*.jpg;*.jpeg;*.png|All Files (*.*)|*.*' });
    if (p) $('twWallpaperPath').value = p;
  };

  // Official Microsoft Windows Downloader controls
  $('btnToggleWinDownloader').onclick = () => {
    const box = $('winDownloaderBox');
    const willShow = box.classList.contains('hidden');
    box.classList.toggle('hidden');
    if (willShow && winDlCatalogItems.length === 0) {
      loadWinDownloadCatalog();
    }
  };
  $('winDlVersion').onchange = loadWinDownloadCatalog;
  $('winDlArch').onchange = filterWinDownloadOptions;
  $('btnBrowseWinDlDir').onclick = async () => {
    const p = await browseNative({ mode: 'folder', title: 'Select Folder to Save Official Windows ISO' });
    if (p) $('winDlSaveDir').value = p;
  };
  $('btnStartWinDownload').onclick = async () => {
    if (!winDlCurrentItem) return toast('Select a Windows version & language first.', 'err');
    if (!winDlCurrentItem.isDirectIso && !SYSTEM_INFO?.isAdmin) {
      return toast('ESD -> ISO conversion requires Administrator (WINSOBuilder.exe).', 'err');
    }
    try {
      await api('/api/win-download/start', {
        method: 'POST',
        body: JSON.stringify({
          url: winDlCurrentItem.url,
          sha1: winDlCurrentItem.sha1,
          fileName: winDlCurrentItem.fileName,
          isDirectIso: Boolean(winDlCurrentItem.isDirectIso),
          version: $('winDlVersion').value,
          languageCode: winDlCurrentItem.languageCode,
          architecture: winDlCurrentItem.architecture,
          build: winDlCurrentItem.build,
          saveDir: $('winDlSaveDir').value.trim()
        })
      });
      $('winDlProgressWrap').classList.remove('hidden');
      toast('Official Microsoft download started!', 'ok');
    } catch (err) {
      toast(err.message, 'err');
    }
  };
  $('btnCancelWinDownload').onclick = async () => {
    await api('/api/win-download/cancel', { method: 'POST' });
    toast('Download cancelled.', 'info');
  };

  // Inspect ISO
  $('btnInspectIso').onclick = async () => {
    const isoPath = $('isoSourcePath').value.trim();
    if (!isoPath) return toast('Select a source Windows ISO path first.', 'err');
    const btn = $('btnInspectIso');
    btn.disabled = true;
    btn.textContent = 'Inspecting...';
    try {
      const info = await api('/api/iso/inspect', { method: 'POST', body: JSON.stringify({ isoPath }) });
      $('isoInspectResult').classList.remove('hidden');
      $('isoInspectMeta').innerHTML = `
        <span class="pill pill-ok">Type: ${info.imageType}</span>
        <span class="pill pill-muted">ISO Size: ${info.isoSizeGb} GB</span>
        <span class="pill ${info.hasBios ? 'pill-ok' : 'pill-warn'}">BIOS: ${info.hasBios ? 'Yes' : 'No'}</span>
        <span class="pill ${info.hasEfi ? 'pill-ok' : 'pill-warn'}">UEFI: ${info.hasEfi ? 'Yes' : 'No'}</span>
        <span class="pill ${info.hasSxs ? 'pill-ok' : 'pill-muted'}">.NET 3.5 sxs: ${info.hasSxs ? 'Yes' : 'No'}</span>
      `;
      const grid = $('editionGrid');
      grid.innerHTML = '';
      info.editions.forEach((ed) => {
        const card = document.createElement('div');
        card.className = `edition-card ${Number($('isoEditionIndex').value) === ed.index ? 'selected' : ''}`;
        card.innerHTML = `
          <div class="ed-title">#${ed.index} — ${escapeAttr(ed.name)}</div>
          <div class="ed-meta">v${ed.version || '?'} &middot; ${ed.sizeGb} GB &middot; ${(ed.languages || []).join(', ')}</div>
        `;
        card.onclick = () => {
          $('isoEditionIndex').value = ed.index;
          grid.querySelectorAll('.edition-card').forEach((c) => c.classList.remove('selected'));
          card.classList.add('selected');
        };
        grid.appendChild(card);
      });
      toast(`Found ${info.editions.length} Windows editions inside the ISO.`, 'ok');
    } catch (err) {
      toast(err.message, 'err');
    } finally {
      btn.disabled = false;
      btn.textContent = 'Inspect ISO';
    }
  };

  // Debloat presets & search
  document.querySelectorAll('[data-preset]').forEach((btn) => {
    btn.onclick = () => applyDebloatPreset(btn.dataset.preset);
  });
  $('appxSearch').oninput = (e) => {
    const q = e.target.value.trim().toLowerCase();
    document.querySelectorAll('#appxList .check-item').forEach((el) => {
      el.classList.toggle('hidden', q && !el.dataset.search.includes(q));
    });
  };

  // Scoop Search & Cache controls
  $('btnScoopSearch').onclick = runScoopSearch;
  $('scoopSearchInput').onkeydown = (e) => { if (e.key === 'Enter') runScoopSearch(); };
  $('btnClearScoopResults').onclick = () => $('scoopResultsWrap').classList.add('hidden');

  $('btnScoopDownloadNow').onclick = async () => {
    if (stateScoopApps.length === 0) return toast('Select at least one Scoop app first.', 'err');
    const btn = $('btnScoopDownloadNow');
    btn.disabled = true;
    btn.textContent = 'Downloading packages... (please wait)';
    try {
      const res = await api('/api/scoop/download', {
        method: 'POST',
        body: JSON.stringify({ apps: stateScoopApps, includePrereqs: true })
      });
      updateScoopCacheMap(res.cache);
      renderScoopSelected();
      const okCount = (res.results || []).filter((r) => r.ok).length;
      const failList = (res.results || []).filter((r) => !r.ok);
      if (failList.length === 0) {
        toast(`Done! Downloaded ${okCount} packages (+7zip/git) to cache (${res.cache.totalMb} MB).`, 'ok');
      } else {
        toast(`Downloaded ${okCount}, failed ${failList.length}: ${failList.map((f) => f.name).join(', ')}`, 'err');
      }
    } catch (err) {
      toast(`Scoop cache download error: ${err.message}`, 'err');
    } finally {
      btn.disabled = false;
      btn.textContent = 'Download Selected to Cache Now';
    }
  };

  $('btnScoopClearCache').onclick = async () => {
    if (!confirm('Delete all cached packages in scoop-cache?')) return;
    await api('/api/scoop/cache', { method: 'DELETE' });
    updateScoopCacheMap({ files: [], totalMb: 0 });
    renderScoopSelected();
    toast('Scoop cache cleared.', 'ok');
  };

  // Ventoy WINSO_Repo Delta Sync controls
  $('btnBrowseVentoyRepo').onclick = async () => {
    const p = await browseNative({ mode: 'folder', title: 'Select WINSO_Repo Folder (local or on Ventoy USB)' });
    if (p) {
      $('ventoyRepoLocalDir').value = p;
      refreshVentoyRepoStatus();
    }
  };
  $('btnRefreshVentoyRepoStatus').onclick = refreshVentoyRepoStatus;
  $('btnSyncVentoyRepo').onclick = async () => {
    const btn = $('btnSyncVentoyRepo');
    btn.disabled = true;
    btn.textContent = 'Checking versions & downloading updates only... (please wait)';
    $('ventoyRepoReport').textContent = 'Checking all selected apps (Scoop, GitHub/Craft, WinRust, WinPulse)...';
    try {
      const res = await api('/api/repo/sync-updates', {
        method: 'POST',
        body: JSON.stringify({
          repoDir: $('ventoyRepoLocalDir').value.trim(),
          config: collectConfig()
        })
      });
      const dl = res.report?.downloaded || [];
      const ok = res.report?.upToDate || [];
      const er = res.report?.errors || [];
      $('ventoyRepoBadge').textContent = `WINSO_Repo: ${res.status.totalMb} MB (${res.status.scoopCount} Scoop · ${res.status.githubCount} GitHub)`;
      $('ventoyRepoReport').innerHTML =
        `<span style="color:#4ade80;"><strong>Downloaded/Updated (${dl.length}):</strong></span> ${escapeAttr(dl.map((x) => `${x.name} ${x.version}`).join(', ') || 'None (everything already up to date!)')}<br>` +
        `<span style="color:#7dd3fc;"><strong>Already Up to Date — Skipped (${ok.length}):</strong></span> ${escapeAttr(ok.map((x) => x.name).join(', ') || '—')}` +
        (er.length ? `<br><span style="color:#f87171;"><strong>Errors (${er.length}):</strong></span> ${escapeAttr(er.map((x) => `${x.name}: ${x.error}`).join(' | '))}` : '');
      toast(`WINSO_Repo sync complete! (${dl.length} updated, ${ok.length} already up to date)`, er.length ? 'info' : 'ok');
    } catch (err) {
      toast(`WINSO_Repo sync error: ${err.message}`, 'err');
      $('ventoyRepoReport').textContent = `Error: ${err.message}`;
    } finally {
      btn.disabled = false;
      btn.textContent = '🔄 Check & Download New Updates Only to WINSO_Repo';
    }
  };

  // WinPulse controls
  $('winPulseEnabled').onchange = toggleWinPulseSection;
  $('btnBrowseWinPulse').onclick = async () => {
    const p = await browseNative({ mode: 'folder', title: 'Select WinPulse Folder (containing WinPulse.exe)' });
    if (p) $('winPulseSourceDir').value = p;
  };
  $('btnPinWinPulseTaskbar').onclick = () => {
    const target = '%ALLUSERSPROFILE%\\Microsoft\\Windows\\Start Menu\\Programs\\WinPulse.lnk';
    if (stateTaskbarPins.some((x) => x.target === target)) {
      return toast('WinPulse is already pinned to the taskbar!');
    }
    stateTaskbarPins.push({ name: 'WinPulse', type: 'desktop', target });
    renderTaskbarPins();
    toast('Added WinPulse to Taskbar Pins (Step 07)!', 'ok');
  };

  // K-Lite & WinRAR controls
  $('kliteEnabled').onchange = toggleKliteSection;
  $('kliteMode').onchange = toggleKliteSection;
  $('kliteSetDefault').onchange = toggleKliteSection;
  $('btnBrowseKliteExe').onclick = async () => {
    const p = await browseNative({ mode: 'file', title: 'Select K-Lite Codec Pack Installer (.exe)', filter: 'EXE Files (*.exe)|*.exe' });
    if (p) $('kliteOfflinePath').value = p;
  };
  $('btnBrowseRarKey').onclick = async () => {
    const p = await browseNative({ mode: 'file', title: 'Select WinRAR License File (rarreg.key)', filter: 'WinRAR Key (rarreg.key;*.key)|rarreg.key;*.key|All Files (*.*)|*.*' });
    if (p) $('winrarKeyPath').value = p;
  };
  $('btnQuickAddWinRar').onclick = () => {
    addScoopApp({
      name: 'winrar',
      bucket: 'extras',
      isOfficialBucket: true,
      manifestUrl: 'https://raw.githubusercontent.com/ScoopInstaller/Extras/master/bucket/winrar.json',
      description: 'WinRAR archive manager (Scoop extras)'
    });
    const archSel = $('defApp_archives');
    if (archSel) archSel.value = 'winrar';
  };

  // Jump from Office card to Craft Apps step
  if ($('btnJumpToCraft')) $('btnJumpToCraft').onclick = () => switchTab('github');

  // Craft Apps & GitHub Releases controls
  async function addCraftPack(filterFn, label) {
    const targets = (ghCatalog.craftApps || []).filter(filterFn);
    for (const a of targets) {
      await resolveAndAddGitHubRepo(a.repo, a.name);
    }
    renderCraftGridOnly();
    toast(`Added pack: ${label} (${targets.length} apps)`, 'ok');
  }
  $('btnCraftAddLauncher').onclick = async () => {
    await resolveAndAddGitHubRepo('storytold/craft-launcher', 'Craft Launcher');
    renderCraftGridOnly();
  };
  $('btnCraftAddOfficePack').onclick = () => addCraftPack((a) => a.pack === 'office', 'Craft Office');
  $('btnCraftAddCreativePack').onclick = () => addCraftPack((a) => a.pack === 'creative', 'Creative & Design');
  $('btnCraftAddMediaPack').onclick = () => addCraftPack((a) => a.pack === 'media', 'Video & Audio');
  $('btnCraftAddToolsPack').onclick = () => addCraftPack((a) => a.pack === 'tools', 'Engineering & Tools');
  $('btnCraftAddAll').onclick = () => addCraftPack(() => true, 'Full Craft Suite');

  document.querySelectorAll('#craftCategoryFilter button').forEach((b) => {
    b.onclick = () => {
      craftActiveCategory = b.dataset.craftcat || 'all';
      document.querySelectorAll('#craftCategoryFilter button').forEach((x) => x.classList.toggle('active', x === b));
      renderCraftGridOnly();
    };
  });
  $('btnGhResolveRepo').onclick = async () => {
    const val = $('ghDirectRepo').value.trim();
    if (!val) return toast('Enter a GitHub owner/repo or URL.', 'err');
    const b = $('btnGhResolveRepo');
    b.disabled = true; b.textContent = 'Checking...';
    await resolveAndAddGitHubRepo(val);
    b.disabled = false; b.textContent = 'Resolve Release';
  };
  $('btnGhSearch').onclick = async () => {
    const q = $('ghSearchInput').value.trim();
    if (!q) return toast('Enter a GitHub search term.', 'err');
    const b = $('btnGhSearch');
    b.disabled = true; b.textContent = 'Searching...';
    try {
      const data = await api(`/api/github/search?q=${encodeURIComponent(q)}`);
      const wrap = $('ghSearchResultsWrap');
      const grid = $('ghSearchResultsGrid');
      wrap.classList.remove('hidden');
      grid.innerHTML = '';
      for (const r of data.results || []) {
        const card = document.createElement('div');
        card.className = 'scoop-res-item';
        card.innerHTML = `
          <div>
            <div class="scoop-res-head">
              <div class="scoop-res-title">${escapeAttr(r.repo)}</div>
              <span class="pill pill-muted">&#9733; ${r.stars}</span>
            </div>
            <div class="scoop-res-meta">
              ${r.language ? `<span class="pill pill-ok">${escapeAttr(r.language)}</span>` : ''}
            </div>
            <div class="scoop-res-desc mt-12">${escapeAttr(r.description || 'No description')}</div>
          </div>
          <div class="scoop-res-foot">
            <a href="${escapeAttr(r.htmlUrl)}" target="_blank" rel="noreferrer">GitHub &nearr;</a>
            <button class="btn btn-primary btn-sm" type="button">+ Add Release</button>
          </div>
        `;
        const ab = card.querySelector('button');
        ab.onclick = async () => {
          ab.disabled = true; ab.textContent = '...';
          await resolveAndAddGitHubRepo(r.repo, r.name);
          ab.disabled = false; ab.textContent = '+ Add Release';
        };
        grid.appendChild(card);
      }
    } catch (err) {
      toast(err.message, 'err');
    } finally {
      b.disabled = false; b.textContent = 'Search';
    }
  };
  $('ghSearchInput').onkeydown = (e) => { if (e.key === 'Enter') $('btnGhSearch').click(); };
  $('btnGhCloseResults').onclick = () => $('ghSearchResultsWrap').classList.add('hidden');
  $('btnGhDownloadAll').onclick = async () => {
    if (stateGithubApps.length === 0) return toast('No GitHub/Craft apps selected.', 'err');
    const b = $('btnGhDownloadAll');
    b.disabled = true; b.textContent = 'Downloading releases...';
    try {
      const res = await api('/api/github/download', { method: 'POST', body: JSON.stringify({ apps: stateGithubApps }) });
      updateGhCacheBadge(res.cache);
      renderGitHubSelected();
      const okN = (res.results || []).filter((x) => x.ok).length;
      toast(`Downloaded ${okN}/${stateGithubApps.length} GitHub Releases (${res.cache.totalMb} MB).`, okN > 0 ? 'ok' : 'err');
    } catch (err) {
      toast(err.message, 'err');
    } finally {
      b.disabled = false; b.textContent = 'Download Selected to Cache Now';
    }
  };
  $('btnGhClearCache').onclick = async () => {
    if (!confirm('Clear github-cache folder?')) return;
    await api('/api/github/cache', { method: 'DELETE' });
    updateGhCacheBadge({ files: [], totalMb: 0 });
    renderGitHubSelected();
    toast('GitHub cache cleared.', 'ok');
  };

  // Low-RAM, Brave RAM-Saver & WinRust controls
  $('lrRamTriggerMode').onchange = updateRamTriggerUI;
  $('lrWinRustEnabled').onchange = toggleWinRustSection;
  $('btnQuickAddBraveLowRam').onclick = () => {
    addScoopApp({
      name: 'brave',
      bucket: 'extras',
      isOfficialBucket: true,
      manifestUrl: 'https://raw.githubusercontent.com/ScoopInstaller/Extras/master/bucket/brave.json',
      description: 'Brave Browser (with RAM-Saver & Debloat Policies)'
    });
    $('lrBrowserRamSaver').checked = true;
    if ($('defApp_browser')) $('defApp_browser').value = 'brave';
    toast('Added Brave (Scoop), set as Default Browser, and enabled Brave RAM-Saver!', 'ok');
  };
  $('btnApplyLowRamPreset').onclick = () => {
    $('lrMergeSvcHost').checked = true;
    $('lrExtraServices').checked = true;
    $('lrMemCompression').checked = true;
    $('lrVisualEffects').checked = true;
    $('lrBackgroundApps').checked = true;
    $('lrGameDvr').checked = true;
    $('lrDeliveryOpt').checked = true;
    $('lrSysMain').checked = true;
    $('lrSearchIndex').checked = true;
    $('lrReplaceSearchEverything').checked = true;
    $('lrCompactOs').checked = true;
    $('lrBrowserRamSaver').checked = true;
    $('lrWinRustEnabled').checked = true;
    $('lrWinRustOffline').checked = true;
    toggleWinRustSection();
    applyDebloatPreset('aggressive');
    // Add ultra-light Rust replacements + Brave via Scoop
    const rustPicks = [
      { name: 'brave', bucket: 'extras', manifestUrl: 'https://raw.githubusercontent.com/ScoopInstaller/Extras/master/bucket/brave.json', description: 'Brave Browser (with RAM-Saver & Debloat Policies)' },
      { name: 'oculante', bucket: 'extras', manifestUrl: 'https://raw.githubusercontent.com/ScoopInstaller/Extras/master/bucket/oculante.json', description: 'Ultra-fast Rust image viewer (~15MB RAM)' },
      { name: 'alacritty', bucket: 'extras', manifestUrl: 'https://raw.githubusercontent.com/ScoopInstaller/Extras/master/bucket/alacritty.json', description: 'Lightweight GPU Rust terminal' },
      { name: 'sumatrapdf', bucket: 'extras', manifestUrl: 'https://raw.githubusercontent.com/ScoopInstaller/Extras/master/bucket/sumatrapdf.json', description: 'Tiny RAM PDF viewer (~10MB RAM)' },
      { name: 'mpc-hc-fork', bucket: 'extras', manifestUrl: 'https://raw.githubusercontent.com/ScoopInstaller/Extras/master/bucket/mpc-hc-fork.json', description: 'Lightweight Media Player Classic' }
    ];
    for (const rp of rustPicks) {
      if (!isScoopAppSelected(rp)) stateScoopApps.push({ ...rp, isOfficialBucket: true, version: '' });
    }
    renderScoopSelected();
    if ($('defApp_browser')) $('defApp_browser').value = 'brave';
    if ($('defApp_pdf')) $('defApp_pdf').value = 'sumatra';
    if ($('defApp_media')) $('defApp_media').value = 'mpchc';
    toast('Applied complete Low-RAM + WinRust + Brave RAM-Saver Preset!', 'ok');
  };

  // Clone My PC Drivers & Defaults
  $('btnClonePcDrivers').onclick = async () => {
    if (!SYSTEM_INFO?.isAdmin) return toast('Driver export requires Administrator (launch WINSOBuilder.exe).', 'err');
    const b = $('btnClonePcDrivers');
    b.disabled = true; b.textContent = 'Exporting drivers...';
    try {
      const r = await api('/api/system/export-drivers', { method: 'POST', body: JSON.stringify({}) });
      stateDrivers.push({ path: r.destination, includeBoot: false });
      renderDrivers();
      toast(`Exported ${r.driverCount} drivers (${r.sizeMb} MB) and added automatically!`, 'ok');
    } catch (err) {
      toast(err.message, 'err');
    } finally {
      b.disabled = false; b.textContent = 'Clone Drivers from This PC';
    }
  };

  $('btnClonePcDefaults').onclick = async () => {
    if (!SYSTEM_INFO?.isAdmin) return toast('Default Apps export requires Administrator.', 'err');
    const b = $('btnClonePcDefaults');
    b.disabled = true; b.textContent = 'Exporting...';
    try {
      const r = await api('/api/system/export-defaults', { method: 'POST', body: JSON.stringify({}) });
      const keepExts = new Set(['.htm', '.html', 'http', 'https', '.pdf', '.mp4', '.mkv', '.avi', '.mp3', '.flac', '.jpg', '.jpeg', '.png', '.webp', '.txt', '.zip', '.rar', '.7z']);
      let added = 0;
      for (const a of (r.associations || [])) {
        if (keepExts.has(String(a.identifier || '').toLowerCase())) {
          if (!stateCustomAssoc.some((x) => x.identifier.toLowerCase() === a.identifier.toLowerCase())) {
            stateCustomAssoc.push({ identifier: a.identifier, progId: a.progId, appName: a.appName });
            added++;
          }
        }
      }
      renderCustomAssoc();
      toast(`Imported ${added} key file associations from this PC (total on PC: ${r.count}).`, 'ok');
    } catch (err) {
      toast(err.message, 'err');
    } finally {
      b.disabled = false; b.textContent = 'Clone Default Apps from This PC';
    }
  };

  // Auto-Partitioning, Account Mode & Wi-Fi Auto-Connect
  $('unAccountMode').onchange = updateAccountModeUI;
  $('unPartitionMode').onchange = updatePartitionUI;
  $('wifiEnabled').onchange = toggleWifiSection;
  $('btnScanWifi').onclick = async () => {
    try {
      const { profiles } = await api('/api/system/wifi-profiles');
      const sel = $('wifiDetectedSelect');
      if (!profiles.length) {
        sel.innerHTML = '<option value="">— No Wi-Fi profiles found —</option>';
        return toast('No saved Wi-Fi networks found on this PC.');
      }
      sel.innerHTML = profiles.map((p) => `<option value="${escapeAttr(p)}">${escapeAttr(p)}</option>`).join('');
      toast(`Found ${profiles.length} saved Wi-Fi networks.`, 'ok');
    } catch (err) {
      toast(err.message, 'err');
    }
  };
  $('btnExportWifi').onclick = async () => {
    const ssid = $('wifiDetectedSelect').value;
    if (!ssid) return toast('Click "Scan Wi-Fi" first and select a network.', 'err');
    try {
      const r = await api('/api/system/wifi-export', { method: 'POST', body: JSON.stringify({ ssid }) });
      if (!stateWifiXmlFiles.includes(r.filePath)) stateWifiXmlFiles.push(r.filePath);
      if (!$('wifiSsid').value) $('wifiSsid').value = ssid;
      renderWifiXmlList();
      toast(`Exported Wi-Fi profile "${ssid}" for auto-connect!`, 'ok');
    } catch (err) {
      toast(err.message, 'err');
    }
  };

  // Multi-ISO Batch Builder
  $('btnBrowseBatchOut').onclick = async () => {
    const p = await browseNative({ mode: 'folder', title: 'Select Output Folder for Batch ISOs' });
    if (p) $('batchOutputDir').value = p;
  };
  $('btnStartBatchBuild').onclick = async () => {
    const sourcePath = $('isoSourcePath').value.trim();
    const outputDir = $('batchOutputDir').value.trim();
    const profileNames = [...document.querySelectorAll('.batch-profile-chk:checked')].map((c) => c.value);
    if (!sourcePath) {
      switchTab('iso');
      return toast('Select a source Windows ISO in Step 01 first.', 'err');
    }
    if (profileNames.length < 2) return toast('Select at least 2 profiles for Batch Build.', 'err');
    if (!SYSTEM_INFO?.isAdmin) return toast('Batch Build requires Administrator (launch WINSOBuilder.exe)!', 'err');
    $('buildTerminal').innerHTML = '';
    try {
      await api('/api/build/batch', {
        method: 'POST',
        body: JSON.stringify({
          sourcePath,
          outputDir,
          workDir: $('isoWorkDir').value.trim(),
          editionIndex: Number($('isoEditionIndex').value) || 1,
          profileNames
        })
      });
      toast(`Started Multi-ISO Batch Build for ${profileNames.length} profiles!`, 'ok');
    } catch (err) {
      toast(err.message, 'err');
    }
  };

  // USB / Ventoy buttons
  $('btnRefreshUsb').onclick = refreshUsbDrivesUI;
  $('btnBrowseUsbIso').onclick = async () => {
    const p = await browseNative({ mode: 'file', title: 'Select ISO for USB Writing', filter: 'ISO Files (*.iso)|*.iso' });
    if (p) $('usbIsoPath').value = p;
  };

  // Dynamic add buttons
  $('btnAddInstaller').onclick = async () => {
    const p = await browseNative({
      mode: 'file',
      title: 'Select Offline Installer (.exe / .msi / .ps1 / .bat)',
      filter: 'Installers (*.exe;*.msi;*.ps1;*.bat;*.cmd)|*.exe;*.msi;*.ps1;*.bat;*.cmd|All Files (*.*)|*.*'
    });
    if (!p) return;
    const base = p.split(/[\\/]/).pop().replace(/\.[^.]+$/, '');
    stateInstallers.push({ name: base, path: p, args: guessSilentArgs(p), phase: 'setupcomplete' });
    renderInstallers();
  };

  $('btnAddDriver').onclick = async () => {
    const p = await browseNative({ mode: 'folder', title: 'Select Drivers Folder (.inf)' });
    if (!p) return;
    stateDrivers.push({ path: p, includeBoot: false });
    renderDrivers();
  };

  $('btnAddExtraCopy').onclick = async () => {
    const p = await browseNative({ mode: 'folder', title: 'Select Folder to Copy to C:\\' });
    if (!p) return;
    const folderName = p.split(/[\\/]/).pop() || 'Extras';
    stateExtraCopies.push({ source: p, destRel: `WinForge\\${folderName}` });
    renderExtraCopies();
  };

  $('btnAddCustomAssoc').onclick = () => {
    stateCustomAssoc.push({ identifier: '.mkv', progId: 'VLC.mkv', appName: 'VLC media player' });
    renderCustomAssoc();
  };

  $('btnAddCustomPin').onclick = () => {
    stateTaskbarPins.push({ name: 'Custom App', type: 'desktop', target: '%ALLUSERSPROFILE%\\Microsoft\\Windows\\Start Menu\\Programs\\MyApp.lnk' });
    renderTaskbarPins();
  };

  $('btnAddRegFile').onclick = async () => {
    const p = await browseNative({ mode: 'file', title: 'Select Registry File (.reg)', filter: 'Registry Files (*.reg)|*.reg' });
    if (!p) return;
    stateCustomRegs.push(p);
    renderCustomRegs();
  };

  $('officeEnabled').onchange = toggleOfficeSection;
  $('winActMode').onchange = updateActivationVisibility;
  $('officeActMode').onchange = updateActivationVisibility;

  // Profile Save / Load & In-App Profile Manager Modal
  const openProfileModal = async () => {
    await refreshProfilesList();
    renderProfileManagerList();
    $('newProfileNameInput').value = $('profileSelect').value || '';
    $('profileModalBackdrop').classList.remove('hidden');
  };
  $('btnManageProfiles').onclick = openProfileModal;
  $('profileModalClose').onclick = () => $('profileModalBackdrop').classList.add('hidden');
  $('profileModalDone').onclick = () => $('profileModalBackdrop').classList.add('hidden');

  $('btnModalSaveProfile').onclick = async () => {
    const name = $('newProfileNameInput').value.trim();
    if (!name) return toast('Enter a profile name first.', 'err');
    try {
      const cfg = collectConfig();
      await api('/api/profiles', { method: 'POST', body: JSON.stringify({ name, config: cfg }) });
      await api('/api/session/autosave', { method: 'POST', body: JSON.stringify({ config: cfg, profileName: name }) });
      await refreshProfilesList();
      $('profileSelect').value = name;
      renderProfileManagerList();
      setSaveBadge(true, `Saved (${name})`);
      toast(`Profile "${name}" saved!`, 'ok');
    } catch (err) {
      toast(err.message, 'err');
    }
  };
  $('newProfileNameInput').onkeydown = (e) => { if (e.key === 'Enter') $('btnModalSaveProfile').click(); };

  $('chkAutoRestoreSession').onchange = async (e) => {
    try {
      await api('/api/profiles/meta', { method: 'POST', body: JSON.stringify({ autoRestore: e.target.checked }) });
      toast(e.target.checked ? 'Startup settings restore enabled!' : 'Startup settings restore disabled.', 'info');
    } catch { /* ignore */ }
  };

  $('btnExportJsonBackup').onclick = () => {
    const cfg = collectConfig();
    const blob = new Blob([JSON.stringify(cfg, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `WINSO-Settings-Backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    toast('Exported settings backup (.json)!', 'ok');
  };

  $('btnImportJsonBackup').onclick = () => $('importJsonFileInput').click();
  $('importJsonFileInput').onchange = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const txt = await file.text();
      const cfg = JSON.parse(txt);
      suppressDirtyTrack = true;
      applyConfig(cfg);
      suppressDirtyTrack = false;
      renderWizardChrome();
      setSaveBadge(false);
      $('profileModalBackdrop').classList.add('hidden');
      toast(`Imported settings from "${file.name}"! Click "Save" to keep them.`, 'ok');
    } catch (err) {
      toast(`Invalid JSON file: ${err.message}`, 'err');
    } finally {
      e.target.value = '';
    }
  };

  $('btnResetFactoryDefaults').onclick = async () => {
    if (!confirm('Reset saved startup settings back to factory defaults? (Your named profiles will NOT be deleted.)')) return;
    await api('/api/session/autosave', { method: 'DELETE' });
    location.reload();
  };

  $('btnSaveProfile').onclick = saveCurrentSettingsManually;

  $('btnLoadProfile').onclick = async () => {
    const name = $('profileSelect').value;
    if (!name) return openProfileModal();
    try {
      const cfg = await api(`/api/profiles/${encodeURIComponent(name)}`);
      suppressDirtyTrack = true;
      applyConfig(cfg);
      suppressDirtyTrack = false;
      renderWizardChrome();
      setSaveBadge(true, `Loaded: ${name}`);
      toast(`Loaded profile "${name}".`, 'ok');
    } catch (err) {
      toast(err.message, 'err');
    }
  };

  // Track unsaved edits visually ONLY (never auto-save to disk until the user clicks "Save")
  const NON_EDIT_BTNS = new Set([
    'btnInspectIso', 'btnRefreshPreview', 'btnExportScripts', 'btnStartBuild', 'btnCancelBuild',
    'btnRefreshUsb', 'btnCheckWinPulse', 'btnRefreshRepoStatus',
    'btnScanWinCatalog', 'btnStartWinDownload', 'btnScoopSearch', 'btnGhSearch', 'btnRunBatchBuild'
  ]);
  const contentArea = document.querySelector('.content-scroll');
  if (contentArea) {
    contentArea.addEventListener('change', () => { renderWizardChrome(); markSettingsDirty(); });
    contentArea.addEventListener('input', () => markSettingsDirty());
    contentArea.addEventListener('click', (e) => {
      const btn = e.target.closest('button');
      if (btn && !NON_EDIT_BTNS.has(btn.id)) {
        setTimeout(() => { renderWizardChrome(); markSettingsDirty(); }, 120);
      }
    });
  }

  // Preview, Export, Start & Cancel Build
  $('btnRefreshPreview').onclick = refreshPreview;

  $('btnExportScripts').onclick = async () => {
    try {
      const res = await api('/api/export-scripts', { method: 'POST', body: JSON.stringify(collectConfig()) });
      toast(`Scripts exported to: ${res.stagingDir}`, 'ok');
      appendTerminalLine({ level: 'success', text: `[EXPORT] Scripts & XML ready in: ${res.stagingDir}` });
      appendTerminalLine({ level: 'info', text: `[EXPORT] You can also run manually (as Admin): powershell -ExecutionPolicy Bypass -File "${res.buildScript}"` });
    } catch (err) {
      toast(err.message, 'err');
    }
  };

  $('btnStartBuild').onclick = async () => {
    const cfg = collectConfig();
    if (!cfg.iso.sourcePath) {
      switchTab('iso');
      return toast('Select a source Windows ISO in Step 01 first.', 'err');
    }
    if (!SYSTEM_INFO?.isAdmin) {
      return toast('DISM ISO Build requires Administrator (launch WINSOBuilder.exe)!', 'err');
    }
    $('buildTerminal').innerHTML = '';
    try {
      await api('/api/build/start', { method: 'POST', body: JSON.stringify(cfg) });
      toast('Custom Windows ISO build started!', 'ok');
    } catch (err) {
      toast(err.message, 'err');
    }
  };

  $('btnCancelBuild').onclick = async () => {
    if (!confirm('Are you sure you want to cancel the build? Mounts and registry hives will be cleaned up automatically.')) return;
    await api('/api/build/cancel', { method: 'POST' });
    toast('Cancellation and cleanup initiated.', 'info');
  };
}

// === INIT ===
async function init() {
  CATALOG = await api('/api/catalog');
  renderCatalogUI();
  renderInstallers();
  renderDrivers();
  renderExtraCopies();
  renderCustomAssoc();
  renderTaskbarPins();
  renderCustomRegs();
  toggleOfficeSection();
  toggleKliteSection();
  toggleWinRustSection();
  updateRamTriggerUI();
  toggleWifiSection();
  toggleSmartUniversalSection();
  toggleWinPulseSection();
  toggleIotCompatSection();
  updateAccountModeUI();
  updatePartitionUI();
  updateActivationVisibility();
  bindEvents();
  renderWizardChrome();
  await Promise.all([checkSystem(), refreshProfilesList(), initScoopPanel(), initGitHubAndCraftPanel(), refreshVentoyRepoStatus()]);
  await restoreLastSessionOnStartup();
  suppressDirtyTrack = false;
  renderWizardChrome();
  connectBuildStream();
  connectWinDownloadStream();
  // Keep lifecycle SSE open so closing the window shuts down WINSO Builder cleanly
  const lifecycleEs = new EventSource('/api/lifecycle/stream');
  window.addEventListener('beforeunload', (e) => {
    if (busy.build || busy.winDownload || busy.jobs > 0) e.preventDefault();
  });
  window.addEventListener('pagehide', () => {
    try { lifecycleEs.close(); } catch { /* ignore */ }
  });
}

init().catch((err) => {
  console.error(err);
  toast(`Startup error: ${err.message}`, 'err');
});
