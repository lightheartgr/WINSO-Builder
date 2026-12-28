import path from 'path';
import { DEFAULT_APPS_CATALOG, LOCALES } from './catalog.js';
import { generateWifiProfileXml } from './pro-tools.js';

function escapeXml(str = '') {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function escapePsSingle(str = '') {
  return String(str).replace(/'/g, "''");
}

function sanitizeLabel(label = 'WINFORGE_ISO') {
  return String(label || 'WINFORGE_ISO')
    .toUpperCase()
    .replace(/[^A-Z0-9_]/g, '_')
    .slice(0, 32) || 'WINFORGE_ISO';
}

// The build script wipes its working directory, so it must never be the folder the user picked:
// it always works in (and only ever deletes) this dedicated subfolder.
const BUILD_TEMP_FOLDER = 'WINSO_Build_Temp';

export function resolveBuildTempDir(workRoot) {
  const root = String(workRoot || '').trim();
  return path.basename(root) === BUILD_TEMP_FOLDER ? root : path.join(root, BUILD_TEMP_FOLDER);
}

// Apps from `apps` that `tierApps` does not already include
function appsMissingFrom(tierApps, apps, keyOf) {
  const present = new Set(tierApps.map(keyOf));
  return apps.filter((a) => !present.has(keyOf(a)));
}

// "/S" is the generic .exe silent switch that older versions pre-filled for every file type.
function getPs1Args(app) {
  const args = String(app.args || '').trim();
  return args.toUpperCase() === '/S' ? '' : args;
}

export function generateDefaultAssociationsXml(config) {
  const defaults = config.defaultApps || {};
  const entriesMap = new Map();

  for (const [catKey, catDef] of Object.entries(DEFAULT_APPS_CATALOG)) {
    const selectedId = defaults[catKey];
    if (!selectedId || selectedId === 'keep') continue;
    const opt = catDef.options.find((o) => o.id === selectedId);
    if (opt && Array.isArray(opt.entries)) {
      for (const e of opt.entries) {
        entriesMap.set(e.identifier.toLowerCase(), e);
      }
    }
  }

  if (Array.isArray(defaults.customEntries)) {
    for (const row of defaults.customEntries) {
      if (row && row.identifier && row.progId) {
        entriesMap.set(String(row.identifier).trim().toLowerCase(), {
          identifier: String(row.identifier).trim(),
          progId: String(row.progId).trim(),
          appName: String(row.appName || row.progId).trim()
        });
      }
    }
  }

  if (entriesMap.size === 0) {
    return '';
  }

  const lines = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<DefaultAssociations>'
  ];

  for (const e of entriesMap.values()) {
    lines.push(
      `  <Association Identifier="${escapeXml(e.identifier)}" ProgId="${escapeXml(e.progId)}" ApplicationName="${escapeXml(e.appName)}" />`
    );
  }

  lines.push('</DefaultAssociations>');
  return lines.join('\r\n') + '\r\n';
}

export function generateLayoutModificationXml(config) {
  const taskbar = config.taskbar || {};
  const pins = Array.isArray(taskbar.pins) ? taskbar.pins.filter((p) => p && p.target) : [];
  if (!taskbar.enabled && pins.length === 0) {
    return '';
  }

  const placement = taskbar.replaceExisting ? 'Replace' : 'Append';
  const pinLines = pins.map((p) => {
    if (p.type === 'uwp') {
      return `          <taskbar:UWA AppUserModelID="${escapeXml(p.target)}" />`;
    }
    return `          <taskbar:DesktopApp DesktopApplicationLinkPath="${escapeXml(p.target)}" />`;
  });

  return [
    '<?xml version="1.0" encoding="utf-8"?>',
    '<LayoutModificationTemplate',
    '    xmlns="http://schemas.microsoft.com/Start/2014/LayoutModification"',
    '    xmlns:defaultlayout="http://schemas.microsoft.com/Start/2014/FullDefaultLayout"',
    '    xmlns:start="http://schemas.microsoft.com/Start/2014/StartLayout"',
    '    xmlns:taskbar="http://schemas.microsoft.com/Start/2014/TaskbarLayout"',
    '    Version="1">',
    '  <CustomTaskbarLayoutCollection PinListPlacement="' + placement + '">',
    '    <defaultlayout:TaskbarLayout>',
    '      <taskbar:TaskbarPinList>',
    ...(pinLines.length > 0 ? pinLines : ['          <!-- Empty taskbar pin list -->']),
    '      </taskbar:TaskbarPinList>',
    '    </defaultlayout:TaskbarLayout>',
    '  </CustomTaskbarLayoutCollection>',
    '</LayoutModificationTemplate>',
    ''
  ].join('\r\n');
}

export function generateOfficeConfigXml(config) {
  const office = config.office || {};
  if (!office.enabled) return '';

  const productId = office.productId || 'ProPlus2024Volume';
  const channel = office.channel || 'PerpetualVL2024';
  const lang = office.language || 'el-gr';
  const arch = office.arch || '64';
  const excludeApps = Array.isArray(office.excludeApps) ? office.excludeApps : [];
  const act = config.activation?.office || {};

  let pidKeyAttr = '';
  if (act.mode === 'mak' && act.productKey && act.productKey.trim()) {
    pidKeyAttr = ` PIDKEY="${escapeXml(act.productKey.trim())}"`;
  }

  const excludes = excludeApps
    .map((app) => `      <ExcludeApp ID="${escapeXml(app)}" />`)
    .join('\r\n');

  const lines = [
    '<Configuration>',
    `  <Add OfficeClientEdition="${escapeXml(arch)}" Channel="${escapeXml(channel)}">`,
    `    <Product ID="${escapeXml(productId)}"${pidKeyAttr}>`,
    `      <Language ID="${escapeXml(lang)}" />`,
    ...(office.secondaryLanguage ? [`      <Language ID="${escapeXml(office.secondaryLanguage)}" />`] : []),
    ...(excludes ? [excludes] : []),
    '    </Product>',
    '  </Add>',
    '  <Property Name="AUTOACTIVATE" Value="1" />',
    '  <Property Name="FORCEAPPSHUTDOWN" Value="TRUE" />',
    '  <Updates Enabled="TRUE" />',
    '  <RemoveMSI />',
    '  <Display Level="None" AcceptEULA="TRUE" />',
    '</Configuration>',
    ''
  ];

  return lines.join('\r\n');
}

export function generateAutounattendXml(config) {
  const unattend = config.unattend || {};
  const winAct = config.activation?.windows || {};
  const offAct = config.activation?.office || {};
  const tweaks = config.tweaks || {};
  const iso = config.iso || {};

  const primaryLocale = unattend.uiLanguage || 'el-GR';
  const primaryLocaleDef = LOCALES.find((l) => l.id === primaryLocale) || LOCALES[0];
  let inputLocale = primaryLocaleDef.keyboard;
  if (unattend.dualKeyboardEnUs && primaryLocale !== 'en-US') {
    inputLocale = `0409:00000409;${primaryLocaleDef.keyboard}`;
  }

  const timeZone = unattend.timeZone || 'GTB Standard Time';
  const computerName = (unattend.computerName || '').trim();
  const username = (unattend.username || '').trim();
  const password = unattend.password || '';

  // Windows PE RunSynchronous commands (Win11 hardware bypass)
  const peCommands = [];
  if (unattend.bypassWin11Checks) {
    peCommands.push(
      'reg add "HKLM\\SYSTEM\\Setup\\LabConfig" /v BypassTPMCheck /t REG_DWORD /d 1 /f',
      'reg add "HKLM\\SYSTEM\\Setup\\LabConfig" /v BypassSecureBootCheck /t REG_DWORD /d 1 /f',
      'reg add "HKLM\\SYSTEM\\Setup\\LabConfig" /v BypassRAMCheck /t REG_DWORD /d 1 /f',
      'reg add "HKLM\\SYSTEM\\Setup\\LabConfig" /v BypassCPUCheck /t REG_DWORD /d 1 /f',
      'reg add "HKLM\\SYSTEM\\Setup\\LabConfig" /v BypassStorageCheck /t REG_DWORD /d 1 /f'
    );
  }

  const peRunSyncXml = peCommands.length
    ? `      <RunSynchronous>\r\n${peCommands
        .map(
          (cmd, idx) =>
            `        <RunSynchronousCommand wcm:action="add">\r\n` +
            `          <Order>${idx + 1}</Order>\r\n` +
            `          <Path>${escapeXml(cmd)}</Path>\r\n` +
            `        </RunSynchronousCommand>`
        )
        .join('\r\n')}\r\n      </RunSynchronous>`
    : '';

  // Account Mode: 'auto-local' (Zero-Touch pre-created local Admin), 'ask-local' (OOBE asks ONLY local username/pass, no MSA), 'normal-oobe'
  const accountMode = unattend.accountMode || (username ? 'auto-local' : 'ask-local');
  const effectiveUsername = accountMode === 'auto-local' ? (username || 'User') : '';

  // Specialize RunSynchronous commands (BypassNRO always enables "I don't have internet" when offline, without blocking MSA when online)
  const specCommands = [];
  if (unattend.bypassMicrosoftAccount || accountMode !== 'normal-oobe' || accountMode === 'normal-oobe') {
    specCommands.push(
      'reg add "HKLM\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\OOBE" /v BypassNRO /t REG_DWORD /d 1 /f'
    );
  }
  if (accountMode === 'ask-local') {
    // Ensure OOBE creates strictly a Local Account without asking for Microsoft Account
    specCommands.push(
      'reg add "HKLM\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\OOBE" /v HideOnlineAccountScreens /t REG_DWORD /d 1 /f'
    );
  }

  const specRunSyncXml = specCommands.length
    ? `    <component name="Microsoft-Windows-Deployment" processorArchitecture="amd64" publicKeyToken="31bf3856ad364e35" language="neutral" versionScope="nonSxS" xmlns:wcm="http://schemas.microsoft.com/WMIConfig/2002/State">\r\n` +
      `      <RunSynchronous>\r\n${specCommands
        .map(
          (cmd, idx) =>
            `        <RunSynchronousCommand wcm:action="add">\r\n` +
            `          <Order>${idx + 1}</Order>\r\n` +
            `          <Path>${escapeXml(cmd)}</Path>\r\n` +
            `        </RunSynchronousCommand>`
        )
        .join('\r\n')}\r\n      </RunSynchronous>\r\n    </component>`
    : '';

  // Product key XML in Windows PE (user-supplied key, or skip prompt for MAS / OEM / none)
  let productKeyXml = '';
  if ((winAct.mode === 'key' || winAct.mode === 'kms') && winAct.productKey && winAct.productKey.trim()) {
    productKeyXml =
      `        <ProductKey>\r\n` +
      `          <Key>${escapeXml(winAct.productKey.trim())}</Key>\r\n` +
      `          <WillShowUI>OnError</WillShowUI>\r\n` +
      `        </ProductKey>`;
  } else if (unattend.skipProductKeyPrompt) {
    productKeyXml =
      `        <ProductKey>\r\n` +
      `          <Key></Key>\r\n` +
      `          <WillShowUI>Never</WillShowUI>\r\n` +
      `        </ProductKey>`;
  }

  // Auto-Partitioning XML (GPT/UEFI Single, GPT/UEFI Split C+D, MBR/BIOS Single, or Interactive)
  const partMode = unattend.partitionMode || 'interactive';
  const cDriveMb = Math.max(40, Number(unattend.cDriveGb) || 120) * 1024;
  let diskConfigXml = '';
  let installToXml = '';

  if (partMode === 'gpt-single') {
    diskConfigXml =
      `      <DiskConfiguration>\r\n` +
      `        <Disk wcm:action="add">\r\n` +
      `          <DiskID>0</DiskID>\r\n` +
      `          <WillWipeDisk>true</WillWipeDisk>\r\n` +
      `          <CreatePartitions>\r\n` +
      `            <CreatePartition wcm:action="add"><Order>1</Order><Type>EFI</Type><Size>260</Size></CreatePartition>\r\n` +
      `            <CreatePartition wcm:action="add"><Order>2</Order><Type>MSR</Type><Size>16</Size></CreatePartition>\r\n` +
      `            <CreatePartition wcm:action="add"><Order>3</Order><Type>Primary</Type><Extend>true</Extend></CreatePartition>\r\n` +
      `          </CreatePartitions>\r\n` +
      `          <ModifyPartitions>\r\n` +
      `            <ModifyPartition wcm:action="add"><Order>1</Order><PartitionID>1</PartitionID><Label>System</Label><Format>FAT32</Format></ModifyPartition>\r\n` +
      `            <ModifyPartition wcm:action="add"><Order>2</Order><PartitionID>3</PartitionID><Label>Windows</Label><Letter>C</Letter><Format>NTFS</Format></ModifyPartition>\r\n` +
      `          </ModifyPartitions>\r\n` +
      `        </Disk>\r\n` +
      `      </DiskConfiguration>`;
    installToXml =
      `          <InstallTo>\r\n` +
      `            <DiskID>0</DiskID>\r\n` +
      `            <PartitionID>3</PartitionID>\r\n` +
      `          </InstallTo>`;
  } else if (partMode === 'gpt-split') {
    diskConfigXml =
      `      <DiskConfiguration>\r\n` +
      `        <Disk wcm:action="add">\r\n` +
      `          <DiskID>0</DiskID>\r\n` +
      `          <WillWipeDisk>true</WillWipeDisk>\r\n` +
      `          <CreatePartitions>\r\n` +
      `            <CreatePartition wcm:action="add"><Order>1</Order><Type>EFI</Type><Size>260</Size></CreatePartition>\r\n` +
      `            <CreatePartition wcm:action="add"><Order>2</Order><Type>MSR</Type><Size>16</Size></CreatePartition>\r\n` +
      `            <CreatePartition wcm:action="add"><Order>3</Order><Type>Primary</Type><Size>${cDriveMb}</Size></CreatePartition>\r\n` +
      `            <CreatePartition wcm:action="add"><Order>4</Order><Type>Primary</Type><Extend>true</Extend></CreatePartition>\r\n` +
      `          </CreatePartitions>\r\n` +
      `          <ModifyPartitions>\r\n` +
      `            <ModifyPartition wcm:action="add"><Order>1</Order><PartitionID>1</PartitionID><Label>System</Label><Format>FAT32</Format></ModifyPartition>\r\n` +
      `            <ModifyPartition wcm:action="add"><Order>2</Order><PartitionID>3</PartitionID><Label>Windows</Label><Letter>C</Letter><Format>NTFS</Format></ModifyPartition>\r\n` +
      `            <ModifyPartition wcm:action="add"><Order>3</Order><PartitionID>4</PartitionID><Label>Data</Label><Letter>D</Letter><Format>NTFS</Format></ModifyPartition>\r\n` +
      `          </ModifyPartitions>\r\n` +
      `        </Disk>\r\n` +
      `      </DiskConfiguration>`;
    installToXml =
      `          <InstallTo>\r\n` +
      `            <DiskID>0</DiskID>\r\n` +
      `            <PartitionID>3</PartitionID>\r\n` +
      `          </InstallTo>`;
  } else if (partMode === 'mbr-single') {
    diskConfigXml =
      `      <DiskConfiguration>\r\n` +
      `        <Disk wcm:action="add">\r\n` +
      `          <DiskID>0</DiskID>\r\n` +
      `          <WillWipeDisk>true</WillWipeDisk>\r\n` +
      `          <CreatePartitions>\r\n` +
      `            <CreatePartition wcm:action="add"><Order>1</Order><Type>Primary</Type><Size>100</Size></CreatePartition>\r\n` +
      `            <CreatePartition wcm:action="add"><Order>2</Order><Type>Primary</Type><Extend>true</Extend></CreatePartition>\r\n` +
      `          </CreatePartitions>\r\n` +
      `          <ModifyPartitions>\r\n` +
      `            <ModifyPartition wcm:action="add"><Order>1</Order><PartitionID>1</PartitionID><Active>true</Active><Label>System Reserved</Label><Format>NTFS</Format></ModifyPartition>\r\n` +
      `            <ModifyPartition wcm:action="add"><Order>2</Order><PartitionID>2</PartitionID><Label>Windows</Label><Letter>C</Letter><Format>NTFS</Format></ModifyPartition>\r\n` +
      `          </ModifyPartitions>\r\n` +
      `        </Disk>\r\n` +
      `      </DiskConfiguration>`;
    installToXml =
      `          <InstallTo>\r\n` +
      `            <DiskID>0</DiskID>\r\n` +
      `            <PartitionID>2</PartitionID>\r\n` +
      `          </InstallTo>`;
  } else {
    // Interactive mode: ALWAYS force Windows Setup to show the Disk/Partition selection screen
    diskConfigXml =
      `      <DiskConfiguration>\r\n` +
      `        <WillShowUI>Always</WillShowUI>\r\n` +
      `      </DiskConfiguration>`;
  }

  // ImageInstall auto-index: omit in interactive single-edition builds so Setup never skips disk picker
  const keepSingle = iso.keepSingleIndex !== false; // same default as Build-Iso.ps1
  const targetIndex = keepSingle ? 1 : Number(iso.editionIndex) || 1;
  const needImageInstall = Boolean(installToXml) || (unattend.autoSelectEdition && !keepSingle);
  const imageInstallXml = needImageInstall
    ? `      <ImageInstall>\r\n` +
      `        <OSImage>\r\n` +
      (unattend.autoSelectEdition
        ? `          <InstallFrom>\r\n` +
          `            <MetaData wcm:action="add">\r\n` +
          `              <Key>/IMAGE/INDEX</Key>\r\n` +
          `              <Value>${targetIndex}</Value>\r\n` +
          `            </MetaData>\r\n` +
          `          </InstallFrom>\r\n`
        : '') +
      (installToXml ? installToXml + '\r\n' : '') +
      `        </OSImage>\r\n` +
      `      </ImageInstall>`
    : '';

  // Local account XML (only when accountMode === 'auto-local')
  let userAccountsXml = '';
  let autoLogonXml = '';
  if (effectiveUsername) {
    userAccountsXml =
      `      <UserAccounts>\r\n` +
      `        <LocalAccounts>\r\n` +
      `          <LocalAccount wcm:action="add">\r\n` +
      `            <Name>${escapeXml(effectiveUsername)}</Name>\r\n` +
      `            <DisplayName>${escapeXml(unattend.displayName || effectiveUsername)}</DisplayName>\r\n` +
      `            <Group>Administrators</Group>\r\n` +
      `            <Password>\r\n` +
      `              <Value>${escapeXml(password)}</Value>\r\n` +
      `              <PlainText>true</PlainText>\r\n` +
      `            </Password>\r\n` +
      `          </LocalAccount>\r\n` +
      `        </LocalAccounts>\r\n` +
      `      </UserAccounts>`;

    if (unattend.autoLogon !== false) {
      autoLogonXml =
        `      <AutoLogon>\r\n` +
        `        <Enabled>true</Enabled>\r\n` +
        `        <Username>${escapeXml(effectiveUsername)}</Username>\r\n` +
        `        <LogonCount>${Number(unattend.autoLogonCount) || 1}</LogonCount>\r\n` +
        `        <Password>\r\n` +
        `          <Value>${escapeXml(password)}</Value>\r\n` +
        `          <PlainText>true</PlainText>\r\n` +
        `        </Password>\r\n` +
        `      </AutoLogon>`;
    }
  }

  const hideOnline = accountMode !== 'normal-oobe' ? 'true' : 'false';
  const hideWireless = accountMode === 'normal-oobe' ? 'false' : ((accountMode === 'auto-local' || accountMode === 'ask-local' || unattend.skipWirelessSetup) ? 'true' : 'false');
  const protectYourPc = tweaks.disableTelemetry ? 3 : 1;

  return `<?xml version="1.0" encoding="utf-8"?>
<unattend xmlns="urn:schemas-microsoft-com:unattend" xmlns:wcm="http://schemas.microsoft.com/WMIConfig/2002/State" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">
  <settings pass="windowsPE">
    <component name="Microsoft-Windows-International-Core-WinPE" processorArchitecture="amd64" publicKeyToken="31bf3856ad364e35" language="neutral" versionScope="nonSxS" xmlns:wcm="http://schemas.microsoft.com/WMIConfig/2002/State">
      <SetupUILanguage>
        <UILanguage>${escapeXml(unattend.setupLanguage || primaryLocale)}</UILanguage>
      </SetupUILanguage>
      <InputLocale>${escapeXml(inputLocale)}</InputLocale>
      <SystemLocale>${escapeXml(primaryLocale)}</SystemLocale>
      <UILanguage>${escapeXml(primaryLocale)}</UILanguage>
      <UserLocale>${escapeXml(primaryLocale)}</UserLocale>
    </component>
    <component name="Microsoft-Windows-Setup" processorArchitecture="amd64" publicKeyToken="31bf3856ad364e35" language="neutral" versionScope="nonSxS" xmlns:wcm="http://schemas.microsoft.com/WMIConfig/2002/State">
${diskConfigXml ? diskConfigXml + '\r\n' : ''}${imageInstallXml ? imageInstallXml + '\r\n' : ''}      <UserData>
        <AcceptEula>true</AcceptEula>
        <FullName>${escapeXml(unattend.displayName || username || 'User')}</FullName>
        <Organization>${escapeXml(unattend.organization || '')}</Organization>
${productKeyXml ? productKeyXml + '\r\n' : ''}      </UserData>
${peRunSyncXml ? peRunSyncXml + '\r\n' : ''}    </component>
  </settings>

  <settings pass="specialize">
    <component name="Microsoft-Windows-Shell-Setup" processorArchitecture="amd64" publicKeyToken="31bf3856ad364e35" language="neutral" versionScope="nonSxS" xmlns:wcm="http://schemas.microsoft.com/WMIConfig/2002/State">
${computerName ? `      <ComputerName>${escapeXml(computerName)}</ComputerName>\r\n` : ''}      <TimeZone>${escapeXml(timeZone)}</TimeZone>
    </component>
${specRunSyncXml ? specRunSyncXml + '\r\n' : ''}  </settings>

  <settings pass="oobeSystem">
    <component name="Microsoft-Windows-International-Core" processorArchitecture="amd64" publicKeyToken="31bf3856ad364e35" language="neutral" versionScope="nonSxS" xmlns:wcm="http://schemas.microsoft.com/WMIConfig/2002/State">
      <InputLocale>${escapeXml(inputLocale)}</InputLocale>
      <SystemLocale>${escapeXml(primaryLocale)}</SystemLocale>
      <UILanguage>${escapeXml(primaryLocale)}</UILanguage>
      <UserLocale>${escapeXml(primaryLocale)}</UserLocale>
    </component>
    <component name="Microsoft-Windows-Shell-Setup" processorArchitecture="amd64" publicKeyToken="31bf3856ad364e35" language="neutral" versionScope="nonSxS" xmlns:wcm="http://schemas.microsoft.com/WMIConfig/2002/State">
      <OOBE>
        <HideEULAPage>${unattend.skipOobe !== false ? 'true' : 'false'}</HideEULAPage>
        <HideOEMRegistrationScreen>${unattend.skipOobe !== false ? 'true' : 'false'}</HideOEMRegistrationScreen>
        <HideOnlineAccountScreens>${hideOnline}</HideOnlineAccountScreens>
        <HideWirelessSetupInOOBE>${hideWireless}</HideWirelessSetupInOOBE>
        <ProtectYourPC>${protectYourPc}</ProtectYourPC>
      </OOBE>
${userAccountsXml ? userAccountsXml + '\r\n' : ''}${autoLogonXml ? autoLogonXml + '\r\n' : ''}      <FirstLogonCommands>
        <SynchronousCommand wcm:action="add">
          <Order>1</Order>
          <Description>WinForge FirstLogon Automation</Description>
          <CommandLine>powershell.exe -NoProfile -ExecutionPolicy Bypass -File "C:\\WinForge\\Scripts\\FirstLogon.ps1"</CommandLine>
          <RequiresUserInput>false</RequiresUserInput>
        </SynchronousCommand>
      </FirstLogonCommands>
    </component>
  </settings>
</unattend>
`;
}

export function generateOfflineRegistryFiles(config) {
  const t = config.tweaks || {};
  const tb = config.taskbar || {};
  const debloat = config.debloat || {};
  const defaults = config.defaultApps || {};
  const lowRam = config.lowRam || {};

  const defaultUserLines = ['Windows Registry Editor Version 5.00', ''];
  const machineLines = ['Windows Registry Editor Version 5.00', ''];

  // === DEFAULT USER HIVE (loaded at HKLM\WIM_DEFAULT) ===
  if (t.darkMode) {
    defaultUserLines.push(
      '[HKEY_LOCAL_MACHINE\\WIM_DEFAULT\\Software\\Microsoft\\Windows\\CurrentVersion\\Themes\\Personalize]',
      '"AppsUseLightTheme"=dword:00000000',
      '"SystemUsesLightTheme"=dword:00000000',
      ''
    );
  }

  if (t.classicContextMenu) {
    defaultUserLines.push(
      '[HKEY_LOCAL_MACHINE\\WIM_DEFAULT\\Software\\Classes\\CLSID\\{86ca1aa0-34aa-4e8b-a509-50c905bae2a2}\\InprocServer32]',
      '@=""',
      ''
    );
  }

  const advLines = [];
  if (t.showFileExtensions) advLines.push('"HideFileExt"=dword:00000000');
  if (t.showHiddenFiles) advLines.push('"Hidden"=dword:00000001');
  if (t.openExplorerToThisPc) advLines.push('"LaunchTo"=dword:00000001');
  if (tb.alignLeft) advLines.push('"TaskbarAl"=dword:00000000');
  if (tb.hideTaskView) advLines.push('"ShowTaskViewButton"=dword:00000000');
  if (tb.hideWidgets || debloat.disableWidgets) advLines.push('"TaskbarDa"=dword:00000000');
  if (tb.hideChat) advLines.push('"TaskbarMn"=dword:00000000');
  if (tb.showClockSeconds) advLines.push('"ShowSecondsInSystemClock"=dword:00000001');
  if (t.disableSnapAssist) advLines.push('"SnapAssist"=dword:00000000');

  if (advLines.length) {
    defaultUserLines.push(
      '[HKEY_LOCAL_MACHINE\\WIM_DEFAULT\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\Advanced]',
      ...advLines,
      ''
    );
  }

  if (tb.endTaskOnTaskbar) {
    defaultUserLines.push(
      '[HKEY_LOCAL_MACHINE\\WIM_DEFAULT\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\Advanced\\TaskbarDeveloperSettings]',
      '"TaskbarEndTask"=dword:00000001',
      ''
    );
  }

  if (tb.searchMode !== undefined && tb.searchMode !== 'default') {
    const modeMap = { hidden: 0, icon: 1, box: 2, iconLabel: 3 };
    const val = modeMap[tb.searchMode] ?? 1;
    defaultUserLines.push(
      '[HKEY_LOCAL_MACHINE\\WIM_DEFAULT\\Software\\Microsoft\\Windows\\CurrentVersion\\Search]',
      `"SearchboxTaskbarMode"=dword:0000000${val}`,
      ''
    );
  }

  if (t.disableBingSearch) {
    defaultUserLines.push(
      '[HKEY_LOCAL_MACHINE\\WIM_DEFAULT\\Software\\Microsoft\\Windows\\CurrentVersion\\Search]',
      '"BingSearchEnabled"=dword:00000000',
      '"CortanaConsent"=dword:00000000',
      '',
      '[HKEY_LOCAL_MACHINE\\WIM_DEFAULT\\Software\\Policies\\Microsoft\\Windows\\Explorer]',
      '"DisableSearchBoxSuggestions"=dword:00000001',
      ''
    );
  }

  if (t.showDesktopIcons) {
    defaultUserLines.push(
      '[HKEY_LOCAL_MACHINE\\WIM_DEFAULT\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\HideDesktopIcons\\NewStartPanel]',
      '"{20D04FE0-3AEA-1069-A2D8-08002B30309D}"=dword:00000000',
      '"{59031a47-3f72-44a7-89c5-5595fe6b30ee}"=dword:00000000',
      '"{5399E694-6CE5-4D6C-8FCE-1D8870FDCBA0}"=dword:00000000',
      '"{645FF040-5081-101B-9F08-00AA002F954E}"=dword:00000000',
      ''
    );
  }

  if (debloat.disableStartAds || t.disableTelemetry) {
    defaultUserLines.push(
      '[HKEY_LOCAL_MACHINE\\WIM_DEFAULT\\Software\\Microsoft\\Windows\\CurrentVersion\\ContentDeliveryManager]',
      '"ContentDeliveryAllowed"=dword:00000000',
      '"OemPreInstalledAppsEnabled"=dword:00000000',
      '"PreInstalledAppsEnabled"=dword:00000000',
      '"PreInstalledAppsEverEnabled"=dword:00000000',
      '"SilentInstalledAppsEnabled"=dword:00000000',
      '"SoftLandingEnabled"=dword:00000000',
      '"SubscribedContent-310093Enabled"=dword:00000000',
      '"SubscribedContent-338388Enabled"=dword:00000000',
      '"SubscribedContent-338389Enabled"=dword:00000000',
      '"SubscribedContent-338393Enabled"=dword:00000000',
      '"SubscribedContent-353694Enabled"=dword:00000000',
      '"SubscribedContent-353696Enabled"=dword:00000000',
      '"SystemPaneSuggestionsEnabled"=dword:00000000',
      '',
      '; Disable "Let us finish setting up your device" post-install nag screen',
      '[HKEY_LOCAL_MACHINE\\WIM_DEFAULT\\Software\\Microsoft\\Windows\\CurrentVersion\\UserProfileEngagement]',
      '"ScoobeSystemSettingEnabled"=dword:00000000',
      '',
      '; Enable NumLock automatically on boot',
      '[HKEY_LOCAL_MACHINE\\WIM_DEFAULT\\Control Panel\\Keyboard]',
      '"InitialKeyboardIndicators"="2147483650"',
      ''
    );
  }

  // OneDriveSetup Run value is safely deleted via reg.exe delete in Build-Iso.ps1 (avoids reg.exe import warning on newer Win11 builds)

  // Advanced Debloat #2: Windows 11 24H2/25H2 AI & UI Bloat (User Hive)
  if (debloat.cleanWin11AiUi) {
    defaultUserLines.push(
      '; === Windows 11 24H2/25H2 AI & UI Bloat Removal (User) ===',
      '[HKEY_LOCAL_MACHINE\\WIM_DEFAULT\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\Advanced]',
      '"ShowSyncProviderNotifications"=dword:00000000',
      '"Start_IrisRecommendations"=dword:00000000',
      '"Start_TrackDocs"=dword:00000000',
      '',
      '[HKEY_LOCAL_MACHINE\\WIM_DEFAULT\\Software\\Microsoft\\Windows\\CurrentVersion\\ContentDeliveryManager]',
      '"RotatingLockScreenEnabled"=dword:00000000',
      '"RotatingLockScreenOverlayEnabled"=dword:00000000',
      '"SubscribedContent-338387Enabled"=dword:00000000',
      '',
      '[HKEY_LOCAL_MACHINE\\WIM_DEFAULT\\Software\\Policies\\Microsoft\\Windows\\CloudContent]',
      '"DisableWindowsSpotlightFeatures"=dword:00000001',
      '"DisableThirdPartySuggestions"=dword:00000001',
      '',
      '[HKEY_LOCAL_MACHINE\\WIM_DEFAULT\\Software\\Policies\\Microsoft\\Windows\\Explorer]',
      '"HideRecommendedSection"=dword:00000001',
      ''
    );
  }

  // Advanced Debloat #7: Extra Privacy & Input Telemetry (User Hive)
  if (debloat.extraPrivacyInput) {
    defaultUserLines.push(
      '; === Extra Privacy, Input & Clipboard Telemetry Off ===',
      '[HKEY_LOCAL_MACHINE\\WIM_DEFAULT\\Software\\Microsoft\\Input\\TIPC]',
      '"Enabled"=dword:00000000',
      '',
      '[HKEY_LOCAL_MACHINE\\WIM_DEFAULT\\Software\\Microsoft\\InputPersonalization]',
      '"RestrictImplicitInkCollection"=dword:00000001',
      '"RestrictImplicitTextCollection"=dword:00000001',
      '',
      '[HKEY_LOCAL_MACHINE\\WIM_DEFAULT\\Software\\Microsoft\\Personalization\\Settings]',
      '"AcceptedPrivacyPolicy"=dword:00000000',
      '',
      '[HKEY_LOCAL_MACHINE\\WIM_DEFAULT\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\Advanced]',
      '"Start_TrackProgs"=dword:00000000',
      '',
      '[HKEY_LOCAL_MACHINE\\WIM_DEFAULT\\Software\\Microsoft\\Clipboard]',
      '"EnableClipboardHistory"=dword:00000000',
      '"CloudClipboardAutomaticUpload"=dword:00000000',
      '',
      '[HKEY_LOCAL_MACHINE\\WIM_DEFAULT\\Software\\Microsoft\\Windows\\CurrentVersion\\SmartActionPlatform\\SmartClipboard]',
      '"Disabled"=dword:00000001',
      ''
    );
  }

  if (t.disableMouseAccel) {
    defaultUserLines.push(
      '[HKEY_LOCAL_MACHINE\\WIM_DEFAULT\\Control Panel\\Mouse]',
      '"MouseSpeed"="0"',
      '"MouseThreshold1"="0"',
      '"MouseThreshold2"="0"',
      ''
    );
  }

  if (t.disableStickyKeys) {
    defaultUserLines.push(
      '[HKEY_LOCAL_MACHINE\\WIM_DEFAULT\\Control Panel\\Accessibility\\StickyKeys]',
      '"Flags"="506"',
      ''
    );
  }

  if (debloat.disableCopilot) {
    defaultUserLines.push(
      '[HKEY_LOCAL_MACHINE\\WIM_DEFAULT\\Software\\Policies\\Microsoft\\Windows\\WindowsCopilot]',
      '"TurnOffWindowsCopilot"=dword:00000001',
      ''
    );
  }

  // Low-RAM / Weak PC User Hive optimizations (applied offline only when NOT in Smart Universal mode and ramTriggerMode === 'always')
  const applyLowRamOffline = !config.smartUniversal?.enabled && (lowRam.ramTriggerMode || 'always') === 'always';
  if (applyLowRamOffline && lowRam.disableVisualEffects) {
    defaultUserLines.push(
      '[HKEY_LOCAL_MACHINE\\WIM_DEFAULT\\Software\\Microsoft\\Windows\\CurrentVersion\\Themes\\Personalize]',
      '"EnableTransparency"=dword:00000000',
      '',
      '[HKEY_LOCAL_MACHINE\\WIM_DEFAULT\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\VisualEffects]',
      '"VisualFXSetting"=dword:00000002',
      '',
      '[HKEY_LOCAL_MACHINE\\WIM_DEFAULT\\Control Panel\\Desktop\\WindowMetrics]',
      '"MinAnimate"="0"',
      '',
      '[HKEY_LOCAL_MACHINE\\WIM_DEFAULT\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\Advanced]',
      '"TaskbarAnimations"=dword:00000000',
      '"ListviewAlphaSelect"=dword:00000000',
      '"ListviewShadow"=dword:00000000',
      ''
    );
  }

  if (applyLowRamOffline && lowRam.disableBackgroundApps) {
    defaultUserLines.push(
      '[HKEY_LOCAL_MACHINE\\WIM_DEFAULT\\Software\\Microsoft\\Windows\\CurrentVersion\\BackgroundAccessApplications]',
      '"GlobalUserDisabled"=dword:00000001',
      ''
    );
  }

  if (applyLowRamOffline && lowRam.disableGameDvr) {
    defaultUserLines.push(
      '[HKEY_LOCAL_MACHINE\\WIM_DEFAULT\\Software\\Microsoft\\Windows\\CurrentVersion\\GameDVR]',
      '"AppCaptureEnabled"=dword:00000000',
      '',
      '[HKEY_LOCAL_MACHINE\\WIM_DEFAULT\\System\\GameConfigStore]',
      '"GameDVR_Enabled"=dword:00000000',
      ''
    );
  }

  // === MACHINE HIVES (HKLM\WIM_SOFTWARE and HKLM\WIM_SYSTEM) ===
  if (t.disableTelemetry) {
    machineLines.push(
      '[HKEY_LOCAL_MACHINE\\WIM_SOFTWARE\\Policies\\Microsoft\\Windows\\DataCollection]',
      '"AllowTelemetry"=dword:00000000',
      '"DoNotShowFeedbackNotifications"=dword:00000001',
      '',
      '[HKEY_LOCAL_MACHINE\\WIM_SOFTWARE\\Policies\\Microsoft\\Windows\\AdvertisingInfo]',
      '"DisabledByGroupPolicy"=dword:00000001',
      '',
      '[HKEY_LOCAL_MACHINE\\WIM_SOFTWARE\\Policies\\Microsoft\\Windows\\System]',
      '"EnableActivityFeed"=dword:00000000',
      '"PublishUserActivities"=dword:00000000',
      '"UploadUserActivities"=dword:00000000',
      ''
    );
  }

  if (debloat.disableConsumerFeatures) {
    machineLines.push(
      '[HKEY_LOCAL_MACHINE\\WIM_SOFTWARE\\Policies\\Microsoft\\Windows\\CloudContent]',
      '"DisableWindowsConsumerFeatures"=dword:00000001',
      '"DisableSoftLanding"=dword:00000001',
      '"DisableTailoredExperiencesWithDiagnosticData"=dword:00000001',
      ''
    );
  }

  if (debloat.disableCopilot) {
    machineLines.push(
      '[HKEY_LOCAL_MACHINE\\WIM_SOFTWARE\\Policies\\Microsoft\\Windows\\WindowsCopilot]',
      '"TurnOffWindowsCopilot"=dword:00000001',
      ''
    );
  }

  if (debloat.disableRecall) {
    machineLines.push(
      '[HKEY_LOCAL_MACHINE\\WIM_SOFTWARE\\Policies\\Microsoft\\Windows\\WindowsAI]',
      '"DisableAIDataAnalysis"=dword:00000001',
      '"AllowRecallEnablement"=dword:00000000',
      ''
    );
  }

  if (debloat.disableWidgets) {
    machineLines.push(
      '[HKEY_LOCAL_MACHINE\\WIM_SOFTWARE\\Policies\\Microsoft\\Dsh]',
      '"AllowNewsAndInterests"=dword:00000000',
      ''
    );
  }

  if (debloat.removeOneDrive) {
    machineLines.push(
      '[HKEY_LOCAL_MACHINE\\WIM_SOFTWARE\\Policies\\Microsoft\\Windows\\OneDrive]',
      '"DisableFileSyncNGSC"=dword:00000001',
      ''
    );
  }

  if (t.disableFastStartup) {
    machineLines.push(
      '[HKEY_LOCAL_MACHINE\\WIM_SYSTEM\\ControlSet001\\Control\\Session Manager\\Power]',
      '"HiberbootEnabled"=dword:00000000',
      ''
    );
  }

  if (defaults.images === 'photoviewer') {
    machineLines.push(
      '[HKEY_LOCAL_MACHINE\\WIM_SOFTWARE\\Microsoft\\Windows Photo Viewer\\Capabilities\\FileAssociations]',
      '".jpg"="PhotoViewer.FileAssoc.Tiff"',
      '".jpeg"="PhotoViewer.FileAssoc.Tiff"',
      '".png"="PhotoViewer.FileAssoc.Tiff"',
      '".bmp"="PhotoViewer.FileAssoc.Tiff"',
      '".gif"="PhotoViewer.FileAssoc.Tiff"',
      '".tif"="PhotoViewer.FileAssoc.Tiff"',
      '".tiff"="PhotoViewer.FileAssoc.Tiff"',
      ''
    );
  }

  // Low-RAM Machine Hive policies & services (applied offline only when ramTriggerMode === 'always')
  if (applyLowRamOffline && lowRam.disableBackgroundApps) {
    machineLines.push(
      '[HKEY_LOCAL_MACHINE\\WIM_SOFTWARE\\Policies\\Microsoft\\Windows\\AppPrivacy]',
      '"LetAppsRunInBackground"=dword:00000002',
      ''
    );
  }
  if (applyLowRamOffline && lowRam.disableGameDvr) {
    machineLines.push(
      '[HKEY_LOCAL_MACHINE\\WIM_SOFTWARE\\Policies\\Microsoft\\Windows\\GameDVR]',
      '"AllowGameDVR"=dword:00000000',
      ''
    );
  }
  if (applyLowRamOffline && lowRam.disableDeliveryOpt) {
    machineLines.push(
      '[HKEY_LOCAL_MACHINE\\WIM_SOFTWARE\\Policies\\Microsoft\\Windows\\DeliveryOptimization]',
      '"DODownloadMode"=dword:00000000',
      ''
    );
  }
  if (applyLowRamOffline && lowRam.disableSysMain) {
    machineLines.push(
      '[HKEY_LOCAL_MACHINE\\WIM_SYSTEM\\ControlSet001\\Services\\SysMain]',
      '"Start"=dword:00000004',
      ''
    );
  }
  if (applyLowRamOffline && lowRam.disableSearchIndex) {
    machineLines.push(
      '[HKEY_LOCAL_MACHINE\\WIM_SYSTEM\\ControlSet001\\Services\\WSearch]',
      '"Start"=dword:00000004',
      ''
    );
  }

  // Merge SvcHost processes (saves ~300-500MB idle RAM on 4GB-8GB PCs!)
  if (applyLowRamOffline && lowRam.mergeSvcHost) {
    machineLines.push(
      '[HKEY_LOCAL_MACHINE\\WIM_SYSTEM\\ControlSet001\\Control]',
      '"SvcHostSplitThresholdInKB"=dword:04000000',
      ''
    );
  }

  // Disable unnecessary telemetry/background services eating RAM
  if (applyLowRamOffline && lowRam.disableExtraServices) {
    for (const svc of ['DiagTrack', 'dmwappushservice', 'MapsBroker', 'WerSvc', 'RetailDemo', 'Fax']) {
      machineLines.push(
        `[HKEY_LOCAL_MACHINE\\WIM_SYSTEM\\ControlSet001\\Services\\${svc}]`,
        '"Start"=dword:00000004',
        ''
      );
    }
  }

  // Brave / Chrome / Edge RAM-Saver Policies (applied offline only when NOT Smart Universal and mode is 'always')
  const applyBrowserPoliciesOffline = !config.smartUniversal?.enabled && lowRam.browserRamSaver && (lowRam.ramTriggerMode || 'always') === 'always';
  if (applyBrowserPoliciesOffline) {
    machineLines.push(
      '; === Brave Browser Low-RAM & Debloat Policies ===',
      '[HKEY_LOCAL_MACHINE\\WIM_SOFTWARE\\Policies\\BraveSoftware\\Brave]',
      '"HighEfficiencyModeEnabled"=dword:00000001',
      '"HighEfficiencyModeTimeBeforeDiscardInMinutes"=dword:0000000a',
      '"BatterySaverModeAvailability"=dword:00000002',
      '"BackgroundModeEnabled"=dword:00000000',
      '"NetworkPredictionOptions"=dword:00000002',
      '"MetricsReportingEnabled"=dword:00000000',
      '"BraveRewardsDisabled"=dword:00000001',
      '"BraveWalletDisabled"=dword:00000001',
      '"BraveVPNDisabled"=dword:00000001',
      '"BraveAIChatEnabled"=dword:00000000',
      '"BraveNewsDisabled"=dword:00000001',
      '"BraveTalkDisabled"=dword:00000001',
      ...(lowRam.browserDisableHwAccel ? ['"HardwareAccelerationModeEnabled"=dword:00000000'] : []),
      '',
      '; === Google Chrome Low-RAM Policies ===',
      '[HKEY_LOCAL_MACHINE\\WIM_SOFTWARE\\Policies\\Google\\Chrome]',
      '"HighEfficiencyModeEnabled"=dword:00000001',
      '"HighEfficiencyModeTimeBeforeDiscardInMinutes"=dword:0000000a',
      '"BackgroundModeEnabled"=dword:00000000',
      '"NetworkPredictionOptions"=dword:00000002',
      '"MetricsReportingEnabled"=dword:00000000',
      ...(lowRam.browserDisableHwAccel ? ['"HardwareAccelerationModeEnabled"=dword:00000000'] : []),
      '',
      '; === Microsoft Edge Low-RAM Policies ===',
      '[HKEY_LOCAL_MACHINE\\WIM_SOFTWARE\\Policies\\Microsoft\\Edge]',
      '"SleepingTabsEnabled"=dword:00000001',
      '"SleepingTabsTimeout"=dword:00000258',
      '"StartupBoostEnabled"=dword:00000000',
      '"BackgroundModeEnabled"=dword:00000000',
      '"NetworkPredictionOptions"=dword:00000002',
      '"HubsSidebarEnabled"=dword:00000000',
      '"EdgeShoppingAssistantEnabled"=dword:00000000',
      ...(lowRam.browserDisableHwAccel ? ['"HardwareAccelerationModeEnabled"=dword:00000000'] : []),
      ''
    );
  }

  if (t.deferFeatureUpdates) {
    machineLines.push(
      '[HKEY_LOCAL_MACHINE\\WIM_SOFTWARE\\Policies\\Microsoft\\Windows\\WindowsUpdate]',
      '"DeferFeatureUpdates"=dword:00000001',
      '"DeferFeatureUpdatesPeriodInDays"=dword:0000016d',
      '"ExcludeWUDriversInQualityUpdate"=dword:00000001',
      ''
    );
  }

  // Advanced Debloat #2: Windows 11 24H2/25H2 AI & UI Bloat (Machine Hive)
  if (debloat.cleanWin11AiUi) {
    machineLines.push(
      '; === Windows 11 24H2/25H2 AI, Settings Home Ads & Explorer Gallery ===',
      '[HKEY_LOCAL_MACHINE\\WIM_SOFTWARE\\Policies\\Microsoft\\Windows\\WindowsAI]',
      '"DisableClickToDo"=dword:00000001',
      '',
      '[HKEY_LOCAL_MACHINE\\WIM_SOFTWARE\\Policies\\Microsoft\\Windows\\Explorer]',
      '"HideRecommendedSection"=dword:00000001',
      '',
      '[HKEY_LOCAL_MACHINE\\WIM_SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Policies\\Explorer]',
      '"SettingsPageVisibility"="hide:home"',
      '',
      '[HKEY_LOCAL_MACHINE\\WIM_SOFTWARE\\Policies\\Microsoft\\Windows\\Paint]',
      '"DisableCocreator"=dword:00000001',
      '"DisableGenerativeFill"=dword:00000001',
      '"DisableImageCreator"=dword:00000001',
      '',
      '[HKEY_LOCAL_MACHINE\\WIM_SOFTWARE\\Policies\\WindowsNotepad]',
      '"DisableAIFeatures"=dword:00000001',
      ''
    );
  }

  // Advanced Debloat #3: Microsoft Edge Complete Debloat Policies (keeps WebView2 intact!)
  if (debloat.edgeDebloat) {
    machineLines.push(
      '; === Microsoft Edge Debloat Policies (WebView2 untouched) ===',
      '[HKEY_LOCAL_MACHINE\\WIM_SOFTWARE\\Policies\\Microsoft\\Edge]',
      '"HubsSidebarEnabled"=dword:00000000',
      '"EdgeShoppingAssistantEnabled"=dword:00000000',
      '"EdgeCollectionsEnabled"=dword:00000000',
      '"HideFirstRunExperience"=dword:00000001',
      '"StartupBoostEnabled"=dword:00000000',
      '"BackgroundModeEnabled"=dword:00000000',
      '"ShowRecommendationsEnabled"=dword:00000000',
      '"SpotlightExperiencesAndRecommendationsEnabled"=dword:00000000',
      '"EdgeEntraFeatureEnabled"=dword:00000000',
      '"TabServicesEnabled"=dword:00000000',
      '"CopilotCDPPageContext"=dword:00000000',
      '"CopilotPageContext"=dword:00000000',
      ''
    );
  }

  // Advanced Debloat #7: Extra Privacy & CrossDevice / Clipboard Cloud Sync (Machine Hive)
  if (debloat.extraPrivacyInput) {
    machineLines.push(
      '; === Extra Privacy Policies (Clipboard Cloud, CrossDevice, Typing) ===',
      '[HKEY_LOCAL_MACHINE\\WIM_SOFTWARE\\Policies\\Microsoft\\Windows\\System]',
      '"AllowCrossDeviceClipboard"=dword:00000000',
      '"AllowClipboardHistory"=dword:00000000',
      '',
      '[HKEY_LOCAL_MACHINE\\WIM_SOFTWARE\\Policies\\Microsoft\\InputPersonalization]',
      '"AllowInputPersonalization"=dword:00000000',
      ''
    );
  }

  // Context Menu Bloat Removal (100% Offline in WIM SOFTWARE hive!)
  if (debloat.cleanContextMenu) {
    machineLines.push(
      '; === Clean Bloated Right-Click Context Menu Items (Offline) ===',
      '[HKEY_LOCAL_MACHINE\\WIM_SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Shell Extensions\\Blocked]',
      '"{e2bf9676-5f8f-435c-97eb-11607a5bedf7}"=""',
      '"{7AD84985-87B4-4a16-BE58-8B72A5B390F7}"=""',
      '"{f81e9010-6ea4-11ce-a7ff-00aa003ca9f6}"=""',
      '"{3dad6c5d-2167-4cae-9914-f99e41c12cfa}"=""',
      '"{8AB635F8-9A67-4698-AB99-784AD929F3B4}"=""',
      '"{CB3B0003-8088-4EDE-8769-8B354AB2FF8C}"=""',
      ''
    );
  }

  // Prevent Windows Update from re-pushing Edge Browser & allow clean uninstall when removeEdgeBrowser is checked
  if (debloat.removeEdgeBrowser) {
    machineLines.push(
      '; === Allow Clean Edge Uninstall & Block Auto-Reinstall (Offline, WebView2 Untouched) ===',
      '[HKEY_LOCAL_MACHINE\\WIM_SOFTWARE\\Microsoft\\EdgeUpdate]',
      '"DoNotUpdateToEdgeWithChromium"=dword:00000001',
      '',
      '[HKEY_LOCAL_MACHINE\\WIM_SOFTWARE\\WOW6432Node\\Microsoft\\EdgeUpdateDev]',
      '"AllowUninstall"=dword:00000001',
      ''
    );
  }

  // Remove Windows 11 24H2/25H2/26H2 default Start Menu placeholder pins (applyOnce:true keeps user free to pin apps later!)
  if ((debloat.disableStartAds || debloat.cleanWin11AiUi) && !config.taskbar?.start2BinPath) {
    machineLines.push(
      '; === Clean Windows 11 Start Menu Pinned Stubs (PolicyManager ConfigureStartPins, applyOnce) ===',
      '[HKEY_LOCAL_MACHINE\\WIM_SOFTWARE\\Microsoft\\PolicyManager\\current\\device\\Start]',
      '"ConfigureStartPins"="{\\"applyOnce\\":true,\\"pinnedList\\":[]}"',
      '"ConfigureStartPins_ProviderSet"=dword:00000001',
      '"ConfigureStartPins_WinningProvider"="B5292708-1619-419B-9923-E5D9F3925E71"',
      ''
    );
  }

  return {
    defaultUserReg: defaultUserLines.join('\r\n'),
    machineReg: machineLines.join('\r\n')
  };
}

export function generateSetupCompleteCmd(config) {
  const installers = (config.installers || []).filter(
    (i) => i && i.path && (i.phase || 'setupcomplete') === 'setupcomplete'
  );
  const office = config.office || {};
  const winAct = config.activation?.windows || {};
  const offAct = config.activation?.office || {};
  const tweaks = config.tweaks || {};
  const debloat = config.debloat || {};
  const lowRam = config.lowRam || {};
  const klite = config.klite || {};
  const wifi = config.wifi || {};
  const vRepo = config.ventoyRepo || {};
  const vFolder = String(vRepo.usbFolderName || 'WINSO_Repo').replace(/[^a-zA-Z0-9_-]/g, '') || 'WINSO_Repo';

  const lines = [
    '@echo off',
    'setlocal EnableDelayedExpansion',
    'mkdir "C:\\WinForge\\Logs" 2>nul',
    'set "LOG=C:\\WinForge\\Logs\\SetupComplete.log"',
    'echo [%date% %time%] WINSO SetupComplete started >> "%LOG%"',
    'net accounts /maxpwage:unlimited >> "%LOG%" 2>&1',
    'w32tm /resync /force >> "%LOG%" 2>&1',
    'set "REPO_ROOT=C:\\WinForge"',
    ...(vRepo.enabled ? [
      `for %%D in (D E F G H I J K L M N O P Q R S T U V W X Y Z) do (`,
      `  if exist "%%D:\\${vFolder}\\." (`,
      `    set "REPO_ROOT=%%D:\\${vFolder}"`,
      `    echo [VENTOY] Detected Ventoy External Repo at !REPO_ROOT! >> "%LOG%"`,
      `  )`,
      `)`
    ] : []),
    ''
  ];

  // Auto-Connect Wi-Fi Profiles BEFORE OOBE & FirstLogon (and delete cleartext XML immediately after import!)
  if (wifi.enabled && (wifi.ssid || (Array.isArray(wifi.xmlFiles) && wifi.xmlFiles.length > 0))) {
    lines.push(
      'echo [WIFI] Importing Wi-Fi profiles for automatic connection... >> "%LOG%"',
      'if exist "C:\\WinForge\\WiFi\\*.xml" (',
      '  for %%F in ("C:\\WinForge\\WiFi\\*.xml") do (',
      '    netsh wlan add profile filename="%%~fF" user=all >> "%LOG%" 2>&1',
      '  )',
      ...(wifi.ssid ? [`  netsh wlan connect name="${String(wifi.ssid).replace(/"/g, '')}" >> "%LOG%" 2>&1`] : []),
      '  rd /s /q "C:\\WinForge\\WiFi" 2>nul',
      ')'
    );
  }

  // CompactOS for small SSDs / Low-RAM systems (when static 'always' mode and not Smart Universal)
  if (lowRam.compactOs && !config.smartUniversal?.enabled && (lowRam.ramTriggerMode || 'always') === 'always') {
    lines.push('echo [LOWRAM] Enabling CompactOS compression... >> "%LOG%"');
    lines.push('compact.exe /CompactOS:always >> "%LOG%" 2>&1');
  }

  // Custom DNS Configuration (Cloudflare / AdGuard / Quad9 / Google)
  const dnsMap = {
    cloudflare: "'1.1.1.1','1.0.0.1'",
    adguard: "'94.140.14.14','94.140.15.15'",
    quad9: "'9.9.9.9','149.112.112.112'",
    google: "'8.8.8.8','8.8.4.4'"
  };
  if (tweaks.dnsProvider && dnsMap[tweaks.dnsProvider]) {
    lines.push(`echo [NET] Setting DNS (${tweaks.dnsProvider}) on active adapters... >> "%LOG%"`);
    lines.push(`powershell -NoProfile -Command "Get-NetAdapter | Where-Object {$_.Status -eq 'Up'} | ForEach-Object { Set-DnsClientServerAddress -InterfaceIndex $_.ifIndex -ServerAddresses @(${dnsMap[tweaks.dnsProvider]}) }" >> "%LOG%" 2>&1`);
  }

  // K-Lite Codec Pack offline .exe silent install (if provided)
  if (klite.enabled && klite.mode === 'offline' && klite.offlineExePath) {
    const kFile = path.basename(klite.offlineExePath);
    lines.push('', 'echo [MEDIA] Installing K-Lite Codec Pack + MPC-HC (Offline)... >> "%LOG%"');
    lines.push(`if exist "%REPO_ROOT%\\Installers\\${kFile}" start /wait "" "%REPO_ROOT%\\Installers\\${kFile}" /VERYSILENT /NORESTART /SUPPRESSMSGBOXES >> "%LOG%" 2>&1`);
  }

  // Power plan / Hibernation tweaks
  if (tweaks.disableHibernation) {
    lines.push('echo [POWER] Disabling hibernation... >> "%LOG%"');
    lines.push('powercfg /h off >> "%LOG%" 2>&1');
  }
  if (tweaks.powerPlan === 'high') {
    lines.push('echo [POWER] Setting High Performance plan... >> "%LOG%"');
    lines.push('powercfg /setactive 8c5e7fda-e8bf-4a96-9a85-a6e23a8c635c >> "%LOG%" 2>&1');
  } else if (tweaks.powerPlan === 'ultimate') {
    lines.push('echo [POWER] Enabling Ultimate Performance plan... >> "%LOG%"');
    lines.push('powercfg -duplicatescheme e9a42b02-d5df-448d-aa00-03f14749eb61 >> "%LOG%" 2>&1');
    lines.push('for /f "tokens=4" %%a in (\'powercfg -list ^| findstr /i "Ultimate"\') do powercfg /setactive %%a >> "%LOG%" 2>&1');
  }

  // Offline Installers (SetupComplete SYSTEM phase)
  if (installers.length > 0) {
    lines.push('', 'echo [APPS] Running SetupComplete offline installers... >> "%LOG%"');
    for (const app of installers) {
      const fileName = path.basename(app.path);
      const ext = path.extname(fileName).toLowerCase();
      const args = (app.args || '').trim();
      lines.push(`echo [APPS] Installing ${app.name || fileName}... >> "%LOG%"`);
      if (ext === '.msi') {
        lines.push(`if exist "%REPO_ROOT%\\Installers\\${fileName}" start /wait msiexec.exe /i "%REPO_ROOT%\\Installers\\${fileName}" ${args || '/qn /norestart'} >> "%LOG%" 2>&1`);
      } else if (ext === '.ps1') {
        lines.push(`if exist "%REPO_ROOT%\\Installers\\${fileName}" powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%REPO_ROOT%\\Installers\\${fileName}" ${getPs1Args(app)} >> "%LOG%" 2>&1`);
      } else if (ext === '.bat' || ext === '.cmd') {
        lines.push(`if exist "%REPO_ROOT%\\Installers\\${fileName}" call "%REPO_ROOT%\\Installers\\${fileName}" ${args} >> "%LOG%" 2>&1`);
      } else {
        lines.push(`if exist "%REPO_ROOT%\\Installers\\${fileName}" start /wait "" "%REPO_ROOT%\\Installers\\${fileName}" ${args} >> "%LOG%" 2>&1`);
      }
    }
  }

  // Microsoft Office Offline ODT Setup (frees ~5GB immediately after install!)
  if (office.enabled && office.setupFolder) {
    lines.push(
      '',
      'echo [OFFICE] Installing Microsoft Office via ODT... >> "%LOG%"',
      'if exist "%REPO_ROOT%\\Office\\setup.exe" (',
      '  start /wait "" "%REPO_ROOT%\\Office\\setup.exe" /configure "%REPO_ROOT%\\Office\\configuration.xml" >> "%LOG%" 2>&1',
      ') else if exist "C:\\WinForge\\Office\\setup.exe" (',
      '  start /wait "" "C:\\WinForge\\Office\\setup.exe" /configure "C:\\WinForge\\Office\\configuration.xml" >> "%LOG%" 2>&1',
      ')',
      'if exist "C:\\WinForge\\Office" (',
      '  echo [OFFICE] Cleaning C:\\WinForge\\Office to free disk space before FirstLogon... >> "%LOG%"',
      '  rd /s /q "C:\\WinForge\\Office" 2>nul',
      ')'
    );
  }

  // Legitimate Windows Activation (Retail/MAK Key or Official Enterprise KMS Server)
  if (winAct.mode === 'key' && winAct.productKey && winAct.productKey.trim()) {
    lines.push(
      '',
      'echo [LICENSE] Applying user-supplied Windows product key... >> "%LOG%"',
      `cscript //nologo "%windir%\\System32\\slmgr.vbs" /ipk ${winAct.productKey.trim()} >> "%LOG%" 2>&1`,
      'cscript //nologo "%windir%\\System32\\slmgr.vbs" /ato >> "%LOG%" 2>&1'
    );
  } else if (winAct.mode === 'kms' && winAct.kmsServer && winAct.kmsServer.trim()) {
    const server = winAct.kmsPort ? `${winAct.kmsServer.trim()}:${winAct.kmsPort}` : winAct.kmsServer.trim();
    lines.push('', 'echo [LICENSE] Configuring Enterprise KMS server for Windows... >> "%LOG%"');
    if (winAct.productKey && winAct.productKey.trim()) {
      lines.push(`cscript //nologo "%windir%\\System32\\slmgr.vbs" /ipk ${winAct.productKey.trim()} >> "%LOG%" 2>&1`);
    }
    lines.push(`cscript //nologo "%windir%\\System32\\slmgr.vbs" /skms ${server} >> "%LOG%" 2>&1`);
    lines.push('cscript //nologo "%windir%\\System32\\slmgr.vbs" /ato >> "%LOG%" 2>&1');
  } else if (winAct.mode === 'oem') {
    lines.push(
      '',
      'echo [LICENSE] Checking OEM BIOS key / Digital License... >> "%LOG%"',
      'powershell -NoProfile -Command "$k=(Get-CimInstance SoftwareLicensingService).OA3xOriginalProductKey; if($k){ cscript //nologo $env:windir\\System32\\slmgr.vbs /ipk $k; cscript //nologo $env:windir\\System32\\slmgr.vbs /ato }" >> "%LOG%" 2>&1'
    );
  }

  // Legitimate Office Activation (MAK or Official Enterprise KMS)
  if (offAct.mode === 'mak' && offAct.productKey && offAct.productKey.trim()) {
    lines.push(
      '',
      'echo [OFFICE-LICENSE] Applying user-supplied Office MAK/Retail key... >> "%LOG%"',
      'for %%P in ("%ProgramFiles%\\Microsoft Office\\Office16\\ospp.vbs" "%ProgramFiles(x86)%\\Microsoft Office\\Office16\\ospp.vbs") do (',
      `  if exist %%P ( cscript //nologo %%P /inpkey:${offAct.productKey.trim()} >> "%LOG%" 2>&1 & cscript //nologo %%P /act >> "%LOG%" 2>&1 )`,
      ')'
    );
  } else if (offAct.mode === 'kms' && offAct.kmsServer && offAct.kmsServer.trim()) {
    lines.push(
      '',
      'echo [OFFICE-LICENSE] Configuring Enterprise KMS server for Office... >> "%LOG%"',
      'for %%P in ("%ProgramFiles%\\Microsoft Office\\Office16\\ospp.vbs" "%ProgramFiles(x86)%\\Microsoft Office\\Office16\\ospp.vbs") do (',
      `  if exist %%P ( cscript //nologo %%P /sethst:${offAct.kmsServer.trim()} >> "%LOG%" 2>&1 & cscript //nologo %%P /act >> "%LOG%" 2>&1 )`,
      ')'
    );
  }

  // Pre-Desktop Debloat: Disable Telemetry Tasks & Uninstall Edge Browser BEFORE user first logs in
  if (debloat.disableTelemetryTasks) {
    lines.push(
      '',
      'echo [DEBLOAT] Disabling Microsoft Telemetry & CEIP Scheduled Tasks before FirstLogon... >> "%LOG%"',
      'schtasks /Change /TN "\\Microsoft\\Windows\\Application Experience\\Microsoft Compatibility Appraiser" /Disable >> "%LOG%" 2>&1',
      'schtasks /Change /TN "\\Microsoft\\Windows\\Application Experience\\ProgramDataUpdater" /Disable >> "%LOG%" 2>&1',
      'schtasks /Change /TN "\\Microsoft\\Windows\\Application Experience\\StartupAppTask" /Disable >> "%LOG%" 2>&1',
      'schtasks /Change /TN "\\Microsoft\\Windows\\Customer Experience Improvement Program\\Consolidator" /Disable >> "%LOG%" 2>&1',
      'schtasks /Change /TN "\\Microsoft\\Windows\\Customer Experience Improvement Program\\UsbCeip" /Disable >> "%LOG%" 2>&1',
      'schtasks /Change /TN "\\Microsoft\\Windows\\Feedback\\Siuf\\DmClient" /Disable >> "%LOG%" 2>&1',
      'schtasks /Change /TN "\\Microsoft\\Windows\\Feedback\\Siuf\\DmClientOnScenarioDownload" /Disable >> "%LOG%" 2>&1',
      'schtasks /Change /TN "\\Microsoft\\Windows\\DiskDiagnostic\\Microsoft-Windows-DiskDiagnosticDataCollector" /Disable >> "%LOG%" 2>&1',
      'schtasks /Change /TN "\\Microsoft\\Windows\\Maps\\MapsToastTask" /Disable >> "%LOG%" 2>&1',
      'schtasks /Change /TN "\\Microsoft\\Windows\\Maps\\MapsUpdateTask" /Disable >> "%LOG%" 2>&1'
    );
  }
  if (debloat.removeEdgeBrowser) {
    lines.push(
      '',
      'echo [DEBLOAT] Uninstalling Microsoft Edge Browser before FirstLogon (keeping WebView2)... >> "%LOG%"',
      'reg add "HKLM\\SOFTWARE\\WOW6432Node\\Microsoft\\EdgeUpdateDev" /v AllowUninstall /t REG_DWORD /d 1 /f >> "%LOG%" 2>&1',
      'reg delete "HKLM\\SOFTWARE\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\Microsoft Edge" /v NoRemove /f >> "%LOG%" 2>&1',
      'powershell -NoProfile -Command "$e = Get-ChildItem -Path \\"${env:ProgramFiles(x86)}\\Microsoft\\Edge\\Application\\*\\Installer\\setup.exe\\" -EA SilentlyContinue | Select-Object -First 1; if ($e) { Start-Process -FilePath $e.FullName -ArgumentList \'--uninstall --msedge --channel=stable --system-level --verbose-logging --force-uninstall\' -Wait -WindowStyle Hidden }; Remove-Item \'C:\\Users\\Public\\Desktop\\Microsoft Edge.lnk\',\'C:\\ProgramData\\Microsoft\\Windows\\Start Menu\\Programs\\Microsoft Edge.lnk\' -Force -EA SilentlyContinue" >> "%LOG%" 2>&1'
    );
  }

  // Custom System Batch Script
  if (config.customScripts?.setupComplete && config.customScripts.setupComplete.trim()) {
    lines.push(
      '',
      'echo [CUSTOM] Running custom SetupComplete commands... >> "%LOG%"',
      config.customScripts.setupComplete.trim()
    );
  }

  lines.push('', 'echo [%date% %time%] WinForge SetupComplete finished >> "%LOG%"', 'exit /b 0', '');
  return lines.join('\r\n');
}

export function generateFirstLogonPs1(config, paths = {}) {
  const smart = paths.smartProfiles;
  const installers = (config.installers || []).filter(
    (i) => i && i.path && i.phase === 'firstlogon'
  );
  const scoopCfg = config.scoop || {};
  const scoopApps = Array.isArray(scoopCfg.apps) ? scoopCfg.apps.filter((a) => a && a.name) : [];
  const ghCfg = config.githubApps || {};
  const ghApps = Array.isArray(ghCfg.apps) ? ghCfg.apps.filter((a) => a && (a.repo || a.assetUrl)) : [];
  const klite = config.klite || {};
  const winrar = config.winrar || {};
  const lowRam = config.lowRam || {};
  const autoUpdate = config.autoUpdate || {};
  const winPulse = config.winPulse || {};
  const iotCompat = config.iotCompat || {};
  const debloat = config.debloat || {};
  const vRepo = config.ventoyRepo || {};
  const vFolder = String(vRepo.usbFolderName || 'WINSO_Repo').replace(/[^a-zA-Z0-9_-]/g, '') || 'WINSO_Repo';
  const wingetIds = Array.isArray(config.wingetPackages)
    ? config.wingetPackages.map((s) => String(s).trim()).filter(Boolean)
    : [];
  const wallpaper = (config.tweaks?.wallpaperPath || '').trim();
  const cleanup = config.tweaks?.cleanupInstallers !== false;

  const smartLowScoop = Array.isArray(smart?.lowProfileData?.scoop?.apps) ? smart.lowProfileData.scoop.apps : [];
  const smartHighScoop = Array.isArray(smart?.highProfileData?.scoop?.apps) ? smart.highProfileData.scoop.apps : [];
  const getTierGhApps = (profile) => (Array.isArray(profile?.githubApps?.apps) ? profile.githubApps.apps : [])
    .filter((a) => a && (a.repo || a.assetUrl));
  const smartLowGh = getTierGhApps(smart?.lowProfileData);
  const smartHighGh = getTierGhApps(smart?.highProfileData);

  const needScoop = scoopApps.length > 0 || smartLowScoop.length > 0 || smartHighScoop.length > 0 || (klite.enabled && klite.mode === 'mpchc-scoop') || Boolean(lowRam.replaceSearchWithEverything);

  const lines = [
    '# WINSO Builder - FirstLogon Automation Script',
    '$ErrorActionPreference = "Continue"',
    'try { $Host.UI.RawUI.WindowTitle = "WINSO Builder - Installing Apps & Settings..." } catch {}',
    '$LogDir = "C:\\WinForge\\Logs"',
    'New-Item -ItemType Directory -Path $LogDir -Force | Out-Null',
    '$LogFile = Join-Path $LogDir "FirstLogon.log"',
    'Start-Transcript -Path $LogFile -Append',
    'Write-Host "============================================================" -ForegroundColor Cyan',
    'Write-Host "  WINSO Builder - FirstLogon Automation ($(Get-Date))" -ForegroundColor Cyan',
    'Write-Host "  Please keep this window open until installation finishes!" -ForegroundColor Yellow',
    'Write-Host "============================================================" -ForegroundColor Cyan',
    '',
    '# Wait briefly (up to 15s) for network / DHCP to come online after first logon',
    'for ($w = 1; $w -le 5; $w++) {',
    '  try {',
    '    $t = New-Object System.Net.Sockets.TcpClient',
    '    $ar = $t.BeginConnect("1.1.1.1", 443, $null, $null)',
    '    if ($ar.AsyncWaitHandle.WaitOne(2000, $false) -and $t.Connected) { $t.EndConnect($ar); $t.Close(); Write-Host "[NET] Internet connection ready." -ForegroundColor Green; break }',
    '    $t.Close()',
    '  } catch {}',
    '  Write-Host "[NET] Waiting for network ($w/5)..."',
    '  Start-Sleep -Seconds 2',
    '}',
    '',
    '# Auto-detect Ventoy USB Shared Repo (?:\\WINSO_Repo) -> falls back seamlessly to C:\\WinForge',
    '$RepoRoot = "C:\\WinForge"',
    ...(vRepo.enabled ? [
      `$VentoyFound = Get-PSDrive -PSProvider FileSystem | Where-Object { $_.Name -ne 'C' -and (Test-Path -LiteralPath "$($_.Root)${vFolder}") } | Select-Object -First 1`,
      'if ($VentoyFound) {',
      `  $RepoRoot = Join-Path $VentoyFound.Root '${vFolder}'`,
      '  Write-Host "[VENTOY] Detected pre-cached Ventoy Repo at $RepoRoot (using offline files; downloading ONLY newer updates!)" -ForegroundColor Green',
      '} else {',
      '  Write-Host "[VENTOY] External Ventoy Repo not attached -> using C:\\WinForge / online fallback."',
      '}'
    ] : []),
    '',
    '# === LIVE DISK SPACE GUARD & AUTO-CLEANUP HELPER ===',
    'function Get-FreeCDriveGb {',
    '  try { return [Math]::Round((Get-PSDrive -Name C).Free / 1GB, 2) } catch { return 99 }',
    '}',
    'function Ensure-FreeDiskSpace([double]$MinGb = 2.5, [string]$StepName = "Install") {',
    '  $freeGb = Get-FreeCDriveGb',
    '  if ($freeGb -ge $MinGb) { return $true }',
    '  Write-Host "[DISK] Low free space on C: ($freeGb GB < $MinGb GB) before $StepName -> running automatic cleanup..." -ForegroundColor Yellow',
    '  if (Test-Path "C:\\WinForge\\Office") { Remove-Item "C:\\WinForge\\Office" -Recurse -Force -ErrorAction SilentlyContinue }',
    '  if (Get-Command scoop -ErrorAction SilentlyContinue) { & scoop cache rm * 2>$null | Out-Null }',
    '  Get-ChildItem -Path $env:TEMP -Force -ErrorAction SilentlyContinue | Remove-Item -Recurse -Force -ErrorAction SilentlyContinue',
    '  Get-ChildItem -Path "C:\\Windows\\Temp" -Force -ErrorAction SilentlyContinue | Remove-Item -Recurse -Force -ErrorAction SilentlyContinue',
    '  & compact.exe /CompactOS:always 2>$null | Out-Null',
    '  $freeGb = Get-FreeCDriveGb',
    '  Write-Host "[DISK] Free space on C: after cleanup: $freeGb GB" -ForegroundColor Cyan',
    '  if ($freeGb -lt 1.5) {',
    '    if (Test-Path "C:\\Windows.old") { Write-Host "[DISK] Note: C:\\Windows.old exists from a previous OS install and consumes large disk space." -ForegroundColor Yellow }',
    '    Write-Host "[DISK] WARNING: Critically low disk space ($freeGb GB free) -> skipping $StepName to protect Windows!" -ForegroundColor Red',
    '    return $false',
    '  }',
    '  return $true',
    '}',
    'Write-Host ("[DISK] Initial free space on C: " + (Get-FreeCDriveGb) + " GB") -ForegroundColor Cyan',
    'if (Test-Path "C:\\WinForge\\Office") { Write-Host "[DISK] Removing leftover C:\\WinForge\\Office installer cache to free space..." -ForegroundColor Cyan; Remove-Item "C:\\WinForge\\Office" -Recurse -Force -ErrorAction SilentlyContinue }',
    ''
  ];

  // === HARDWARE PROBE & 3-TIER SMART UNIVERSAL AUTO-PROFILE ENGINE (RAM + CPU + GPU + Laptop/Desktop + LTSC Detection) ===
  if (smart && smart.enabled) {
    const lowRamLimit = Number(smart.ramThresholdGb) || 8;
    const lowCpuLimit = Number(smart.cpuThresholdThreads) || 4;
    const highRamMin = Number(smart.highRamMinGb) || 12;
    const highCpuMin = Number(smart.highCpuMinThreads) || 6;
    const lowName = escapePsSingle(smart.lowRamProfile || 'Low-RAM Rust Profile');
    const highName = escapePsSingle(smart.highSpecProfile || 'Full Workstation Profile');

    lines.push(
      '# === SMART 3-TIER HARDWARE DETECTION (RAM + CPU + GPU + OS Edition) ===',
      '$OsCaption       = (Get-CimInstance Win32_OperatingSystem).Caption',
      '$IsIotOrLtsc     = ($OsCaption -match "LTSC|IoT")',
      '$DetectedRamGb   = [Math]::Round((Get-CimInstance Win32_ComputerSystem).TotalPhysicalMemory / 1GB, 1)',
      '$CpuObjs         = @(Get-CimInstance Win32_Processor)',
      '$CpuName         = ($CpuObjs | Select-Object -First 1 -ExpandProperty Name)',
      '$DetectedCores   = ($CpuObjs | Measure-Object -Property NumberOfCores -Sum).Sum',
      '$DetectedThreads = ($CpuObjs | Measure-Object -Property NumberOfLogicalProcessors -Sum).Sum',
      '$IsWeakCpuBrand  = ($CpuName -match "Celeron|Pentium|Atom|Core\\(TM\\)2|Athlon\\s*(Silver|Gold|II|X2)|Sempron|A4-|A6-|E1-|E2-")',
      '$IsLaptop        = [bool](Get-CimInstance Win32_Battery -ErrorAction SilentlyContinue)',
      '$HasDedicatedGpu = [bool]((Get-CimInstance Win32_VideoController -ErrorAction SilentlyContinue | ForEach-Object { $_.Name }) -match "NVIDIA|GeForce|RTX|GTX|Radeon RX|Arc")',
      '$SysDiskGb       = [Math]::Round(((Get-Partition -DriveLetter C -ErrorAction SilentlyContinue).Size) / 1GB, 0)',
      'Write-Host "[HARDWARE] OS: $OsCaption (LTSC/IoT=$IsIotOrLtsc)"',
      'Write-Host "[HARDWARE] CPU: $CpuName ($DetectedCores C / $DetectedThreads T, WeakBrand=$IsWeakCpuBrand)"',
      'Write-Host "[HARDWARE] RAM: ${DetectedRamGb}GB | Laptop: $IsLaptop | Dedicated GPU: $HasDedicatedGpu | C: ${SysDiskGb}GB"',
      '',
      `if (($DetectedRamGb -le ${lowRamLimit}) -or ($DetectedThreads -le ${lowCpuLimit}) -or $IsWeakCpuBrand) {`,
      '  $ActiveProfileTier = "LOW_RAM"',
      `  Write-Host "[SMART-PROFILE] TIER 1 (WEAK PC) -> ${lowName} + WinRust + Aggressive Low-RAM!" -ForegroundColor Yellow`,
      `} elseif (($DetectedRamGb -ge ${highRamMin}) -and ($DetectedThreads -ge ${highCpuMin})) {`,
      '  $ActiveProfileTier = "HIGH_SPEC"',
      `  Write-Host "[SMART-PROFILE] TIER 3 (HIGH-SPEC / WORKSTATION) -> ${highName} (Full UI, NO WinRust)" -ForegroundColor Green`,
      '} else {',
      '  $ActiveProfileTier = "MID_RANGE"',
      `  Write-Host "[SMART-PROFILE] TIER 2 (MID-RANGE) -> ${highName} + Brave RAM-Saver & Light Optimizations (NO forced WinRust)" -ForegroundColor Cyan`,
      '}',
      ''
    );

    if (smart.autoLaptopDesktop !== false) {
      lines.push(
        '# Auto Laptop vs Desktop power & hibernation adaptation',
        'if ($IsLaptop) {',
        '  Write-Host "[POWER] Laptop detected -> Balanced Power Plan + Hibernation kept enabled"',
        '  powercfg /setactive 381b4222-f694-41f0-9685-ff5bb260df2e 2>$null | Out-Null',
        '} else {',
        '  Write-Host "[POWER] Desktop detected -> High Performance Plan + Disabling Hibernation"',
        '  powercfg /setactive 8c5e7fda-e8bf-4a96-9a85-a6e23a8c635c 2>$null | Out-Null',
        '  powercfg /h off 2>$null | Out-Null',
        '}',
        ''
      );
    }

    if (smart.autoSmallSsdCompact !== false) {
      lines.push(
        'if ($SysDiskGb -gt 0 -and $SysDiskGb -le 150) {',
        '  Write-Host "[DISK] Small SSD ($SysDiskGb GB) detected -> Enabling CompactOS..."',
        '  & compact.exe /CompactOS:always | Out-Null',
        '}',
        ''
      );
    }
  } else {
    lines.push(
      '$OsCaption       = (Get-CimInstance Win32_OperatingSystem).Caption',
      '$IsIotOrLtsc     = ($OsCaption -match "LTSC|IoT")',
      '$HasDedicatedGpu = [bool]((Get-CimInstance Win32_VideoController -ErrorAction SilentlyContinue | ForEach-Object { $_.Name }) -match "NVIDIA|GeForce|RTX|GTX|Radeon RX|Arc")',
      ''
    );
  }

  // === IoT LTSC FULL COMPATIBILITY PACK (WinGet + Microsoft Store + VC++ + DirectX + WebView2 + .NET + Codecs + Greek LP) ===
  if (iotCompat.enabled !== false) {
    const onlyOnLtsc = iotCompat.mode === 'auto-ltsc';
    lines.push(
      '# === FULL COMPATIBILITY PACK (IoT LTSC Store, WinGet, VC++, DirectX, WebView2, .NET, Media Codecs) ===',
      `$RunIotBase = $${onlyOnLtsc ? 'false' : 'true'}`,
      ...(onlyOnLtsc ? ['if ($IsIotOrLtsc) { $RunIotBase = $true }'] : []),
      'if ($IsIotOrLtsc -or $RunIotBase) {',
      '  [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12',
      '  # 1. Bootstrap WinGet & AppX Frameworks (VCLibs + UI.Xaml + DesktopAppInstaller) if winget is missing (always missing on IoT LTSC!)',
      '  if (-not (Get-Command winget -ErrorAction SilentlyContinue)) {',
      '    Write-Host "[COMPAT] WinGet missing (LTSC/IoT) -> Installing official Microsoft VCLibs, UI.Xaml & DesktopAppInstaller..."',
      '    try {',
      '      $wgTmp = Join-Path $env:TEMP "WINSO_WinGetBootstrap"',
      '      New-Item -ItemType Directory -Path $wgTmp -Force | Out-Null',
      '      $wgRel = Invoke-RestMethod -Uri "https://api.github.com/repos/microsoft/winget-cli/releases/latest" -Headers @{ "User-Agent" = "WINSOBuilder" } -TimeoutSec 25',
      '      $depsZip = $wgRel.assets | Where-Object { $_.name -like "*Dependencies.zip" } | Select-Object -First 1',
      '      $bundle  = $wgRel.assets | Where-Object { $_.name -like "*.msixbundle" } | Select-Object -First 1',
      '      if ($depsZip) {',
      '        $zPath = Join-Path $wgTmp $depsZip.name',
      '        Invoke-WebRequest -Uri $depsZip.browser_download_url -OutFile $zPath -UseBasicParsing',
      '        $zOut = Join-Path $wgTmp "deps"',
      '        Expand-Archive -LiteralPath $zPath -DestinationPath $zOut -Force',
      '        Get-ChildItem -Path (Join-Path $zOut "x64") -Filter "*.appx" -ErrorAction SilentlyContinue | ForEach-Object {',
      '          Add-AppxPackage -Path $_.FullName -ErrorAction SilentlyContinue',
      '        }',
      '      }',
      '      if ($bundle) {',
      '        $bPath = Join-Path $wgTmp $bundle.name',
      '        Invoke-WebRequest -Uri $bundle.browser_download_url -OutFile $bPath -UseBasicParsing',
      '        Add-AppxPackage -Path $bPath -ErrorAction SilentlyContinue',
      '      }',
      '      Remove-Item -LiteralPath $wgTmp -Recurse -Force -ErrorAction SilentlyContinue',
      '    } catch { Write-Host "[COMPAT] WinGet bootstrap warning: $_" }',
      '  }',
      '',
      ...(iotCompat.installMsStore !== false ? [
        '  # 2. Install official Microsoft Store on IoT LTSC (after VCLibs & UI.Xaml dependencies are present)',
        '  if ($IsIotOrLtsc -and -not (Get-AppxPackage -Name "Microsoft.WindowsStore" -AllUsers -ErrorAction SilentlyContinue)) {',
        '    Write-Host "[COMPAT] Installing official Microsoft Store on IoT LTSC (wsreset -i)..."',
        '    try {',
        '      Start-Process -FilePath "wsreset.exe" -ArgumentList "-i" -WindowStyle Hidden -Wait -ErrorAction SilentlyContinue',
        '      Start-Sleep -Seconds 10',
        '      Get-AppxPackage -AllUsers *WindowsStore* | ForEach-Object {',
        '        Add-AppxPackage -DisableDevelopmentMode -Register "$($_.InstallLocation)\\AppXManifest.xml" -ErrorAction SilentlyContinue',
        '      }',
        '    } catch { Write-Host "[COMPAT] Microsoft Store bootstrap warning: $_" }',
        '  }'
      ] : []),
      '',
      '  # 3. Install Universal Runtimes (VC++ 2010/2013/2015-2022, DirectX, WebView2, .NET 8/10) for 100% app & game compatibility',
      '  if (Get-Command winget -ErrorAction SilentlyContinue) {',
      ...(iotCompat.installRuntimes !== false ? [
        '    Write-Host "[COMPAT] Installing Visual C++ Redistributables, DirectX, Edge WebView2 & .NET Runtimes..."',
        '    $CompatPkgs = @(',
        '      "Microsoft.VCRedist.2015+.x64",',
        '      "Microsoft.VCRedist.2015+.x86",',
        '      "Microsoft.VCRedist.2013.x64",',
        '      "Microsoft.VCRedist.2013.x86",',
        '      "Microsoft.DirectX",',
        '      "Microsoft.EdgeWebView2Runtime",',
        '      "Microsoft.DotNet.DesktopRuntime.8",',
        '      "Microsoft.DotNet.DesktopRuntime.10"',
        '    )',
        '    foreach ($cp in $CompatPkgs) {',
        '      winget install --id $cp --exact --silent --accept-package-agreements --accept-source-agreements',
        '    }'
      ] : []),
      ...(iotCompat.installMediaExtensions !== false ? [
        '    Write-Host "[COMPAT] Installing Media Extensions (AV1, VP9, WebP, HEIF, OpenCL/OpenGL/Vulkan)..."',
        '    foreach ($extId in @("9MVZQVXJBQ9V","9N4D0MSMP0PT","9PG2DK419DRG","9PMMSR1CGPWG","9NQPSL29BFFF")) {',
        '      winget install --id $extId --source msstore --silent --accept-package-agreements --accept-source-agreements',
        '    }'
      ] : []),
      ...(iotCompat.installLtscEssentials !== false ? [
        '    if ($IsIotOrLtsc) {',
        '      Write-Host "[COMPAT] Restoring essential utilities missing on IoT LTSC (Calculator, Snipping Tool, Windows Terminal)..."',
        '      winget install --id "9WZDNCRFHVN5" --source msstore --silent --accept-package-agreements --accept-source-agreements',
        '      winget install --id "9MZ95KL8MR0L" --source msstore --silent --accept-package-agreements --accept-source-agreements',
        '      winget install --id "Microsoft.WindowsTerminal" --exact --silent --accept-package-agreements --accept-source-agreements',
        '    }'
      ] : []),
      ...(iotCompat.installGamingSupport !== false ? [
        '    if ($IsIotOrLtsc -and $HasDedicatedGpu) {',
        '      Write-Host "[COMPAT] Dedicated GPU detected on IoT LTSC -> Installing Xbox App & Gaming Services..."',
        '      winget install --id "9MV0B5HZVK9Z" --source msstore --silent --accept-package-agreements --accept-source-agreements',
        '    }'
      ] : []),
      '  }',
      ...(iotCompat.installGreekLangPack ? [
        '  # 4. Install Greek Language Pack (el-GR) on English IoT LTSC builds',
        '  if ($IsIotOrLtsc -and (Get-Command Install-Language -ErrorAction SilentlyContinue)) {',
        '    Write-Host "[COMPAT] Installing Greek Language Pack (el-GR) on IoT LTSC..."',
        '    try { Install-Language -Language "el-GR" -CopyToSettings -ErrorAction SilentlyContinue } catch {}',
        '  }'
      ] : []),
      '}',
      ''
    );
  }

  // Scoop automatic installation & app provisioning (upgradeable via `scoop update *`)
  if (needScoop) {
    const neededBuckets = new Map();
    for (const a of [...scoopApps, ...smartLowScoop, ...smartHighScoop]) {
      const b = (a.bucket || 'main').toLowerCase();
      if (b && b !== 'main') {
        neededBuckets.set(b, a.isOfficialBucket ? '' : (a.repoUrl || ''));
      }
    }
    if (klite.enabled && klite.mode === 'mpchc-scoop') {
      neededBuckets.set('extras', '');
    }
    if (lowRam.replaceSearchWithEverything) {
      neededBuckets.set('extras', '');
    }

    lines.push(
      'Write-Host "[SCOOP] Setting up Scoop Package Manager & selected apps..."',
      '[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12',
      'try { Set-ExecutionPolicy -ExecutionPolicy RemoteSigned -Scope CurrentUser -Force -ErrorAction SilentlyContinue } catch {}',
      '$ScoopRoot = Join-Path $env:USERPROFILE "scoop"',
      '$ScoopCacheTarget = Join-Path $ScoopRoot "cache"',
      '$BundledCache = Join-Path $RepoRoot "ScoopCache"',
      'if (-not (Test-Path $BundledCache)) { $BundledCache = "C:\\WinForge\\ScoopCache" }',
      '',
      'if (-not (Get-Command scoop -ErrorAction SilentlyContinue)) {',
      '  Write-Host "[SCOOP] Installing Scoop..."',
      '  try {',
      '    $installerScript = Invoke-RestMethod -Uri "https://get.scoop.sh" -TimeoutSec 25',
      '    Invoke-Expression "& { $installerScript } -RunAsAdmin"',
      '  } catch {',
      '    Write-Host "[SCOOP] Online bootstrap unavailable or failed: $_"',
      '  }',
      '  $env:PATH = "$ScoopRoot\\shims;$env:PATH"',
      '}',
      '',
      'if (Test-Path $BundledCache) {',
      '  New-Item -ItemType Directory -Path $ScoopCacheTarget -Force | Out-Null',
      '  Write-Host "[SCOOP] Importing offline cached packages from ISO into $ScoopCacheTarget..."',
      '  Copy-Item -Path "$BundledCache\\*" -Destination $ScoopCacheTarget -Force -ErrorAction SilentlyContinue',
      '}',
      '',
      'function Invoke-ScoopSafe([string]$AppRef, [string]$Label = "") {',
      '  if (-not (Ensure-FreeDiskSpace -MinGb 2.0 -StepName "Scoop $AppRef")) { return }',
      '  if ($Label) { Write-Host "  -> [$Label] scoop install $AppRef" } else { Write-Host "  -> scoop install $AppRef" }',
      `  scoop install $AppRef${scoopCfg.installGlobal ? ' --global' : ''}`,
      '  # Free only this app\'s download: the rest of the cache holds bundled packages still waiting to be installed',
      '  $AppName = ($AppRef -split "/")[-1]',
      '  & scoop cache rm $AppName 2>$null | Out-Null',
      '}',
      '',
      'if (Get-Command scoop -ErrorAction SilentlyContinue) {',
      '  Write-Host "[SCOOP] Installing core tools (7zip, git)..."',
      '  Invoke-ScoopSafe "main/7zip" "CORE"',
      '  Invoke-ScoopSafe "main/git" "CORE"'
    );

    for (const [bName, customRepo] of neededBuckets.entries()) {
      if (customRepo) {
        lines.push(`  scoop bucket add ${escapePsSingle(bName)} '${escapePsSingle(customRepo)}'`);
      } else {
        lines.push(`  scoop bucket add ${escapePsSingle(bName)}`);
      }
    }

    const globalFlag = scoopCfg.installGlobal ? ' --global' : '';
    lines.push('  Write-Host "[SCOOP] Installing selected applications..."');
    const scoopKey = (a) => a.name.toLowerCase();
    const pushScoopInstall = (a, label, indent = '  ') => {
      const ref = a.bucket ? `${a.bucket}/${a.name}` : a.name;
      lines.push(`${indent}Invoke-ScoopSafe '${escapePsSingle(ref)}'${label ? ` '${label}'` : ''}`);
    };
    if (smart && smart.enabled && (smartLowScoop.length > 0 || smartHighScoop.length > 0)) {
      // Each tier gets its own apps plus the apps chosen in the current UI that its profile lacks
      const pushTier = (tierApps, label) => {
        for (const a of tierApps) pushScoopInstall(a, label, '    ');
        for (const a of appsMissingFrom(tierApps, scoopApps, scoopKey)) pushScoopInstall(a, 'SHARED', '    ');
      };
      lines.push('  if ($ActiveProfileTier -eq "LOW_RAM") {');
      pushTier(smartLowScoop, 'LOW_RAM');
      lines.push('  } else {');
      pushTier(smartHighScoop, 'HIGH_SPEC');
      lines.push('  }');
    } else {
      for (const a of scoopApps) pushScoopInstall(a);
    }
    if (klite.enabled && klite.mode === 'mpchc-scoop') {
      lines.push(`  Invoke-ScoopSafe 'extras/mpc-hc-fork' 'MEDIA'`);
    }
    if (lowRam.replaceSearchWithEverything) {
      lines.push(
        '  Write-Host "  -> Installing Everything + EverythingToolbar (Replacing heavy Windows Search)..."',
        `  Invoke-ScoopSafe 'extras/everything' 'SEARCH'`,
        `  Invoke-ScoopSafe 'extras/everythingtoolbar' 'SEARCH'`,
        '  $evExe = Join-Path $ScoopRoot "apps\\everything\\current\\Everything.exe"',
        '  if (Test-Path -LiteralPath $evExe) {',
        '    Set-ItemProperty -Path "HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Run" -Name "Everything" -Value "`"$evExe`" -startup" -Force',
        '    Start-Process -FilePath $evExe -ArgumentList "-startup" -ErrorAction SilentlyContinue',
        '  }',
        '  # Hide default heavy Microsoft Search button on taskbar',
        '  Set-ItemProperty -Path "HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Search" -Name SearchboxTaskbarMode -Value 0 -Type DWord -Force -ErrorAction SilentlyContinue',
        '  Stop-Service WSearch -Force -ErrorAction SilentlyContinue; Set-Service WSearch -StartupType Disabled -ErrorAction SilentlyContinue'
      );
    }

    lines.push('  & scoop cache rm * 2>$null | Out-Null');

    if (autoUpdate.updateScoopOnInstall !== false) {
      lines.push(
        '  if (Ensure-FreeDiskSpace -MinGb 2.0 -StepName "Scoop Update") {',
        '    Write-Host "[SCOOP] Updating Scoop & all installed Scoop apps to latest versions..."',
        '    scoop update',
        '    scoop update *',
        '    scoop cleanup *',
        '    & scoop cache rm * 2>$null | Out-Null',
        '  }'
      );
    }

    if (scoopCfg.createUpdateShortcut !== false) {
      lines.push(
        '  Write-Host "[SCOOP] Creating one-click Update-Scoop-Apps.cmd on Desktop..."',
        '  $UpdateCmd = Join-Path ([Environment]::GetFolderPath("Desktop")) "Update-Scoop-Apps.cmd"',
        '  $UpdateScript = @"',
        '@echo off',
        'title Scoop - Upgrade All Installed Apps',
        'echo Updating Scoop buckets...',
        'call scoop update',
        'echo Upgrading all installed applications...',
        'call scoop update *',
        'echo Cleaning old versions...',
        'call scoop cleanup *',
        'echo.',
        'echo Done! All apps are up to date.',
        'pause',
        '"@',
        '  Set-Content -LiteralPath $UpdateCmd -Value $UpdateScript -Encoding ASCII'
      );
    }

    lines.push('} else { Write-Host "[SCOOP] Warning: scoop command not available (check internet connection)." }', '');
  }

  // FirstLogon installers
  if (installers.length > 0) {
    lines.push('Write-Host "[APPS] Running FirstLogon installers..."');
    for (const app of installers) {
      const fileName = escapePsSingle(path.basename(app.path));
      const ext = path.extname(app.path).toLowerCase();
      const args = escapePsSingle((app.args || '').trim());
      lines.push(`Write-Host "Installing ${escapePsSingle(app.name || fileName)}..."`);
      if (ext === '.msi') {
        lines.push(`Start-Process -FilePath "msiexec.exe" -ArgumentList '/i "C:\\WinForge\\Installers\\${fileName}" ${args || '/qn /norestart'}' -Wait`);
      } else if (ext === '.ps1') {
        const ps1Args = getPs1Args(app);
        lines.push(`& "C:\\WinForge\\Installers\\${fileName}"${ps1Args ? ` ${ps1Args}` : ''}`);
      } else {
        lines.push(`Start-Process -FilePath "C:\\WinForge\\Installers\\${fileName}" ${args ? `-ArgumentList '${args}'` : ''} -Wait`);
      }
    }
    lines.push('');
  }

  // Optional Winget packages + K-Lite Codec Pack (Standard/Full/Mega with MPC-HC)
  const allWingetIds = [...wingetIds];
  if (klite.enabled && klite.mode !== 'offline' && klite.mode !== 'mpchc-scoop') {
    const kliteWingetMap = {
      standard: 'CodecGuide.K-LiteCodecPack.Standard',
      full: 'CodecGuide.K-LiteCodecPack.Full',
      mega: 'CodecGuide.K-LiteCodecPack.Mega'
    };
    const klId = kliteWingetMap[klite.edition || 'standard'] || 'CodecGuide.K-LiteCodecPack.Standard';
    if (!allWingetIds.includes(klId)) allWingetIds.unshift(klId);
  }

  if (allWingetIds.length > 0 || autoUpdate.updateWingetOnInstall !== false) {
    lines.push('if ((Get-Command winget -ErrorAction SilentlyContinue) -and (Ensure-FreeDiskSpace -MinGb 2.5 -StepName "WinGet Packages")) {');
    if (allWingetIds.length > 0) {
      lines.push('  Write-Host "[WINGET] Installing requested Winget packages (including K-Lite if enabled)..."');
      for (const pkg of allWingetIds) {
        lines.push(`  if (Ensure-FreeDiskSpace -MinGb 2.0 -StepName "WinGet ${escapePsSingle(pkg)}") { winget install --id "${escapePsSingle(pkg)}" --exact --silent --accept-package-agreements --accept-source-agreements }`);
      }
    }
    if (autoUpdate.updateWingetOnInstall !== false) {
      lines.push(
        '  if (Ensure-FreeDiskSpace -MinGb 2.5 -StepName "WinGet Upgrade All") {',
        '    Write-Host "[UPDATE] Upgrading ALL installed Windows/Winget apps to latest versions..."',
        '    winget upgrade --all --silent --accept-package-agreements --accept-source-agreements --include-unknown',
        '  }'
      );
    }
    lines.push('} else { Write-Host "[WINGET] winget unavailable or disk low, skipping." }', '');
  }

  // GitHub Releases & Craft Apps Installer
  const hasTierGhApps = Boolean(smart?.enabled) && (smartLowGh.length > 0 || smartHighGh.length > 0);
  if (ghApps.length > 0 || hasTierGhApps) {
    lines.push(
      'Write-Host "[GITHUB] Installing selected GitHub Releases & Craft Apps..."',
      '[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12',
      '$GhLocalDir = Join-Path $RepoRoot "GitHubApps"',
      'if (-not (Test-Path $GhLocalDir)) { $GhLocalDir = "C:\\WinForge\\GitHubApps" }',
      '$GhDlDir    = "C:\\WinForge\\GitHubApps"',
      'New-Item -ItemType Directory -Path $GhDlDir -Force | Out-Null',
      '$AppsRoot   = "C:\\Program Files\\WinForgeApps"',
      'New-Item -ItemType Directory -Path $AppsRoot -Force | Out-Null',
      '',
      'function New-AppShortcut([string]$TargetExe, [string]$ShortcutName, [switch]$Desktop) {',
      '  $wsh = New-Object -ComObject WScript.Shell',
      '  $startDir = Join-Path $env:APPDATA "Microsoft\\Windows\\Start Menu\\Programs\\WinForge Apps"',
      '  New-Item -ItemType Directory -Path $startDir -Force | Out-Null',
      '  $s = $wsh.CreateShortcut((Join-Path $startDir "$ShortcutName.lnk"))',
      '  $s.TargetPath = $TargetExe; $s.WorkingDirectory = (Split-Path $TargetExe -Parent); $s.Save()',
      '  if ($Desktop) {',
      '    $d = $wsh.CreateShortcut((Join-Path ([Environment]::GetFolderPath("Desktop")) "$ShortcutName.lnk"))',
      '    $d.TargetPath = $TargetExe; $d.WorkingDirectory = (Split-Path $TargetExe -Parent); $d.Save()',
      '  }',
      '}',
      ''
    );

    const pushGhInstall = (app) => {
      const safeRepo = (app.repo || app.name || 'app').replace(/[^a-zA-Z0-9_-]/g, '_');
      const cachedName = app.assetName ? `${safeRepo}__${app.assetName}` : '';
      const appName = escapePsSingle(app.name || app.repo);
      const repo = escapePsSingle(app.repo || '');
      const installType = app.installType || 'exe-silent';
      const args = escapePsSingle(app.silentArgs || '/S');

      lines.push(
        `Write-Host "  [GitHub] Processing ${appName} (${repo})..."`,
        `if (-not (Ensure-FreeDiskSpace -MinGb 1.5 -StepName "GitHub ${appName}")) { Write-Host "  [GitHub] Skipped ${appName} due to low disk space." -ForegroundColor Yellow } else {`,
        `$ghFile = $null`,
        `$ghDownloadedTmp = $false`,
        ...(cachedName ? [
          `$candidate = Join-Path $GhLocalDir '${escapePsSingle(cachedName)}'`,
          `if (Test-Path -LiteralPath $candidate) { $ghFile = $candidate }`
        ] : []),
        `if (-not $ghFile -and '${repo}') {`,
        `  try {`,
        `    $rel = Invoke-RestMethod -Uri "https://api.github.com/repos/${repo}/releases/latest" -Headers @{ "User-Agent" = "WinForgeStudio" } -TimeoutSec 25`,
        `    $asset = $rel.assets | Where-Object { $_.name -match '(windows|win64|x64|x86_64).*\\.(msi|exe|zip)$' -and $_.name -notmatch '(arm64|aarch64|asc|sig)' } | Select-Object -First 1`,
        `    if (-not $asset) { $asset = $rel.assets | Where-Object { $_.name -match '\\.(msi|exe|zip)$' -and $_.name -notmatch '(linux|macos|darwin|arm64|asc|sig)' } | Select-Object -First 1 }`,
        `    if ($asset) {`,
        `      $ghFile = Join-Path $GhDlDir $asset.name`,
        `      Invoke-WebRequest -Uri $asset.browser_download_url -OutFile $ghFile -UseBasicParsing`,
        `      $ghDownloadedTmp = $true`,
        `    }`,
        `  } catch { Write-Host "  [GitHub] Download failed for ${appName}: $_" }`,
        `}`,
        `if ($ghFile -and (Test-Path -LiteralPath $ghFile)) {`,
        `  $ext = [IO.Path]::GetExtension($ghFile).ToLower()`,
        `  if ($ext -eq '.msi' -or '${installType}' -eq 'msi') {`,
        `    Start-Process -FilePath "msiexec.exe" -ArgumentList "/i \`"$ghFile\`" /qn /norestart" -Wait`,
        `  } elseif ($ext -eq '.zip' -or '${installType}' -eq 'portable-zip') {`,
        `    $dest = Join-Path $AppsRoot '${appName.replace(/[^a-zA-Z0-9 _-]/g, '')}'`,
        `    New-Item -ItemType Directory -Path $dest -Force | Out-Null`,
        `    Expand-Archive -LiteralPath $ghFile -DestinationPath $dest -Force`,
        `    $mainExe = Get-ChildItem -Path $dest -Filter "*.exe" -Recurse | Select-Object -First 1`,
        `    if ($mainExe) { New-AppShortcut -TargetExe $mainExe.FullName -ShortcutName '${appName}' }`,
        `  } elseif ('${installType}' -eq 'portable-exe') {`,
        `    $dest = Join-Path $AppsRoot '${appName.replace(/[^a-zA-Z0-9 _-]/g, '')}'`,
        `    New-Item -ItemType Directory -Path $dest -Force | Out-Null`,
        `    $targetExe = Join-Path $dest ([IO.Path]::GetFileName($ghFile))`,
        `    Copy-Item -LiteralPath $ghFile -Destination $targetExe -Force`,
        `    New-AppShortcut -TargetExe $targetExe -ShortcutName '${appName}' -Desktop`,
        `  } else {`,
        `    Start-Process -FilePath $ghFile ${args ? `-ArgumentList '${args}'` : ''} -Wait`,
        `  }`,
        `  if ($ghDownloadedTmp) { Remove-Item -LiteralPath $ghFile -Force -ErrorAction SilentlyContinue }`,
        `}`,
        `}`,
        ''
      );
    };

    if (hasTierGhApps) {
      const ghKey = (a) => String(a.repo || a.name || a.assetUrl).toLowerCase();
      const pushTier = (tierApps) => {
        for (const app of [...tierApps, ...appsMissingFrom(tierApps, ghApps, ghKey)]) pushGhInstall(app);
      };
      lines.push('if ($ActiveProfileTier -eq "LOW_RAM") {');
      pushTier(smartLowGh);
      lines.push('} else {');
      pushTier(smartHighGh);
      lines.push('}', '');
    } else {
      for (const app of ghApps) pushGhInstall(app);
    }
  }

  // WinRust (HuhDept/WinRust) & Dynamic Auto-RAM Low-RAM Engine (supports Smart Universal Profile OR Always OR Auto-RAM threshold!)
  const smartActive = Boolean(smart && smart.enabled);
  const ramTriggerMode = smartActive ? 'auto' : (lowRam.ramTriggerMode || 'always');
  const ramThresholdGb = smartActive ? (Number(smart.ramThresholdGb) || 8) : (Number(lowRam.ramThresholdGb) || 8);
  const effectiveLowRam = smartActive && smart.lowProfileData?.lowRam
    ? { ...lowRam, ...smart.lowProfileData.lowRam, ramTriggerMode: 'auto', ramThresholdGb }
    : lowRam;
  const hasDynamicLowRam = ramTriggerMode === 'auto' && (
    effectiveLowRam.winRustEnabled ||
    effectiveLowRam.browserRamSaver ||
    effectiveLowRam.disableVisualEffects ||
    effectiveLowRam.disableBackgroundApps ||
    effectiveLowRam.disableSysMain ||
    effectiveLowRam.disableSearchIndex ||
    effectiveLowRam.mergeSvcHost ||
    effectiveLowRam.disableExtraServices ||
    effectiveLowRam.compactOs
  );

  if (effectiveLowRam.winRustEnabled || hasDynamicLowRam || effectiveLowRam.enableMemCompression) {
    lines.push(
      'Write-Host "[LOWRAM] Checking physical RAM on target machine..."',
      '$PhysicalRamGb = [Math]::Round((Get-CimInstance Win32_ComputerSystem).TotalPhysicalMemory / 1GB, 1)',
      'Write-Host "[LOWRAM] Detected RAM: $PhysicalRamGb GB"',
      `$LowRamActive = $${ramTriggerMode === 'always' ? 'true' : 'false'}`,
      ...(ramTriggerMode === 'auto' ? [
        smartActive
          ? 'if ($ActiveProfileTier -eq "LOW_RAM") {'
          : `if ($PhysicalRamGb -le ${ramThresholdGb}) {`,
        `  Write-Host "[LOWRAM] TIER 1 Weak/Low-RAM PC -> ACTIVATING WinRust + Full Low-RAM Stripping + Brave RAM-Saver!"`,
        '  $LowRamActive = $true',
        '} else {',
        ...(smartActive ? [
          '  if ($ActiveProfileTier -eq "MID_RANGE") {',
          '    Write-Host "[LOWRAM] TIER 2 Mid-Range PC -> Applying Brave/Chrome/Edge RAM-Saver & SvcHost merge (keeping clean Windows shell, NO WinRust)."',
          '    $bravePol = "HKLM:\\SOFTWARE\\Policies\\BraveSoftware\\Brave"; New-Item -Path $bravePol -Force | Out-Null',
          '    foreach ($kv in @{ HighEfficiencyModeEnabled=1; HighEfficiencyModeTimeBeforeDiscardInMinutes=10; BatterySaverModeAvailability=2; BackgroundModeEnabled=0; NetworkPredictionOptions=2; BraveRewardsDisabled=1; BraveWalletDisabled=1; BraveVPNDisabled=1; BraveAIChatEnabled=0; BraveNewsDisabled=1; BraveTalkDisabled=1 }.GetEnumerator()) { Set-ItemProperty -Path $bravePol -Name $kv.Key -Value $kv.Value -Type DWord -Force }',
          '    Set-ItemProperty -Path "HKLM:\\SYSTEM\\CurrentControlSet\\Control" -Name SvcHostSplitThresholdInKB -Value 67108864 -Type DWord -Force',
          '  } else {',
          '    Write-Host "[LOWRAM] TIER 3 High-Spec PC ($PhysicalRamGb GB RAM) -> Full Windows UI, skipping WinRust & Low-RAM limits."',
          '  }'
        ] : [
          `  Write-Host "[LOWRAM] High-Spec system detected ($PhysicalRamGb GB RAM) -> Keeping full Windows UI & skipping WinRust."`
        ]),
        '}'
      ] : []),
      '',
      'if ($LowRamActive) {'
    );

    if (effectiveLowRam.enableMemCompression) {
      lines.push(
        '  Write-Host "[LOWRAM] Ensuring Windows Memory Compression is enabled..."',
        '  Enable-MMAgent -MemoryCompression -ErrorAction SilentlyContinue'
      );
    }

    if (ramTriggerMode === 'auto') {
      if (effectiveLowRam.browserRamSaver) {
        lines.push(
          '  Write-Host "[LOWRAM] Applying Brave / Chrome / Edge Memory-Saver & Debloat Policies..."',
          '  $bravePol = "HKLM:\\SOFTWARE\\Policies\\BraveSoftware\\Brave"',
          '  New-Item -Path $bravePol -Force | Out-Null',
          '  foreach ($kv in @{ HighEfficiencyModeEnabled=1; HighEfficiencyModeTimeBeforeDiscardInMinutes=10; BatterySaverModeAvailability=2; BackgroundModeEnabled=0; NetworkPredictionOptions=2; MetricsReportingEnabled=0; BraveRewardsDisabled=1; BraveWalletDisabled=1; BraveVPNDisabled=1; BraveAIChatEnabled=0; BraveNewsDisabled=1; BraveTalkDisabled=1 }.GetEnumerator()) {',
          '    Set-ItemProperty -Path $bravePol -Name $kv.Key -Value $kv.Value -Type DWord -Force',
          '  }',
          ...(effectiveLowRam.browserDisableHwAccel ? ['  Set-ItemProperty -Path $bravePol -Name HardwareAccelerationModeEnabled -Value 0 -Type DWord -Force'] : []),
          '  $chromePol = "HKLM:\\SOFTWARE\\Policies\\Google\\Chrome"',
          '  New-Item -Path $chromePol -Force | Out-Null',
          '  foreach ($kv in @{ HighEfficiencyModeEnabled=1; HighEfficiencyModeTimeBeforeDiscardInMinutes=10; BackgroundModeEnabled=0; NetworkPredictionOptions=2; MetricsReportingEnabled=0 }.GetEnumerator()) {',
          '    Set-ItemProperty -Path $chromePol -Name $kv.Key -Value $kv.Value -Type DWord -Force',
          '  }',
          '  $edgePol = "HKLM:\\SOFTWARE\\Policies\\Microsoft\\Edge"',
          '  New-Item -Path $edgePol -Force | Out-Null',
          '  foreach ($kv in @{ SleepingTabsEnabled=1; SleepingTabsTimeout=600; StartupBoostEnabled=0; BackgroundModeEnabled=0; NetworkPredictionOptions=2; HubsSidebarEnabled=0; EdgeShoppingAssistantEnabled=0 }.GetEnumerator()) {',
          '    Set-ItemProperty -Path $edgePol -Name $kv.Key -Value $kv.Value -Type DWord -Force',
          '  }'
        );
      }
      if (effectiveLowRam.disableVisualEffects) {
        lines.push(
          '  Write-Host "[LOWRAM] Disabling visual animations & transparency..."',
          '  Set-ItemProperty -Path "HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Themes\\Personalize" -Name EnableTransparency -Value 0 -Type DWord -Force',
          '  Set-ItemProperty -Path "HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\VisualEffects" -Name VisualFXSetting -Value 2 -Type DWord -Force',
          '  Set-ItemProperty -Path "HKCU:\\Control Panel\\Desktop\\WindowMetrics" -Name MinAnimate -Value "0" -Force'
        );
      }
      if (effectiveLowRam.mergeSvcHost) {
        lines.push('  Set-ItemProperty -Path "HKLM:\\SYSTEM\\CurrentControlSet\\Control" -Name SvcHostSplitThresholdInKB -Value 67108864 -Type DWord -Force');
      }
      if (effectiveLowRam.disableSysMain) {
        lines.push('  Stop-Service SysMain -Force -ErrorAction SilentlyContinue; Set-Service SysMain -StartupType Disabled -ErrorAction SilentlyContinue');
      }
      if (effectiveLowRam.disableSearchIndex) {
        lines.push('  Stop-Service WSearch -Force -ErrorAction SilentlyContinue; Set-Service WSearch -StartupType Disabled -ErrorAction SilentlyContinue');
      }
      if (effectiveLowRam.disableExtraServices) {
        lines.push('  foreach ($s in @("DiagTrack","dmwappushservice","MapsBroker","WerSvc","RetailDemo","Fax")) { Stop-Service $s -Force -ErrorAction SilentlyContinue; Set-Service $s -StartupType Disabled -ErrorAction SilentlyContinue }');
      }
      if (effectiveLowRam.compactOs) {
        lines.push('  Write-Host "[LOWRAM] Enabling CompactOS..."', '  & compact.exe /CompactOS:always | Out-Null');
      }
    }

    if (effectiveLowRam.winRustEnabled) {
      lines.push(
        '  Write-Host "[WINRUST] Provisioning official WinRust (HuhDept/WinRust) & stripping heavy consumer shell bloat..."',
        '  # Remove remaining heavy Store/Consumer Appx packages on weak PCs so WinRust runs ultra-light',
        '  foreach ($bloat in @("*Bing*","*Clipchamp*","*Copilot*","*WebExperience*","*Teams*","*Solitaire*","*YourPhone*","*Zune*","*Xbox*","*FeedbackHub*","*GetHelp*","*Getstarted*","*People*","*PowerAutomate*","*DevHome*","*OutlookForWindows*")) {',
        '    Get-AppxPackage -AllUsers -Name $bloat -ErrorAction SilentlyContinue | Remove-AppxPackage -AllUsers -ErrorAction SilentlyContinue',
        '  }',
        '  $WrDir = "C:\\WinForge\\WinRust"',
        '  New-Item -ItemType Directory -Path $WrDir -Force | Out-Null',
        '  $WrExe = Join-Path $WrDir "WinRust.exe"',
        '  $WrSearchDir = if (Test-Path (Join-Path $RepoRoot "GitHubApps")) { Join-Path $RepoRoot "GitHubApps" } else { "C:\\WinForge\\GitHubApps" }',
        '  $WrBundled = Get-ChildItem -Path $WrSearchDir -Filter "*WinRust*.exe" -ErrorAction SilentlyContinue | Select-Object -First 1',
        '  if ($WrBundled) {',
        '    Copy-Item -LiteralPath $WrBundled.FullName -Destination $WrExe -Force',
        '  } else {',
        '    try {',
        '      $wrRel = Invoke-RestMethod -Uri "https://api.github.com/repos/HuhDept/WinRust/releases/latest" -Headers @{ "User-Agent" = "WinForgeStudio" } -TimeoutSec 25',
        '      $wrAsset = $wrRel.assets | Where-Object { $_.name -like "*.exe" } | Select-Object -First 1',
        '      if ($wrAsset) { Invoke-WebRequest -Uri $wrAsset.browser_download_url -OutFile $WrExe -UseBasicParsing }',
        '    } catch { Write-Host "[WINRUST] Failed to download WinRust: $_" }',
        '  }',
        '  if (Test-Path -LiteralPath $WrExe) {',
        '    $wsh = New-Object -ComObject WScript.Shell',
        '    $lnk = $wsh.CreateShortcut((Join-Path ([Environment]::GetFolderPath("Desktop")) "WinRust (Rust Shell).lnk"))',
        '    $lnk.TargetPath = $WrExe; $lnk.WorkingDirectory = $WrDir; $lnk.Save()',
        ...(effectiveLowRam.winRustAutoLaunch ? ['    Start-Process -FilePath $WrExe'] : []),
        '  }'
      );
    }

    lines.push('}', '');
  }

  // WinRAR Legitimate License Key (rarreg.key) auto-deployment
  if (winrar.keyPath && winrar.keyPath.trim()) {
    lines.push(
      'Write-Host "[WINRAR] Deploying user rarreg.key license file..."',
      '$RarKey = Join-Path $RepoRoot "Licenses\\rarreg.key"',
      'if (-not (Test-Path -LiteralPath $RarKey)) { $RarKey = "C:\\WinForge\\Licenses\\rarreg.key" }',
      'if (Test-Path -LiteralPath $RarKey) {',
      '  $RarTargets = @(',
      '    "$env:ProgramFiles\\WinRAR",',
      '    "${env:ProgramFiles(x86)}\\WinRAR",',
      '    "$env:APPDATA\\WinRAR",',
      '    "$env:USERPROFILE\\scoop\\apps\\winrar\\current",',
      '    "$env:USERPROFILE\\scoop\\persist\\winrar",',
      '    "C:\\ProgramData\\scoop\\apps\\winrar\\current"',
      '  )',
      '  foreach ($rt in $RarTargets) {',
      '    if (Test-Path -LiteralPath $rt) {',
      '      Copy-Item -LiteralPath $RarKey -Destination (Join-Path $rt "rarreg.key") -Force -ErrorAction SilentlyContinue',
      '      Write-Host "  -> Installed rarreg.key to $rt"',
      '    }',
      '  }',
      '  # Always ensure APPDATA\\WinRAR has a copy as fallback',
      '  New-Item -ItemType Directory -Path "$env:APPDATA\\WinRAR" -Force | Out-Null',
      '  Copy-Item -LiteralPath $RarKey -Destination "$env:APPDATA\\WinRAR\\rarreg.key" -Force -ErrorAction SilentlyContinue',
      '}',
      ''
    );
  }

  // WinPulse (User's Custom App Updater, Cleaner & Diagnostics App) + .NET 10 Desktop Runtime
  if (winPulse.enabled && winPulse.sourceDir) {
    lines.push(
      'Write-Host "[WINPULSE] Installing WinPulse (Updater, Cleaner & Diagnostics)..."',
      ...(winPulse.installDotNet10 !== false ? [
        'Write-Host "  Ensuring .NET 10 Desktop Runtime is installed for WinPulse..."',
        'if (Get-Command winget -ErrorAction SilentlyContinue) {',
        '  winget install --id "Microsoft.DotNet.DesktopRuntime.10" --exact --silent --accept-package-agreements --accept-source-agreements',
        '} else {',
        '  try {',
        '    [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12',
        '    $dnScript = Join-Path $env:TEMP "dotnet-install.ps1"',
        '    Invoke-WebRequest -Uri "https://dot.net/v1/dotnet-install.ps1" -OutFile $dnScript -UseBasicParsing',
        '    & powershell.exe -NoProfile -ExecutionPolicy Bypass -File $dnScript -Channel 10.0 -Runtime windowsdesktop -InstallDir "$env:ProgramFiles\\dotnet"',
        '  } catch { Write-Host "  Warning installing .NET 10 Desktop Runtime: $_" }',
        '}'
      ] : []),
      '$WpSrc = Join-Path $RepoRoot "WinPulse"',
      'if (-not (Test-Path -LiteralPath (Join-Path $WpSrc "WinPulse.exe"))) { $WpSrc = "C:\\WinForge\\WinPulse" }',
      '$WpDst = "$env:ProgramFiles\\WinPulse"',
      'if (Test-Path -LiteralPath (Join-Path $WpSrc "WinPulse.exe")) {',
      '  New-Item -ItemType Directory -Path $WpDst -Force | Out-Null',
      '  Copy-Item -Path "$WpSrc\\*" -Destination $WpDst -Recurse -Force',
      '  $WpExe = Join-Path $WpDst "WinPulse.exe"',
      '  $WpIco = Join-Path $WpDst "Assets\\WinPulse.ico"',
      '  if (-not (Test-Path -LiteralPath $WpIco)) { $WpIco = $WpExe }',
      '  $wsh = New-Object -ComObject WScript.Shell',
      '  $smLnk = $wsh.CreateShortcut("$env:ALLUSERSPROFILE\\Microsoft\\Windows\\Start Menu\\Programs\\WinPulse.lnk")',
      '  $smLnk.TargetPath = $WpExe; $smLnk.WorkingDirectory = $WpDst; $smLnk.IconLocation = "$WpIco,0"',
      '  $smLnk.Description = "WinPulse - App Updater, Cleaner & Diagnostics"; $smLnk.Save()',
      ...(winPulse.desktopShortcut !== false ? [
        '  $dtLnk = $wsh.CreateShortcut((Join-Path ([Environment]::GetFolderPath("Desktop")) "WinPulse.lnk"))',
        '  $dtLnk.TargetPath = $WpExe; $dtLnk.WorkingDirectory = $WpDst; $dtLnk.IconLocation = "$WpIco,0"',
        '  $dtLnk.Description = "WinPulse - App Updater, Cleaner & Diagnostics"; $dtLnk.Save()'
      ] : []),
      '  # Register WinPulse in Installed Apps',
      '  $unKey = "HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\WinPulse"',
      '  New-Item -Path $unKey -Force | Out-Null',
      '  Set-ItemProperty -Path $unKey -Name DisplayName -Value "WinPulse"',
      '  Set-ItemProperty -Path $unKey -Name DisplayVersion -Value "1.0.0"',
      '  Set-ItemProperty -Path $unKey -Name Publisher -Value "WinForge / Custom"',
      '  Set-ItemProperty -Path $unKey -Name InstallLocation -Value $WpDst',
      '  Set-ItemProperty -Path $unKey -Name DisplayIcon -Value $WpIco',
      '  Set-ItemProperty -Path $unKey -Name NoModify -Value 1 -Type DWord',
      ...(winPulse.enableWeeklyNotify !== false ? [
        '  Write-Host "  Registering WinPulse weekly notification task (WinPulseWeeklyCheck)..."',
        '  & schtasks.exe /Create /TN "WinPulseWeeklyCheck" /TR "`"$WpExe`" --notify" /SC WEEKLY /D SUN /ST 12:00 /F 2>&1 | Out-Null'
      ] : []),
      '  Write-Host "  WinPulse installed cleanly to $WpDst!"',
      '}',
      ''
    );
  }

  // Optional Weekly Auto-Update Scheduled Task
  if (autoUpdate.scheduleWeeklyUpdate) {
    lines.push(
      'Write-Host "[UPDATE] Registering weekly automatic app updater task..."',
      '$UpdScriptPath = "C:\\WinForge\\Scripts\\Weekly-App-Update.ps1"',
      'Set-Content -LiteralPath $UpdScriptPath -Value "if(Get-Command scoop -EA SilentlyContinue){scoop update; scoop update *; scoop cleanup *}; if(Get-Command winget -EA SilentlyContinue){winget upgrade --all --silent --accept-package-agreements --accept-source-agreements}" -Encoding UTF8',
      '$act = New-ScheduledTaskAction -Execute "powershell.exe" -Argument "-NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File `"$UpdScriptPath`""',
      '$trg = New-ScheduledTaskTrigger -Weekly -DaysOfWeek Sunday -At 11:00AM',
      'Register-ScheduledTask -TaskName "WinForge-Weekly-App-Update" -Action $act -Trigger $trg -RunLevel Limited -Force -ErrorAction SilentlyContinue | Out-Null',
      ''
    );
  }

  // === ADVANCED DEBLOAT RUNTIME TASKS (Telemetry Scheduled Tasks, Context Menu, Gallery, Non-Gaming Xbox, Edge Uninstall) ===
  if (debloat.disableTelemetryTasks) {
    lines.push(
      'Write-Host "[DEBLOAT] Disabling Microsoft Telemetry & CEIP Scheduled Tasks (CompatTelRunner)..."',
      '$TelTasks = @(',
      '  "\\Microsoft\\Windows\\Application Experience\\Microsoft Compatibility Appraiser",',
      '  "\\Microsoft\\Windows\\Application Experience\\ProgramDataUpdater",',
      '  "\\Microsoft\\Windows\\Application Experience\\StartupAppTask",',
      '  "\\Microsoft\\Windows\\Customer Experience Improvement Program\\Consolidator",',
      '  "\\Microsoft\\Windows\\Customer Experience Improvement Program\\UsbCeip",',
      '  "\\Microsoft\\Windows\\Feedback\\Siuf\\DmClient",',
      '  "\\Microsoft\\Windows\\Feedback\\Siuf\\DmClientOnScenarioDownload",',
      '  "\\Microsoft\\Windows\\DiskDiagnostic\\Microsoft-Windows-DiskDiagnosticDataCollector",',
      '  "\\Microsoft\\Windows\\Maps\\MapsToastTask",',
      '  "\\Microsoft\\Windows\\Maps\\MapsUpdateTask"',
      ')',
      'foreach ($tn in $TelTasks) { schtasks.exe /Change /TN $tn /Disable 2>$null | Out-Null }',
      ''
    );
  }

  if (debloat.cleanWin11AiUi) {
    lines.push(
      'Write-Host "[DEBLOAT] Removing Explorer Gallery & CrossDevice bloat..."',
      'Remove-Item -Path "HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Explorer\\Desktop\\NameSpace\\{e88865ea-0e1c-4e20-9aa6-edcd0212c87c}" -Recurse -Force -ErrorAction SilentlyContinue',
      'Get-AppxPackage -AllUsers "*WindowsBackup*" -ErrorAction SilentlyContinue | Remove-AppxPackage -AllUsers -ErrorAction SilentlyContinue',
      ''
    );
  }

  if (debloat.cleanContextMenu) {
    lines.push(
      'Write-Host "[DEBLOAT] Cleaning bloated right-click Context Menu items (Share, Cast, Clipchamp, Give Access, Library)..."',
      '$CtxBlock = "HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Shell Extensions\\Blocked"',
      'New-Item -Path $CtxBlock -Force | Out-Null',
      'foreach ($clsid in @(',
      '  "{e2bf9676-5f8f-435c-97eb-11607a5bedf7}",',
      '  "{7AD84985-87B4-4a16-BE58-8B72A5B390F7}",',
      '  "{f81e9010-6ea4-11ce-a7ff-00aa003ca9f6}",',
      '  "{3dad6c5d-2167-4cae-9914-f99e41c12cfa}",',
      '  "{8AB635F8-9A67-4698-AB99-784AD929F3B4}",',
      '  "{CB3B0003-8088-4EDE-8769-8B354AB2FF8C}"',
      ')) {',
      '  Set-ItemProperty -Path $CtxBlock -Name $clsid -Value "" -Force -ErrorAction SilentlyContinue',
      '}',
      ''
    );
  }

  if (debloat.disableXboxNonGaming) {
    lines.push(
      'if (-not $HasDedicatedGpu) {',
      '  Write-Host "[DEBLOAT] No Dedicated Gaming GPU detected -> Disabling Xbox background services..."',
      '  foreach ($xsvc in @("XblAuthManager","XblGameSave","XboxNetApiSvc","XboxGipSvc")) {',
      '    Stop-Service $xsvc -Force -ErrorAction SilentlyContinue',
      '    Set-Service $xsvc -StartupType Disabled -ErrorAction SilentlyContinue',
      '  }',
      '} else {',
      '  Write-Host "[DEBLOAT] Dedicated Gaming GPU detected -> Keeping Xbox services intact."',
      '}',
      ''
    );
  }

  if (debloat.removeEdgeBrowser) {
    lines.push(
      'Write-Host "[DEBLOAT] Ensuring Microsoft Edge Browser is uninstalled (keeping WebView2 Runtime intact)..."',
      'try {',
      '  New-Item -Path "HKLM:\\SOFTWARE\\WOW6432Node\\Microsoft\\EdgeUpdateDev" -Force -ErrorAction SilentlyContinue | Out-Null',
      '  Set-ItemProperty -Path "HKLM:\\SOFTWARE\\WOW6432Node\\Microsoft\\EdgeUpdateDev" -Name AllowUninstall -Value 1 -Type DWord -Force -ErrorAction SilentlyContinue',
      '  Remove-ItemProperty -Path "HKLM:\\SOFTWARE\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\Microsoft Edge" -Name NoRemove -Force -ErrorAction SilentlyContinue',
      '  $edgeSetup = Get-ChildItem -Path "${env:ProgramFiles(x86)}\\Microsoft\\Edge\\Application\\*\\Installer\\setup.exe" -ErrorAction SilentlyContinue | Select-Object -First 1',
      '  if ($edgeSetup) {',
      '    Start-Process -FilePath $edgeSetup.FullName -ArgumentList "--uninstall --msedge --channel=stable --system-level --verbose-logging --force-uninstall" -Wait -WindowStyle Hidden',
      '    Write-Host "  Microsoft Edge Browser removed cleanly (WebView2 untouched)."',
      '  }',
      '  foreach ($lnk in @(',
      '    (Join-Path ([Environment]::GetFolderPath("Desktop")) "Microsoft Edge.lnk"),',
      '    "C:\\Users\\Public\\Desktop\\Microsoft Edge.lnk",',
      '    "C:\\ProgramData\\Microsoft\\Windows\\Start Menu\\Programs\\Microsoft Edge.lnk"',
      '  )) { if (Test-Path -LiteralPath $lnk) { Remove-Item -LiteralPath $lnk -Force -ErrorAction SilentlyContinue } }',
      '} catch { Write-Host "  Note: Edge uninstall skipped: $_" }',
      ''
    );
  }

  // Custom Wallpaper
  if (wallpaper) {
    const wallFile = escapePsSingle(path.basename(wallpaper));
    lines.push(
      'Write-Host "[UI] Applying custom desktop wallpaper..."',
      `$WallPath = "C:\\WinForge\\Wallpaper\\${wallFile}"`,
      'if (Test-Path $WallPath) {',
      '  Set-ItemProperty -Path "HKCU:\\Control Panel\\Desktop" -Name Wallpaper -Value $WallPath',
      '  Add-Type -TypeDefinition @"',
      'using System.Runtime.InteropServices;',
      'public class WinForgeWallpaper {',
      '  [DllImport("user32.dll", CharSet = CharSet.Auto)]',
      '  public static extern int SystemParametersInfo(int uAction, int uParam, string lpvParam, int fuWinIni);',
      '}',
      '"@',
      '  [WinForgeWallpaper]::SystemParametersInfo(20, 0, $WallPath, 3) | Out-Null',
      '}',
      ''
    );
  }

  // Custom User PowerShell script
  if (config.customScripts?.firstLogon && config.customScripts.firstLogon.trim()) {
    lines.push(
      'Write-Host "[CUSTOM] Running user FirstLogon PowerShell script..."',
      config.customScripts.firstLogon.trim(),
      ''
    );
  }

  // Optional cleanup of installers
  if (cleanup) {
    lines.push(
      'Write-Host "[CLEANUP] Cleaning temporary installers..."',
      'Remove-Item -Path "C:\\WinForge\\Installers" -Recurse -Force -ErrorAction SilentlyContinue',
      'Remove-Item -Path "C:\\WinForge\\Office" -Recurse -Force -ErrorAction SilentlyContinue',
      'Remove-Item -Path "C:\\WinForge\\ScoopCache" -Recurse -Force -ErrorAction SilentlyContinue',
      'Remove-Item -Path "C:\\WinForge\\GitHubApps" -Recurse -Force -ErrorAction SilentlyContinue',
      'Remove-Item -Path "C:\\WinForge\\Licenses" -Recurse -Force -ErrorAction SilentlyContinue',
      'Remove-Item -Path "C:\\WinForge\\WinPulse" -Recurse -Force -ErrorAction SilentlyContinue',
      ''
    );
  }

  // Re-apply key user UI tweaks at FirstLogon (Windows 11 24H2/25H2/26H2 resets theme/search during initial profile creation)
  const uiTweaks = config.tweaks || {};
  const uiTb = config.taskbar || {};
  const uiLines = [];
  if (uiTweaks.darkMode) {
    uiLines.push(
      'New-Item -Path "HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Themes\\Personalize" -Force | Out-Null',
      'Set-ItemProperty -Path "HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Themes\\Personalize" -Name AppsUseLightTheme -Value 0 -Type DWord -Force',
      'Set-ItemProperty -Path "HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Themes\\Personalize" -Name SystemUsesLightTheme -Value 0 -Type DWord -Force'
    );
  }
  if (uiTb.searchMode !== undefined && uiTb.searchMode !== 'default' && !lowRam.replaceSearchWithEverything) {
    const smMap = { hidden: 0, icon: 1, box: 2, iconLabel: 3 };
    const smVal = smMap[uiTb.searchMode] ?? 1;
    uiLines.push(
      'New-Item -Path "HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Search" -Force | Out-Null',
      `Set-ItemProperty -Path "HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Search" -Name SearchboxTaskbarMode -Value ${smVal} -Type DWord -Force`
    );
  }
  if (uiTb.alignLeft) {
    uiLines.push('Set-ItemProperty -Path "HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\Advanced" -Name TaskbarAl -Value 0 -Type DWord -Force');
  }
  if (uiTb.hideTaskView) {
    uiLines.push('Set-ItemProperty -Path "HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\Advanced" -Name ShowTaskViewButton -Value 0 -Type DWord -Force');
  }
  if (uiTb.hideWidgets || debloat.disableWidgets) {
    uiLines.push('Set-ItemProperty -Path "HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\Advanced" -Name TaskbarDa -Value 0 -Type DWord -Force');
  }
  if (uiTb.hideChat) {
    uiLines.push('Set-ItemProperty -Path "HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\Advanced" -Name TaskbarMn -Value 0 -Type DWord -Force');
  }
  if (uiTweaks.showFileExtensions) {
    uiLines.push('Set-ItemProperty -Path "HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\Advanced" -Name HideFileExt -Value 0 -Type DWord -Force');
  }
  if (uiTweaks.openExplorerToThisPc) {
    uiLines.push('Set-ItemProperty -Path "HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\Advanced" -Name LaunchTo -Value 1 -Type DWord -Force');
  }
  if (uiLines.length > 0) {
    lines.push('Write-Host "[UI] Enforcing Theme, Taskbar & Explorer tweaks for Windows 11..."', ...uiLines, '');
  }

  lines.push(
    'Write-Host "[UI] Refreshing Explorer shell..."',
    'Stop-Process -Name explorer -Force -ErrorAction SilentlyContinue',
    'Start-Sleep -Seconds 2',
    'Write-Host "[WINSO] FirstLogon completed at $(Get-Date)"',
    'try {',
    '  Add-Type -AssemblyName System.Windows.Forms -ErrorAction SilentlyContinue',
    '  $ni = New-Object System.Windows.Forms.NotifyIcon',
    '  $ni.Icon = [System.Drawing.SystemIcons]::Information',
    '  $ni.Visible = $true',
    '  $ni.ShowBalloonTip(8000, "WINSO Builder - Setup Complete!", "All apps, settings and updates are ready.", [System.Windows.Forms.ToolTipIcon]::Info)',
    '  Start-Sleep -Seconds 5',
    '  $ni.Dispose()',
    '} catch {}',
    'Stop-Transcript',
    ''
  );

  return lines.join('\r\n');
}

export function generateBuildScriptPs1(config, paths) {
  const iso = config.iso || {};
  const debloat = config.debloat || {};
  const features = config.features || {};
  const drivers = config.drivers || [];
  const updates = config.updates || [];
  const installers = (config.installers || []).filter((i) => i && i.path);
  const extraCopies = (config.extraCopies || []).filter((c) => c && c.source);
  const customRegFiles = (config.customRegFiles || []).filter(Boolean);
  const office = config.office || {};
  const smart = paths.smartProfiles;
  const scoopCfg = config.scoop || {};
  const rawScoopApps = [
    ...(Array.isArray(scoopCfg.apps) ? scoopCfg.apps : []),
    ...(Array.isArray(smart?.lowProfileData?.scoop?.apps) ? smart.lowProfileData.scoop.apps : []),
    ...(Array.isArray(smart?.highProfileData?.scoop?.apps) ? smart.highProfileData.scoop.apps : [])
  ].filter((a) => a && a.name);
  const scoopAppsMap = new Map();
  for (const a of rawScoopApps) scoopAppsMap.set(a.name.toLowerCase(), a);
  const scoopApps = [...scoopAppsMap.values()];

  const ghCfg = config.githubApps || {};
  const rawGhApps = [
    ...(Array.isArray(ghCfg.apps) ? ghCfg.apps : []),
    ...(Array.isArray(smart?.lowProfileData?.githubApps?.apps) ? smart.lowProfileData.githubApps.apps : []),
    ...(Array.isArray(smart?.highProfileData?.githubApps?.apps) ? smart.highProfileData.githubApps.apps : [])
  ].filter((a) => a && (a.repo || a.assetUrl));
  const ghAppsMap = new Map();
  for (const g of rawGhApps) ghAppsMap.set((g.repo || g.name).toLowerCase(), g);
  const ghApps = [...ghAppsMap.values()];

  const winrar = config.winrar || {};
  const klite = config.klite || {};
  const lowRam = smart?.enabled && smart?.lowProfileData?.lowRam
    ? { ...(config.lowRam || {}), ...smart.lowProfileData.lowRam }
    : (config.lowRam || {});
  const wifi = config.wifi || {};
  const winPulse = config.winPulse || {};
  const vRepo = config.ventoyRepo || {};
  const skipIsoAppBundle = Boolean(vRepo.enabled && vRepo.keepIsoLight);

  const winAct = config.activation?.windows || {};

  const sourceIso = escapePsSingle(iso.sourcePath || '');
  const outputIso = escapePsSingle(iso.outputPath || '');
  const workDir = escapePsSingle(resolveBuildTempDir(paths.workDir));
  const stagingDir = escapePsSingle(paths.stagingDir);
  const oscdimgPath = escapePsSingle(paths.oscdimgPath);
  const scoopCacheDir = escapePsSingle(paths.scoopCacheDir || '');
  const githubCacheDir = escapePsSingle(paths.githubCacheDir || '');
  const volumeLabel = sanitizeLabel(iso.volumeLabel || 'WINFORGE_CUSTOM');
  const editionIndex = Number(iso.editionIndex) || 1;
  const keepSingle = iso.keepSingleIndex !== false;
  const compression = iso.compression || 'max'; // max, fast, recovery (esd)
  const skipBootPrompt = iso.skipBootPrompt !== false;
  const cleanWorkDir = iso.cleanWorkDir !== false;

  const appxRemoveList = [...new Set([
    ...(Array.isArray(debloat.appxPackages) ? debloat.appxPackages : []),
    ...(Array.isArray(debloat.customAppxPatterns) ? debloat.customAppxPatterns : []),
    ...(debloat.cleanWin11AiUi ? ['MicrosoftWindows.CrossDevice', 'Microsoft.StartExperiencesApp'] : []),
    ...(debloat.disableWidgets ? ['Microsoft.WidgetsPlatformRuntime'] : []),
    ...(debloat.removeEdgeBrowser ? ['Microsoft.MicrosoftEdge.Stable'] : [])
  ].filter(Boolean))];

  const capRemoveList = Array.isArray(debloat.capabilities) ? debloat.capabilities.filter(Boolean) : [];
  const featEnableList = Array.isArray(features.enable) ? features.enable.filter(Boolean) : [];

  return `#Requires -RunAsAdministrator
<#
  WinForge Studio - Automated Windows 10/11 Custom ISO Builder
  Generated automatically by WinForge Studio
#>
$ErrorActionPreference = "Stop"

$SourceIso   = '${sourceIso}'
$OutputIso   = '${outputIso}'
$WorkDir     = '${workDir}'
$StagingDir  = '${stagingDir}'
$OscdimgExe  = '${oscdimgPath}'
$VolumeLabel = '${volumeLabel}'
$EditionIdx  = ${editionIndex}
$KeepSingle  = $${keepSingle ? 'true' : 'false'}
$Compression = '${compression}'
$SkipPrompt  = $${skipBootPrompt ? 'true' : 'false'}
$CleanWork   = $${cleanWorkDir ? 'true' : 'false'}

$IsoExtract  = Join-Path $WorkDir "ISO"
$MountDir    = Join-Path $WorkDir "Mount"
$BootMount   = Join-Path $WorkDir "BootMount"
$MountedIso  = $null
$WimMounted  = $false
$BootMounted = $false
$HivesLoaded = @()

function Write-Step([int]$Num, [int]$Total, [string]$Msg) {
  Write-Host ""
  Write-Host "[STEP $Num/$Total] $Msg" -ForegroundColor Cyan
}

function Invoke-Dism([string[]]$DismArgs) {
  Write-Host "  > dism.exe $($DismArgs -join ' ')" -ForegroundColor DarkGray
  & dism.exe @DismArgs
  if ($LASTEXITCODE -ne 0) {
    throw "DISM failed with exit code $LASTEXITCODE (args: $($DismArgs -join ' '))"
  }
}

function Import-OfflineReg([string]$RegFile, [string]$Label) {
  if (-not (Test-Path -LiteralPath $RegFile)) { return }
  Write-Host "  Importing $Label..."
  $prevEap = $ErrorActionPreference
  $ErrorActionPreference = "Continue"
  try {
    $out = & reg.exe import $RegFile 2>&1
    if ($LASTEXITCODE -ne 0) {
      Write-Host "  Note: $Label imported with some skipped/protected keys (non-fatal): $out" -ForegroundColor DarkYellow
    } else {
      Write-Host "  $Label applied cleanly." -ForegroundColor Green
    }
  } finally {
    $ErrorActionPreference = $prevEap
  }
}

function Unload-OfflineHives {
  if ($HivesLoaded.Count -eq 0) { return }
  $prevEap = $ErrorActionPreference
  $ErrorActionPreference = "Continue"
  try {
    [gc]::Collect()
    [gc]::WaitForPendingFinalizers()
    Start-Sleep -Seconds 2
    foreach ($hive in $HivesLoaded) {
      for ($attempt = 1; $attempt -le 5; $attempt++) {
        & reg.exe unload $hive 2>$null | Out-Null
        if ($LASTEXITCODE -eq 0) { break }
        [gc]::Collect()
        Start-Sleep -Seconds 2
      }
    }
  } finally {
    $ErrorActionPreference = $prevEap
  }
  $script:HivesLoaded = @()
}

try {
  Write-Step 1 12 "Validating environment and paths..."
  if (-not (Test-Path -LiteralPath $SourceIso)) { throw "Source ISO not found: $SourceIso" }
  if (-not (Test-Path -LiteralPath $OscdimgExe)) { throw "oscdimg.exe not found: $OscdimgExe (Install Windows ADK Deployment Tools)" }
  $outParent = Split-Path -Path $OutputIso -Parent
  if ($outParent -and -not (Test-Path -LiteralPath $outParent)) {
    New-Item -ItemType Directory -Path $outParent -Force | Out-Null
  }

  # The work directory is deleted below, so none of the real inputs/outputs may live inside it
  $sep = [string][IO.Path]::DirectorySeparatorChar
  $workPrefix = [IO.Path]::GetFullPath($WorkDir).TrimEnd($sep) + $sep
  foreach ($keep in @($SourceIso, $OutputIso, $StagingDir)) {
    if ([IO.Path]::GetFullPath($keep).StartsWith($workPrefix, [StringComparison]::OrdinalIgnoreCase)) {
      throw "'$keep' is inside the temporary folder $WorkDir, which is erased on every build. Move it or choose another location."
    }
  }

  # Reset work directories cleanly
  if (Test-Path -LiteralPath $WorkDir) {
    Remove-Item -LiteralPath $WorkDir -Recurse -Force
  }
  New-Item -ItemType Directory -Path $IsoExtract, $MountDir -Force | Out-Null

  Write-Step 2 12 "Mounting source ISO and extracting contents..."
  $MountedIso = Mount-DiskImage -ImagePath $SourceIso -PassThru
  Start-Sleep -Seconds 1
  $driveLetter = ($MountedIso | Get-Volume).DriveLetter
  if (-not $driveLetter) { throw "Failed to get drive letter for mounted ISO." }
  $srcRoot = "$($driveLetter):\\"
  Write-Host "  Mounted at $srcRoot -> copying to $IsoExtract (robocopy)..."
  & robocopy.exe $srcRoot $IsoExtract /E /R:2 /W:2 /NP /NDL /NFL | Out-Null
  if ($LASTEXITCODE -ge 8) { throw "Robocopy failed with exit code $LASTEXITCODE" }

  Dismount-DiskImage -ImagePath $SourceIso | Out-Null
  $MountedIso = $null

  # Remove Read-Only attribute from copied ISO files
  Get-ChildItem -Path $IsoExtract -Recurse -Force | ForEach-Object {
    if ($_.Attributes -band [IO.FileAttributes]::ReadOnly) {
      $_.Attributes = $_.Attributes -bxor [IO.FileAttributes]::ReadOnly
    }
  }

  Write-Step 3 12 "Preparing install.wim image..."
  $wimPath = Join-Path $IsoExtract "sources\\install.wim"
  $esdPath = Join-Path $IsoExtract "sources\\install.esd"
  $mountIndex = $EditionIdx

  if ((Test-Path -LiteralPath $esdPath) -and -not (Test-Path -LiteralPath $wimPath)) {
    if ($KeepSingle) {
      Write-Host "  Detected install.esd -> exporting index $EditionIdx to install.wim..."
      Invoke-Dism @("/Export-Image", "/SourceImageFile:$esdPath", "/SourceIndex:$EditionIdx", "/DestinationImageFile:$wimPath", "/Compress:max", "/CheckIntegrity")
      $mountIndex = 1
    } else {
      Write-Host "  Detected install.esd -> exporting all editions to install.wim..."
      foreach ($img in @(Get-WindowsImage -ImagePath $esdPath)) {
        Invoke-Dism @("/Export-Image", "/SourceImageFile:$esdPath", "/SourceIndex:$($img.ImageIndex)", "/DestinationImageFile:$wimPath", "/Compress:max", "/CheckIntegrity")
      }
    }
    Remove-Item -LiteralPath $esdPath -Force
  } elseif (Test-Path -LiteralPath $wimPath) {
    if ($KeepSingle) {
      Write-Host "  Exporting single selected edition (index $EditionIdx) to shrink ISO..."
      $tempWim = Join-Path $WorkDir "install_single.wim"
      Invoke-Dism @("/Export-Image", "/SourceImageFile:$wimPath", "/SourceIndex:$EditionIdx", "/DestinationImageFile:$tempWim", "/Compress:max", "/CheckIntegrity")
      Move-Item -LiteralPath $tempWim -Destination $wimPath -Force
      $mountIndex = 1
    }
  } else {
    throw "Neither sources\\install.wim nor sources\\install.esd found in ISO!"
  }

  Write-Step 4 12 "Mounting Windows image (index $mountIndex)..."
  Invoke-Dism @("/Mount-Wim", "/WimFile:$wimPath", "/Index:$mountIndex", "/MountDir:$MountDir")
  $WimMounted = $true

  Write-Step 5 12 "Removing selected bloatware & provisioned Appx packages..."
  $AppxPatterns = @(
${appxRemoveList.map((a) => `    '${escapePsSingle(a)}'`).join(',\r\n')}
  )
  if ($AppxPatterns.Count -gt 0) {
    $provisioned = Get-AppxProvisionedPackage -Path $MountDir
    foreach ($pkg in $provisioned) {
      $matched = $false
      foreach ($pat in $AppxPatterns) {
        if ($pkg.DisplayName -like "*$pat*" -or $pkg.PackageName -like "*$pat*") {
          $matched = $true; break
        }
      }
      if ($matched) {
        Write-Host "  Removing Appx: $($pkg.DisplayName)" -ForegroundColor Yellow
        try {
          Remove-AppxProvisionedPackage -Path $MountDir -PackageName $pkg.PackageName -ErrorAction Stop | Out-Null
        } catch {
          Write-Host "  Warning: could not remove $($pkg.DisplayName): $_" -ForegroundColor DarkYellow
        }
      }
    }
  } else {
    Write-Host "  No Appx packages selected for removal."
  }

${debloat.removeOneDrive ? `  Write-Host "  Removing OneDriveSetup binaries from offline image..." -ForegroundColor Yellow
  foreach ($od in @("Windows\\SysWOW64\\OneDriveSetup.exe", "Windows\\System32\\OneDriveSetup.exe", "Users\\Default\\AppData\\Roaming\\Microsoft\\Windows\\Start Menu\\Programs\\OneDrive.lnk")) {
    $odFull = Join-Path $MountDir $od
    if (Test-Path -LiteralPath $odFull) {
      takeown /f $odFull /a 2>$null | Out-Null
      icacls $odFull /grant Administrators:F 2>$null | Out-Null
      Remove-Item -LiteralPath $odFull -Force -ErrorAction SilentlyContinue
    }
  }` : ''}
${debloat.removeEdgeBrowser ? `  Write-Host "  Removing Microsoft Edge default shortcuts from offline image..." -ForegroundColor Yellow
  foreach ($es in @("Users\\Public\\Desktop\\Microsoft Edge.lnk", "Users\\Default\\Desktop\\Microsoft Edge.lnk", "ProgramData\\Microsoft\\Windows\\Start Menu\\Programs\\Microsoft Edge.lnk")) {
    $esFull = Join-Path $MountDir $es
    if (Test-Path -LiteralPath $esFull) { Remove-Item -LiteralPath $esFull -Force -ErrorAction SilentlyContinue }
  }` : ''}

  Write-Step 6 12 "Configuring Windows Capabilities & Optional Features..."
  $CapsToRemove = @(
${capRemoveList.map((c) => `    '${escapePsSingle(c)}'`).join(',\r\n')}
  )
  if ($CapsToRemove.Count -gt 0) {
    $installedCaps = Get-WindowsCapability -Path $MountDir | Where-Object { $_.State -eq 'Installed' }
    foreach ($cap in $installedCaps) {
      foreach ($pat in $CapsToRemove) {
        if ($cap.Name -like "*$pat*") {
          Write-Host "  Removing Capability: $($cap.Name)" -ForegroundColor Yellow
          try {
            Remove-WindowsCapability -Path $MountDir -Name $cap.Name -ErrorAction Stop | Out-Null
          } catch {
            Write-Host "  Warning: could not remove $($cap.Name): $_" -ForegroundColor DarkYellow
          }
          break
        }
      }
    }
  }

  $FeaturesToEnable = @(
${featEnableList.map((f) => `    '${escapePsSingle(f)}'`).join(',\r\n')}
  )
${debloat.disableRecall ? `  Write-Host "  Removing Windows Recall Optional Feature offline from WIM (if present)..." -ForegroundColor Yellow
  try {
    $prevEapRc = $ErrorActionPreference; $ErrorActionPreference = "Continue"
    & dism.exe /Image:$MountDir /Disable-Feature /FeatureName:Recall /Remove 2>$null | Out-Null
    $ErrorActionPreference = $prevEapRc
  } catch {}` : ''}
  foreach ($feat in $FeaturesToEnable) {
    Write-Host "  Enabling Feature: $feat" -ForegroundColor Green
    $dismFeatArgs = @("/Image:$MountDir", "/Enable-Feature", "/FeatureName:$feat", "/All", "/LimitAccess")
    if ($feat -eq "NetFx3") {
      $sxsPath = Join-Path $IsoExtract "sources\\sxs"
      if (Test-Path -LiteralPath $sxsPath) {
        $dismFeatArgs += "/Source:$sxsPath"
      }
    }
    try { Invoke-Dism $dismFeatArgs } catch { Write-Host "  Warning enabling $($feat): $_" -ForegroundColor DarkYellow }
  }

  Write-Step 7 12 "Injecting offline Drivers & Updates..."
  $DriverFolders = @(
${drivers.map((d) => `    @{ Path = '${escapePsSingle(d.path)}'; IncludeBoot = $${d.includeBoot ? 'true' : 'false'} }`).join(',\r\n')}
  )
  foreach ($drv in $DriverFolders) {
    if (Test-Path -LiteralPath $drv.Path) {
      Write-Host "  Adding drivers from: $($drv.Path)" -ForegroundColor Green
      Invoke-Dism @("/Image:$MountDir", "/Add-Driver", "/Driver:$($drv.Path)", "/Recurse", "/ForceUnsigned")
    }
  }

  $UpdateFiles = @(
${updates.map((u) => `    '${escapePsSingle(u)}'`).join(',\r\n')}
  )
  foreach ($upd in $UpdateFiles) {
    if (Test-Path -LiteralPath $upd) {
      Write-Host "  Adding update package: $upd" -ForegroundColor Green
      Invoke-Dism @("/Image:$MountDir", "/Add-Package", "/PackagePath:$upd")
    }
  }

  Write-Step 8 12 "Applying Default App Associations & Taskbar Layout..."
  $DefAssocXml = Join-Path $StagingDir "DefaultAssociations.xml"
  if ((Test-Path -LiteralPath $DefAssocXml) -and ((Get-Item $DefAssocXml).Length -gt 20)) {
    Write-Host "  Importing DefaultAssociations.xml..." -ForegroundColor Green
    Invoke-Dism @("/Image:$MountDir", "/Import-DefaultAppAssociations:$DefAssocXml")
  }

  $LayoutXml = Join-Path $StagingDir "LayoutModification.xml"
  if ((Test-Path -LiteralPath $LayoutXml) -and ((Get-Item $LayoutXml).Length -gt 20)) {
    $shellDir = Join-Path $MountDir "Users\\Default\\AppData\\Local\\Microsoft\\Windows\\Shell"
    New-Item -ItemType Directory -Path $shellDir -Force | Out-Null
    Copy-Item -LiteralPath $LayoutXml -Destination (Join-Path $shellDir "LayoutModification.xml") -Force
    Write-Host "  Installed LayoutModification.xml to Default User profile." -ForegroundColor Green
  }
${(debloat.disableStartAds || debloat.cleanWin11AiUi) && !config.taskbar?.start2BinPath ? `  $defShellDir = Join-Path $MountDir "Users\\Default\\AppData\\Local\\Microsoft\\Windows\\Shell"
  New-Item -ItemType Directory -Path $defShellDir -Force | Out-Null
  [IO.File]::WriteAllText((Join-Path $defShellDir "LayoutModification.json"), '{"pinnedList":[]}', (New-Object Text.UTF8Encoding($false)))
  Write-Host "  Installed clean empty LayoutModification.json (removes Start Menu bloat stubs on Home & Pro)." -ForegroundColor Green` : ''}

${config.taskbar?.start2BinPath ? `  $Start2Bin = '${escapePsSingle(config.taskbar.start2BinPath)}'
  if (Test-Path -LiteralPath $Start2Bin) {
    $pkgDir = Join-Path $MountDir "Users\\Default\\AppData\\Local\\Packages\\Microsoft.Windows.StartMenuExperienceHost_cw5n1h2txyewy\\LocalState"
    New-Item -ItemType Directory -Path $pkgDir -Force | Out-Null
    Copy-Item -LiteralPath $Start2Bin -Destination (Join-Path $pkgDir "start2.bin") -Force
    Write-Host "  Installed custom start2.bin Start Menu layout." -ForegroundColor Green
  }` : ''}

  # Redundancy: place the first-boot scripts directly INSIDE the Windows image (independent of the $OEM$ folder)
  $imgWinForgeScripts = Join-Path $MountDir "WinForge\\Scripts"
  $imgSetupScripts    = Join-Path $MountDir "Windows\\Setup\\Scripts"
  New-Item -ItemType Directory -Path $imgWinForgeScripts, $imgSetupScripts -Force | Out-Null
  Copy-Item -LiteralPath (Join-Path $StagingDir "FirstLogon.ps1") -Destination (Join-Path $imgWinForgeScripts "FirstLogon.ps1") -Force
  Copy-Item -LiteralPath (Join-Path $StagingDir "SetupComplete.cmd") -Destination (Join-Path $imgSetupScripts "SetupComplete.cmd") -Force
  Write-Host "  Embedded FirstLogon.ps1 + SetupComplete.cmd inside the image." -ForegroundColor Green

  Write-Step 9 12 "Applying offline Registry tweaks (Default User, SOFTWARE, SYSTEM)..."
  $ntUserDat = Join-Path $MountDir "Users\\Default\\NTUSER.DAT"
  $softHive  = Join-Path $MountDir "Windows\\System32\\config\\SOFTWARE"
  $sysHive   = Join-Path $MountDir "Windows\\System32\\config\\SYSTEM"

  & reg.exe load "HKLM\\WIM_DEFAULT" $ntUserDat | Out-Null; $HivesLoaded += "HKLM\\WIM_DEFAULT"
  & reg.exe load "HKLM\\WIM_SOFTWARE" $softHive | Out-Null; $HivesLoaded += "HKLM\\WIM_SOFTWARE"
  & reg.exe load "HKLM\\WIM_SYSTEM" $sysHive | Out-Null; $HivesLoaded += "HKLM\\WIM_SYSTEM"

  $defReg = Join-Path $StagingDir "OfflineDefaultUser.reg"
  $machReg = Join-Path $StagingDir "OfflineMachine.reg"
  Import-OfflineReg $defReg "OfflineDefaultUser.reg"
  Import-OfflineReg $machReg "OfflineMachine.reg"

${debloat.removeOneDrive ? `  $prevEapOd = $ErrorActionPreference; $ErrorActionPreference = "Continue"
  & reg.exe delete "HKLM\\WIM_DEFAULT\\Software\\Microsoft\\Windows\\CurrentVersion\\Run" /v OneDriveSetup /f 2>$null | Out-Null
  $ErrorActionPreference = $prevEapOd` : ''}
${debloat.cleanWin11AiUi ? `  Write-Host "  Removing Explorer Gallery namespace offline from WIM SOFTWARE hive..." -ForegroundColor Yellow
  $prevEapGal = $ErrorActionPreference; $ErrorActionPreference = "Continue"
  & reg.exe delete "HKLM\\WIM_SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Explorer\\Desktop\\NameSpace\\{e88865ea-0e1c-4e20-9aa6-edcd0212c87c}" /f 2>$null | Out-Null
  $ErrorActionPreference = $prevEapGal` : ''}

  $CustomRegs = @(
${customRegFiles.map((r) => `    '${escapePsSingle(r)}'`).join(',\r\n')}
  )
  foreach ($creg in $CustomRegs) {
    if (Test-Path -LiteralPath $creg) {
      $content = Get-Content -LiteralPath $creg -Raw
      $remapped = $content -replace 'HKEY_CURRENT_USER\\\\', 'HKEY_LOCAL_MACHINE\\WIM_DEFAULT\\'
      $remapped = $remapped -replace 'HKEY_LOCAL_MACHINE\\\\SOFTWARE\\\\', 'HKEY_LOCAL_MACHINE\\WIM_SOFTWARE\\'
      $remapped = $remapped -replace 'HKEY_LOCAL_MACHINE\\\\SYSTEM\\\\CurrentControlSet\\\\', 'HKEY_LOCAL_MACHINE\\WIM_SYSTEM\\ControlSet001\\'
      $remapped = $remapped -replace 'HKEY_LOCAL_MACHINE\\\\SYSTEM\\\\', 'HKEY_LOCAL_MACHINE\\WIM_SYSTEM\\'
      $tmpReg = Join-Path $WorkDir ("custom_" + [IO.Path]::GetFileName($creg))
      Set-Content -LiteralPath $tmpReg -Value $remapped -Encoding Unicode
      Import-OfflineReg $tmpReg ([IO.Path]::GetFileName($creg))
    }
  }

  Unload-OfflineHives

${debloat.dismResetBase ? `  Write-Host "  Running DISM /StartComponentCleanup /ResetBase (shrinking WIM/ISO size)..." -ForegroundColor Cyan
  try {
    Invoke-Dism @("/Image:$MountDir", "/Cleanup-Image", "/StartComponentCleanup", "/ResetBase")
  } catch {
    Write-Host "  Note: Component cleanup skipped: $_" -ForegroundColor DarkYellow
  }` : ''}

  Write-Step 10 12 "Committing & unmounting install.wim..."
  Invoke-Dism @("/Unmount-Wim", "/MountDir:$MountDir", "/Commit")
  $WimMounted = $false

  # Optional Boot.wim driver injection for storage/network drivers
  $BootDrivers = $DriverFolders | Where-Object { $_.IncludeBoot }
  if ($BootDrivers.Count -gt 0) {
    $bootWim = Join-Path $IsoExtract "sources\\boot.wim"
    if (Test-Path -LiteralPath $bootWim) {
      Write-Host "  Injecting storage/boot drivers into boot.wim (index 2)..." -ForegroundColor Green
      New-Item -ItemType Directory -Path $BootMount -Force | Out-Null
      Invoke-Dism @("/Mount-Wim", "/WimFile:$bootWim", "/Index:2", "/MountDir:$BootMount")
      $BootMounted = $true
      foreach ($bd in $BootDrivers) {
        if (Test-Path -LiteralPath $bd.Path) {
          Invoke-Dism @("/Image:$BootMount", "/Add-Driver", "/Driver:$($bd.Path)", "/Recurse", "/ForceUnsigned")
        }
      }
      Invoke-Dism @("/Unmount-Wim", "/MountDir:$BootMount", "/Commit")
      $BootMounted = $false
    }
  }

  # Optional ESD compression for smallest ISO
  if ($Compression -eq "recovery") {
    Write-Host "  Compressing install.wim -> install.esd (LZMS solid compression, this takes a while)..." -ForegroundColor Cyan
    foreach ($img in @(Get-WindowsImage -ImagePath $wimPath)) {
      Invoke-Dism @("/Export-Image", "/SourceImageFile:$wimPath", "/SourceIndex:$($img.ImageIndex)", "/DestinationImageFile:$esdPath", "/Compress:recovery", "/CheckIntegrity")
    }
    Remove-Item -LiteralPath $wimPath -Force
  }

  Write-Step 11 12 'Injecting autounattend.xml, $OEM$ installers, Office, and scripts...'
  $unattendSrc = Join-Path $StagingDir "autounattend.xml"
  if (Test-Path -LiteralPath $unattendSrc) {
    Copy-Item -LiteralPath $unattendSrc -Destination (Join-Path $IsoExtract "autounattend.xml") -Force
  }

  $oemSetupScripts = Join-Path $IsoExtract 'sources\\$OEM$\\$$\\Setup\\Scripts'
  $oemWinForge     = Join-Path $IsoExtract 'sources\\$OEM$\\$1\\WinForge'
  $oemScripts      = Join-Path $oemWinForge "Scripts"
  $oemInstallers   = Join-Path $oemWinForge "Installers"
  New-Item -ItemType Directory -Path $oemSetupScripts, $oemScripts, $oemInstallers -Force | Out-Null

  Copy-Item -LiteralPath (Join-Path $StagingDir "SetupComplete.cmd") -Destination (Join-Path $oemSetupScripts "SetupComplete.cmd") -Force
  Copy-Item -LiteralPath (Join-Path $StagingDir "FirstLogon.ps1") -Destination (Join-Path $oemScripts "FirstLogon.ps1") -Force
  $oemCheck = Join-Path $IsoExtract 'sources\\$OEM$\\$1\\WinForge\\Scripts\\FirstLogon.ps1'
  if (-not (Test-Path -LiteralPath $oemCheck)) { throw "OEM folder structure is wrong (missing $oemCheck)" }
  Write-Host "  OEM folder structure verified." -ForegroundColor Green

  $InstallersList = @(
${[
  ...installers.map((i) => i.path),
  ...(klite.enabled && klite.mode === 'offline' && klite.offlineExePath ? [klite.offlineExePath] : [])
].map((p) => `    '${escapePsSingle(p)}'`).join(',\r\n')}
  )
  foreach ($inst in $InstallersList) {
    if (Test-Path -LiteralPath $inst) {
      Write-Host "  Bundling installer: $([IO.Path]::GetFileName($inst))" -ForegroundColor Green
      Copy-Item -LiteralPath $inst -Destination $oemInstallers -Force
    } else {
      Write-Host "  Warning: installer file not found: $inst" -ForegroundColor DarkYellow
    }
  }

${winPulse.enabled && winPulse.sourceDir ? `  $WpBuildSrc = '${escapePsSingle(winPulse.sourceDir)}'
  if (Test-Path -LiteralPath (Join-Path $WpBuildSrc "WinPulse.exe")) {
    $oemWp = Join-Path $oemWinForge "WinPulse"
    New-Item -ItemType Directory -Path $oemWp -Force | Out-Null
    & robocopy.exe $WpBuildSrc $oemWp /E /R:2 /W:2 /NP /NDL /NFL | Out-Null
    Write-Host "  Bundled WinPulse application from $WpBuildSrc" -ForegroundColor Green
  } else {
    Write-Host "  Warning: WinPulse.exe not found in $WpBuildSrc" -ForegroundColor DarkYellow
  }` : ''}

${winrar.keyPath && winrar.keyPath.trim() ? `  $RarKeySrc = '${escapePsSingle(winrar.keyPath.trim())}'
  if (Test-Path -LiteralPath $RarKeySrc) {
    $oemLic = Join-Path $oemWinForge "Licenses"
    New-Item -ItemType Directory -Path $oemLic -Force | Out-Null
    Copy-Item -LiteralPath $RarKeySrc -Destination (Join-Path $oemLic "rarreg.key") -Force
    Write-Host "  Bundled WinRAR rarreg.key license file." -ForegroundColor Green
  }` : ''}

${wifi.enabled && (wifi.ssid || (Array.isArray(wifi.xmlFiles) && wifi.xmlFiles.length > 0)) ? `  $oemWifi = Join-Path $oemWinForge "WiFi"
  New-Item -ItemType Directory -Path $oemWifi -Force | Out-Null
  $stagedWifi = Join-Path $StagingDir "WiFiProfile.xml"
  if ((Test-Path -LiteralPath $stagedWifi) -and ((Get-Item $stagedWifi).Length -gt 20)) {
    Copy-Item -LiteralPath $stagedWifi -Destination (Join-Path $oemWifi "WiFiProfile.xml") -Force
    Write-Host "  Bundled auto-connect Wi-Fi profile XML." -ForegroundColor Green
  }
  $ExtraWifiXmls = @(
${(Array.isArray(wifi.xmlFiles) ? wifi.xmlFiles : []).map((w) => `    '${escapePsSingle(w)}'`).join(',\r\n')}
  )
  foreach ($wx in $ExtraWifiXmls) {
    if (Test-Path -LiteralPath $wx) {
      Copy-Item -LiteralPath $wx -Destination $oemWifi -Force
      Write-Host "  Bundled exported Wi-Fi XML: $([IO.Path]::GetFileName($wx))" -ForegroundColor Green
    }
  }` : ''}

${!skipIsoAppBundle && ((ghApps.length > 0 && ghCfg.bundleOffline !== false) || (lowRam.winRustEnabled && lowRam.bundleWinRustOffline !== false)) ? `  # Bundle GitHub Releases, Craft Apps & WinRust into ISO
  $GhLocalCache = '${githubCacheDir}'
  $oemGhApps    = Join-Path $oemWinForge "GitHubApps"
  New-Item -ItemType Directory -Path $GhLocalCache, $oemGhApps -Force | Out-Null

  $GhTargets = @(
${[
  ...(ghCfg.bundleOffline !== false ? ghApps.map((a) => ({
    repo: a.repo || '',
    name: a.name || a.repo || 'app',
    assetName: a.assetName || '',
    assetUrl: a.assetUrl || ''
  })) : []),
  ...(lowRam.winRustEnabled && lowRam.bundleWinRustOffline !== false ? [{
    repo: 'HuhDept/WinRust',
    name: 'WinRust',
    assetName: 'WinRust.exe',
    assetUrl: ''
  }] : [])
].map((g) => `    @{ Repo = '${escapePsSingle(g.repo)}'; Name = '${escapePsSingle(g.name)}'; AssetName = '${escapePsSingle(g.assetName)}'; AssetUrl = '${escapePsSingle(g.assetUrl)}' }`).join(',\r\n')}
  )

  [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
  foreach ($gt in $GhTargets) {
    try {
      $safeRepo = ($gt.Repo -replace '[^a-zA-Z0-9_-]', '_')
      $dlUrl = $gt.AssetUrl
      $aName = $gt.AssetName
      if (-not $dlUrl -and $gt.Repo) {
        $rel = Invoke-RestMethod -Uri "https://api.github.com/repos/$($gt.Repo)/releases/latest" -Headers @{ "User-Agent" = "WinForgeStudio" } -TimeoutSec 20
        $asset = $rel.assets | Where-Object { $_.name -match '(windows|win64|x64|x86_64).*\\.(msi|exe|zip)$' -and $_.name -notmatch '(arm64|aarch64|asc|sig)' } | Select-Object -First 1
        if (-not $asset) { $asset = $rel.assets | Where-Object { $_.name -match '\\.(msi|exe|zip)$' -and $_.name -notmatch '(linux|macos|darwin|arm64|asc|sig)' } | Select-Object -First 1 }
        if ($asset) { $dlUrl = $asset.browser_download_url; $aName = $asset.name }
      }
      if ($dlUrl -and $aName) {
        $cacheFile = "$($safeRepo)__$($aName)"
        $localPath = Join-Path $GhLocalCache $cacheFile
        if (-not (Test-Path -LiteralPath $localPath)) {
          Write-Host "  [GitHub] Downloading $($gt.Name) ($aName)..." -ForegroundColor Cyan
          Invoke-WebRequest -Uri $dlUrl -OutFile $localPath -UseBasicParsing
        } else {
          Write-Host "  [GitHub] Using cached $($gt.Name) ($aName)" -ForegroundColor Green
        }
        Copy-Item -LiteralPath $localPath -Destination (Join-Path $oemGhApps $cacheFile) -Force
      }
    } catch {
      Write-Host "  [GitHub] Warning caching $($gt.Name): $_ (will download online at FirstLogon)" -ForegroundColor DarkYellow
    }
  }` : ''}

${!skipIsoAppBundle && scoopApps.length > 0 && scoopCfg.bundleOfflineCache !== false ? `  # Bundle pre-downloaded Scoop Offline Cache (and auto-download missing selected apps)
  $ScoopLocalCache = '${scoopCacheDir}'
  $oemScoopCache   = Join-Path $oemWinForge "ScoopCache"
  New-Item -ItemType Directory -Path $ScoopLocalCache, $oemScoopCache -Force | Out-Null

  $ScoopManifests = @(
    @{ Name = '7zip'; ManifestUrl = 'https://raw.githubusercontent.com/ScoopInstaller/Main/master/bucket/7zip.json' },
    @{ Name = 'git';  ManifestUrl = 'https://raw.githubusercontent.com/ScoopInstaller/Main/master/bucket/git.json' }${scoopApps.length ? ',\r\n' + scoopApps.map((a) => `    @{ Name = '${escapePsSingle(a.name)}'; ManifestUrl = '${escapePsSingle(a.manifestUrl || '')}' }`).join(',\r\n') : ''}
  )

  [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
  foreach ($sm in $ScoopManifests) {
    if (-not $sm.ManifestUrl) { continue }
    try {
      $m = Invoke-RestMethod -Uri $sm.ManifestUrl -TimeoutSec 20
      $ver = $m.version
      $urls = @()
      if ($m.architecture -and $m.architecture.'64bit' -and $m.architecture.'64bit'.url) {
        $urls = @($m.architecture.'64bit'.url)
      } elseif ($m.url) {
        $urls = @($m.url)
      }
      foreach ($u in $urls) {
        if ($u -notmatch '^https?://') { continue }
        $bytes = [Text.Encoding]::UTF8.GetBytes($u)
        $sha = ([BitConverter]::ToString([Security.Cryptography.SHA256]::Create().ComputeHash($bytes)) -replace '-', '').ToLower().Substring(0, 7)
        $cleanExt = [IO.Path]::GetExtension(($u -split '\\?')[0])
        $cacheFile = "$($sm.Name)#$ver#$sha$cleanExt"
        $localPath = Join-Path $ScoopLocalCache $cacheFile
        if (-not (Test-Path -LiteralPath $localPath)) {
          Write-Host "  [Scoop] Downloading $($sm.Name) v$ver..." -ForegroundColor Cyan
          Invoke-WebRequest -Uri ($u -split '#')[0] -OutFile $localPath -UseBasicParsing
        } else {
          Write-Host "  [Scoop] Using cached $($sm.Name) v$ver" -ForegroundColor Green
        }
        Copy-Item -LiteralPath $localPath -Destination (Join-Path $oemScoopCache $cacheFile) -Force
      }
    } catch {
      Write-Host "  [Scoop] Warning caching $($sm.Name): $_ (will download online at FirstLogon)" -ForegroundColor DarkYellow
    }
  }` : ''}

${office.enabled ? `  $oemOffice = Join-Path $oemWinForge "Office"
  New-Item -ItemType Directory -Path $oemOffice -Force | Out-Null
  ${office.setupFolder ? `$OfficeSrc = '${escapePsSingle(office.setupFolder)}'
  if (Test-Path -LiteralPath $OfficeSrc) {
    Write-Host "  Bundling offline Office setup folder..." -ForegroundColor Green
    & robocopy.exe $OfficeSrc $oemOffice /E /R:2 /W:2 /NP /NDL /NFL | Out-Null
  }` : ''}
  $officeXml = Join-Path $StagingDir "configuration.xml"
  if (Test-Path -LiteralPath $officeXml) {
    Copy-Item -LiteralPath $officeXml -Destination (Join-Path $oemOffice "configuration.xml") -Force
  }` : ''}

${config.tweaks?.wallpaperPath ? `  $WallSrc = '${escapePsSingle(config.tweaks.wallpaperPath)}'
  if (Test-Path -LiteralPath $WallSrc) {
    $oemWall = Join-Path $oemWinForge "Wallpaper"
    New-Item -ItemType Directory -Path $oemWall -Force | Out-Null
    Copy-Item -LiteralPath $WallSrc -Destination $oemWall -Force
    Write-Host "  Bundled custom wallpaper." -ForegroundColor Green
  }` : ''}

  $ExtraCopies = @(
${extraCopies.map((c) => `    @{ Source = '${escapePsSingle(c.source)}'; DestRel = '${escapePsSingle((c.destRel || 'WinForge\\Extras').replace(/^[\\/]+/, ''))}' }`).join(',\r\n')}
  )
  foreach ($ec in $ExtraCopies) {
    if (Test-Path -LiteralPath $ec.Source) {
      $destDir = Join-Path $IsoExtract ('sources\\$OEM$\\$1\\' + $ec.DestRel)
      New-Item -ItemType Directory -Path $destDir -Force | Out-Null
      Copy-Item -LiteralPath $ec.Source -Destination $destDir -Recurse -Force
      Write-Host "  Bundled extra item into C:\\$($ec.DestRel)" -ForegroundColor Green
    }
  }

  Write-Step 12 12 "Creating bootable BIOS + UEFI Windows ISO (oscdimg.exe)..."
  $etfsBoot = Join-Path $IsoExtract "boot\\etfsboot.com"
  $efiBoot  = if ($SkipPrompt -and (Test-Path (Join-Path $IsoExtract "efi\\microsoft\\boot\\efisys_noprompt.bin"))) {
    Join-Path $IsoExtract "efi\\microsoft\\boot\\efisys_noprompt.bin"
  } else {
    Join-Path $IsoExtract "efi\\microsoft\\boot\\efisys.bin"
  }

  $bootData = "2#p0,e,b$etfsBoot#pEF,e,b$efiBoot"
  Write-Host "  Building ISO: $OutputIso (Label: $VolumeLabel)" -ForegroundColor Cyan
  & $OscdimgExe -m -o -u2 -udfver102 "-l$VolumeLabel" "-bootdata:$bootData" $IsoExtract $OutputIso
  if ($LASTEXITCODE -ne 0) { throw "oscdimg.exe failed with exit code $LASTEXITCODE" }

  $isoInfo = Get-Item -LiteralPath $OutputIso
  $sizeGb = [Math]::Round($isoInfo.Length / 1GB, 2)
  $hash = (Get-FileHash -LiteralPath $OutputIso -Algorithm SHA256).Hash

  Write-Host ""
  Write-Host "==========================================================" -ForegroundColor Green
  Write-Host "  BUILD SUCCESSFUL!" -ForegroundColor Green
  Write-Host "  Output ISO : $OutputIso" -ForegroundColor Green
  Write-Host "  Size       : $sizeGb GB" -ForegroundColor Green
  Write-Host "  SHA-256    : $hash" -ForegroundColor Green
  Write-Host "==========================================================" -ForegroundColor Green

  if ($CleanWork) {
    Write-Host "Cleaning temporary work directory: $WorkDir..."
    Remove-Item -LiteralPath $WorkDir -Recurse -Force -ErrorAction SilentlyContinue
  }
}
catch {
  Write-Host ""
  Write-Host "[ERROR] Build failed: $_" -ForegroundColor Red
  exit 1
}
finally {
  Unload-OfflineHives
  if ($WimMounted) {
    Write-Host "Cleanup: discarding mounted install.wim..." -ForegroundColor Yellow
    & dism.exe /Unmount-Wim /MountDir:$MountDir /Discard 2>&1 | Out-Null
  }
  if ($BootMounted) {
    Write-Host "Cleanup: discarding mounted boot.wim..." -ForegroundColor Yellow
    & dism.exe /Unmount-Wim /MountDir:$BootMount /Discard 2>&1 | Out-Null
  }
  if ($MountedIso) {
    Dismount-DiskImage -ImagePath $SourceIso -ErrorAction SilentlyContinue | Out-Null
  }
}
`;
}

export function generateAllArtifacts(config, paths) {
  const { defaultUserReg, machineReg } = generateOfflineRegistryFiles(config);
  const wifi = config.wifi || {};
  const wifiXml = (wifi.enabled && wifi.ssid && wifi.ssid.trim() && (!Array.isArray(wifi.xmlFiles) || wifi.xmlFiles.length === 0 || wifi.password))
    ? generateWifiProfileXml(wifi.ssid.trim(), wifi.password || '', wifi.auth || 'WPA2PSK')
    : '';

  return {
    'autounattend.xml': generateAutounattendXml(config),
    'DefaultAssociations.xml': generateDefaultAssociationsXml(config),
    'LayoutModification.xml': generateLayoutModificationXml(config),
    'configuration.xml': generateOfficeConfigXml(config),
    'WiFiProfile.xml': wifiXml,
    'OfflineDefaultUser.reg': defaultUserReg,
    'OfflineMachine.reg': machineReg,
    'SetupComplete.cmd': generateSetupCompleteCmd(config),
    'FirstLogon.ps1': generateFirstLogonPs1(config, paths),
    'Build-Iso.ps1': generateBuildScriptPs1(config, paths)
  };
}
