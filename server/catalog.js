export const APPX_CATALOG = [
  // Microsoft Bloat & Consumer Apps
  { id: 'Microsoft.BingNews', name: 'Microsoft News (BingNews)', category: 'News & Bing', presets: ['light', 'balanced', 'aggressive'] },
  { id: 'Microsoft.BingWeather', name: 'MSN Weather', category: 'News & Bing', presets: ['light', 'balanced', 'aggressive'] },
  { id: 'Microsoft.BingSearch', name: 'Microsoft Bing Search', category: 'News & Bing', presets: ['light', 'balanced', 'aggressive'] },
  { id: 'Clipchamp.Clipchamp', name: 'Clipchamp Video Editor', category: 'Media & Creativity', presets: ['light', 'balanced', 'aggressive'] },
  { id: 'Microsoft.549981C3F5F10', name: 'Cortana', category: 'AI & Assistants', presets: ['light', 'balanced', 'aggressive'] },
  { id: 'Microsoft.Copilot', name: 'Microsoft Copilot App', category: 'AI & Assistants', presets: ['light', 'balanced', 'aggressive'] },
  { id: 'MicrosoftWindows.Client.WebExperience', name: 'Windows Web Experience Pack (Widgets)', category: 'AI & Assistants', presets: ['balanced', 'aggressive'] },
  { id: 'Microsoft.WindowsFeedbackHub', name: 'Feedback Hub', category: 'System & Help', presets: ['light', 'balanced', 'aggressive'] },
  { id: 'Microsoft.GetHelp', name: 'Get Help', category: 'System & Help', presets: ['light', 'balanced', 'aggressive'] },
  { id: 'Microsoft.Getstarted', name: 'Tips / Get Started', category: 'System & Help', presets: ['light', 'balanced', 'aggressive'] },
  { id: 'Microsoft.MicrosoftSolitaireCollection', name: 'Microsoft Solitaire Collection', category: 'Gaming & Xbox', presets: ['light', 'balanced', 'aggressive'] },
  { id: 'Microsoft.MicrosoftOfficeHub', name: 'Microsoft 365 / Office Hub', category: 'Productivity', presets: ['light', 'balanced', 'aggressive'] },
  { id: 'Microsoft.Todos', name: 'Microsoft To Do', category: 'Productivity', presets: ['balanced', 'aggressive'] },
  { id: 'Microsoft.PowerAutomateDesktop', name: 'Power Automate Desktop', category: 'Productivity', presets: ['light', 'balanced', 'aggressive'] },
  { id: 'Microsoft.Office.OneNote', name: 'OneNote for Windows 10', category: 'Productivity', presets: ['balanced', 'aggressive'] },
  { id: 'Microsoft.OutlookForWindows', name: 'Outlook (New Web App)', category: 'Communication', presets: ['balanced', 'aggressive'] },
  { id: 'microsoft.windowscommunicationsapps', name: 'Mail and Calendar (Legacy)', category: 'Communication', presets: ['balanced', 'aggressive'] },
  { id: 'MicrosoftTeams', name: 'Microsoft Teams (Personal/Chat)', category: 'Communication', presets: ['light', 'balanced', 'aggressive'] },
  { id: 'MSTeams', name: 'Microsoft Teams (New)', category: 'Communication', presets: ['balanced', 'aggressive'] },
  { id: 'Microsoft.People', name: 'Microsoft People', category: 'Communication', presets: ['light', 'balanced', 'aggressive'] },
  { id: 'Microsoft.YourPhone', name: 'Phone Link (Your Phone)', category: 'Communication', presets: ['balanced', 'aggressive'] },
  { id: 'Microsoft.SkypeApp', name: 'Skype', category: 'Communication', presets: ['light', 'balanced', 'aggressive'] },
  { id: 'Microsoft.WindowsMaps', name: 'Windows Maps', category: 'Utilities', presets: ['light', 'balanced', 'aggressive'] },
  { id: 'Microsoft.WindowsAlarms', name: 'Clock / Alarms', category: 'Utilities', presets: ['aggressive'] },
  { id: 'Microsoft.WindowsSoundRecorder', name: 'Sound Recorder', category: 'Media & Creativity', presets: ['aggressive'] },
  { id: 'Microsoft.ZuneMusic', name: 'Media Player / Groove Music', category: 'Media & Creativity', presets: ['balanced', 'aggressive'] },
  { id: 'Microsoft.ZuneVideo', name: 'Movies & TV', category: 'Media & Creativity', presets: ['light', 'balanced', 'aggressive'] },
  { id: 'Microsoft.MicrosoftStickyNotes', name: 'Sticky Notes', category: 'Productivity', presets: ['aggressive'] },
  { id: 'Microsoft.Windows.DevHome', name: 'Dev Home', category: 'Utilities', presets: ['light', 'balanced', 'aggressive'] },
  { id: 'MicrosoftCorporationII.QuickAssist', name: 'Quick Assist', category: 'System & Help', presets: ['balanced', 'aggressive'] },
  { id: 'MicrosoftCorporationII.MicrosoftFamily', name: 'Microsoft Family Safety', category: 'System & Help', presets: ['light', 'balanced', 'aggressive'] },
  { id: 'Microsoft.MixedReality.Portal', name: 'Mixed Reality Portal', category: 'Media & Creativity', presets: ['light', 'balanced', 'aggressive'] },
  { id: 'Microsoft.Microsoft3DViewer', name: '3D Viewer', category: 'Media & Creativity', presets: ['light', 'balanced', 'aggressive'] },
  { id: 'Microsoft.MSPaint', name: 'Paint 3D', category: 'Media & Creativity', presets: ['light', 'balanced', 'aggressive'] },
  { id: 'Microsoft.Wallet', name: 'Microsoft Pay / Wallet', category: 'Utilities', presets: ['light', 'balanced', 'aggressive'] },
  { id: 'Microsoft.WindowsCamera', name: 'Windows Camera', category: 'Media & Creativity', presets: [] },
  { id: 'Microsoft.Windows.Photos', name: 'Microsoft Photos', category: 'Media & Creativity', presets: [] },
  { id: 'Microsoft.ScreenSketch', name: 'Snipping Tool', category: 'Utilities', presets: [] },
  { id: 'Microsoft.WindowsCalculator', name: 'Windows Calculator', category: 'Utilities', presets: [] },
  // Xbox (unchecked in balanced for gamers, checked in aggressive)
  { id: 'Microsoft.GamingApp', name: 'Xbox App', category: 'Gaming & Xbox', presets: ['aggressive'] },
  { id: 'Microsoft.XboxApp', name: 'Xbox Console Companion', category: 'Gaming & Xbox', presets: ['balanced', 'aggressive'] },
  { id: 'Microsoft.XboxGamingOverlay', name: 'Xbox Game Bar', category: 'Gaming & Xbox', presets: ['aggressive'] },
  { id: 'Microsoft.XboxGameOverlay', name: 'Xbox Game Bar Plugin', category: 'Gaming & Xbox', presets: ['aggressive'] },
  { id: 'Microsoft.XboxSpeechToTextOverlay', name: 'Xbox Speech To Text', category: 'Gaming & Xbox', presets: ['balanced', 'aggressive'] },
  { id: 'Microsoft.Xbox.TCUI', name: 'Xbox TCUI', category: 'Gaming & Xbox', presets: ['aggressive'] },
  { id: 'Microsoft.XboxIdentityProvider', name: 'Xbox Identity Provider', category: 'Gaming & Xbox', presets: ['aggressive'] }
];

export const CAPABILITIES_REMOVE_CATALOG = [
  { id: 'App.StepsRecorder', name: 'Steps Recorder' },
  { id: 'App.Support.QuickAssist', name: 'Quick Assist Capability' },
  { id: 'Browser.InternetExplorer', name: 'Internet Explorer Mode (Legacy)' },
  { id: 'Hello.Face', name: 'Windows Hello Face' },
  { id: 'MathRecognizer', name: 'Math Recognizer' },
  { id: 'Media.WindowsMediaPlayer', name: 'Windows Media Player (Legacy)' },
  { id: 'Microsoft.Windows.PowerShell.ISE', name: 'PowerShell ISE' },
  { id: 'Microsoft.Windows.WordPad', name: 'WordPad' },
  { id: 'OneCoreUAP.OneSync', name: 'OneSync (Mail/Calendar Sync)' },
  { id: 'OpenSSH.Client', name: 'OpenSSH Client' },
  { id: 'Print.Fax.Scan', name: 'Windows Fax and Scan' }
];

export const FEATURES_ENABLE_CATALOG = [
  { id: 'NetFx3', name: '.NET Framework 3.5 (from ISO sources\\sxs)', needsSource: true },
  { id: 'Microsoft-Windows-Subsystem-Linux', name: 'Windows Subsystem for Linux (WSL)' },
  { id: 'VirtualMachinePlatform', name: 'Virtual Machine Platform (for WSL2)' },
  { id: 'Microsoft-Hyper-V-All', name: 'Hyper-V (Pro/Enterprise)' },
  { id: 'Containers-DisposableClientVM', name: 'Windows Sandbox (Pro/Enterprise)' },
  { id: 'TelnetClient', name: 'Telnet Client' }
];

export const DEFAULT_APPS_CATALOG = {
  browser: {
    label: 'Web Browser (HTTP/HTTPS/HTML)',
    extensions: ['.htm', '.html', 'http', 'https'],
    options: [
      { id: 'keep', name: 'Windows Default (Microsoft Edge)', progId: null },
      {
        id: 'chrome',
        name: 'Google Chrome',
        entries: [
          { identifier: '.htm', progId: 'ChromeHTML', appName: 'Google Chrome' },
          { identifier: '.html', progId: 'ChromeHTML', appName: 'Google Chrome' },
          { identifier: 'http', progId: 'ChromeHTML', appName: 'Google Chrome' },
          { identifier: 'https', progId: 'ChromeHTML', appName: 'Google Chrome' }
        ]
      },
      {
        id: 'firefox',
        name: 'Mozilla Firefox',
        entries: [
          { identifier: '.htm', progId: 'FirefoxHTML-308046B0AF4A39CB', appName: 'Firefox' },
          { identifier: '.html', progId: 'FirefoxHTML-308046B0AF4A39CB', appName: 'Firefox' },
          { identifier: 'http', progId: 'FirefoxURL-308046B0AF4A39CB', appName: 'Firefox' },
          { identifier: 'https', progId: 'FirefoxURL-308046B0AF4A39CB', appName: 'Firefox' }
        ]
      },
      {
        id: 'brave',
        name: 'Brave Browser',
        entries: [
          { identifier: '.htm', progId: 'BraveHTML', appName: 'Brave' },
          { identifier: '.html', progId: 'BraveHTML', appName: 'Brave' },
          { identifier: 'http', progId: 'BraveHTML', appName: 'Brave' },
          { identifier: 'https', progId: 'BraveHTML', appName: 'Brave' }
        ]
      },
      {
        id: 'vivaldi',
        name: 'Vivaldi Browser',
        entries: [
          { identifier: '.htm', progId: 'VivaldiHTM', appName: 'Vivaldi' },
          { identifier: '.html', progId: 'VivaldiHTM', appName: 'Vivaldi' },
          { identifier: 'http', progId: 'VivaldiHTM', appName: 'Vivaldi' },
          { identifier: 'https', progId: 'VivaldiHTM', appName: 'Vivaldi' }
        ]
      }
    ]
  },
  pdf: {
    label: 'PDF Viewer (.pdf)',
    options: [
      { id: 'keep', name: 'Windows Default (Edge)', entries: [] },
      { id: 'acrobat', name: 'Adobe Acrobat Reader', entries: [{ identifier: '.pdf', progId: 'Acrobat.Document.DC', appName: 'Adobe Acrobat' }] },
      { id: 'sumatra', name: 'SumatraPDF (Lightweight ~10MB RAM)', entries: [{ identifier: '.pdf', progId: 'SumatraPDF.pdf', appName: 'SumatraPDF' }] },
      { id: 'pdfcraft', name: 'PdfCraft (Craft Rust)', entries: [{ identifier: '.pdf', progId: 'PdfCraft.pdf', appName: 'PdfCraft' }] },
      { id: 'foxit', name: 'Foxit PDF Reader', entries: [{ identifier: '.pdf', progId: 'FoxitReader.Document', appName: 'Foxit PDF Reader' }] },
      { id: 'chrome', name: 'Google Chrome', entries: [{ identifier: '.pdf', progId: 'ChromeHTML', appName: 'Google Chrome' }] },
      { id: 'firefox', name: 'Mozilla Firefox', entries: [{ identifier: '.pdf', progId: 'FirefoxPDF-308046B0AF4A39CB', appName: 'Firefox' }] }
    ]
  },
  media: {
    label: 'Video & Audio Player (.mp4, .mkv, .avi, .mp3, .flac)',
    options: [
      { id: 'keep', name: 'Windows Default', entries: [] },
      {
        id: 'vlc',
        name: 'VLC Media Player',
        entries: [
          { identifier: '.mp4', progId: 'VLC.mp4', appName: 'VLC media player' },
          { identifier: '.mkv', progId: 'VLC.mkv', appName: 'VLC media player' },
          { identifier: '.avi', progId: 'VLC.avi', appName: 'VLC media player' },
          { identifier: '.mov', progId: 'VLC.mov', appName: 'VLC media player' },
          { identifier: '.wmv', progId: 'VLC.wmv', appName: 'VLC media player' },
          { identifier: '.mp3', progId: 'VLC.mp3', appName: 'VLC media player' },
          { identifier: '.flac', progId: 'VLC.flac', appName: 'VLC media player' },
          { identifier: '.wav', progId: 'VLC.wav', appName: 'VLC media player' }
        ]
      },
      {
        id: 'mpchc',
        name: 'Media Player Classic (MPC-HC / K-Lite Codec Pack)',
        entries: [
          { identifier: '.mp4', progId: 'mplayerc64.mp4', appName: 'MPC-HC' },
          { identifier: '.mkv', progId: 'mplayerc64.mkv', appName: 'MPC-HC' },
          { identifier: '.avi', progId: 'mplayerc64.avi', appName: 'MPC-HC' },
          { identifier: '.mov', progId: 'mplayerc64.mov', appName: 'MPC-HC' },
          { identifier: '.wmv', progId: 'mplayerc64.wmv', appName: 'MPC-HC' },
          { identifier: '.webm', progId: 'mplayerc64.webm', appName: 'MPC-HC' },
          { identifier: '.flv', progId: 'mplayerc64.flv', appName: 'MPC-HC' },
          { identifier: '.mp3', progId: 'mplayerc64.mp3', appName: 'MPC-HC' },
          { identifier: '.flac', progId: 'mplayerc64.flac', appName: 'MPC-HC' },
          { identifier: '.wav', progId: 'mplayerc64.wav', appName: 'MPC-HC' }
        ]
      }
    ]
  },
  images: {
    label: 'Image Viewer (.jpg, .png, .bmp, .gif, .webp)',
    options: [
      { id: 'keep', name: 'Windows Default (Photos)', entries: [] },
      {
        id: 'photoviewer',
        name: 'Classic Windows Photo Viewer (Restore Classic)',
        entries: [
          { identifier: '.jpg', progId: 'PhotoViewer.FileAssoc.Tiff', appName: 'Windows Photo Viewer' },
          { identifier: '.jpeg', progId: 'PhotoViewer.FileAssoc.Tiff', appName: 'Windows Photo Viewer' },
          { identifier: '.png', progId: 'PhotoViewer.FileAssoc.Tiff', appName: 'Windows Photo Viewer' },
          { identifier: '.bmp', progId: 'PhotoViewer.FileAssoc.Tiff', appName: 'Windows Photo Viewer' },
          { identifier: '.gif', progId: 'PhotoViewer.FileAssoc.Tiff', appName: 'Windows Photo Viewer' },
          { identifier: '.tif', progId: 'PhotoViewer.FileAssoc.Tiff', appName: 'Windows Photo Viewer' },
          { identifier: '.tiff', progId: 'PhotoViewer.FileAssoc.Tiff', appName: 'Windows Photo Viewer' }
        ]
      },
      {
        id: 'irfanview',
        name: 'IrfanView 64-bit',
        entries: [
          { identifier: '.jpg', progId: 'IrfanView.jpg', appName: 'IrfanView 64-bit' },
          { identifier: '.jpeg', progId: 'IrfanView.jpg', appName: 'IrfanView 64-bit' },
          { identifier: '.png', progId: 'IrfanView.png', appName: 'IrfanView 64-bit' },
          { identifier: '.bmp', progId: 'IrfanView.bmp', appName: 'IrfanView 64-bit' },
          { identifier: '.gif', progId: 'IrfanView.gif', appName: 'IrfanView 64-bit' },
          { identifier: '.webp', progId: 'IrfanView.webp', appName: 'IrfanView 64-bit' }
        ]
      }
    ]
  },
  text: {
    label: 'Text & Code Editor (.txt, .log, .ini, .json, .xml)',
    options: [
      { id: 'keep', name: 'Windows Default (Notepad)', entries: [] },
      {
        id: 'notepadpp',
        name: 'Notepad++',
        entries: [
          { identifier: '.txt', progId: 'Notepad++_file', appName: 'Notepad++' },
          { identifier: '.log', progId: 'Notepad++_file', appName: 'Notepad++' },
          { identifier: '.ini', progId: 'Notepad++_file', appName: 'Notepad++' },
          { identifier: '.json', progId: 'Notepad++_file', appName: 'Notepad++' },
          { identifier: '.xml', progId: 'Notepad++_file', appName: 'Notepad++' }
        ]
      },
      {
        id: 'vscode',
        name: 'Visual Studio Code',
        entries: [
          { identifier: '.txt', progId: 'VSCode.txt', appName: 'Visual Studio Code' },
          { identifier: '.log', progId: 'VSCode.log', appName: 'Visual Studio Code' },
          { identifier: '.json', progId: 'VSCode.json', appName: 'Visual Studio Code' },
          { identifier: '.xml', progId: 'VSCode.xml', appName: 'Visual Studio Code' }
        ]
      }
    ]
  },
  archives: {
    label: 'Archives (.zip, .rar, .7z)',
    options: [
      { id: 'keep', name: 'Windows Default', entries: [] },
      {
        id: '7zip',
        name: '7-Zip',
        entries: [
          { identifier: '.zip', progId: '7-Zip.zip', appName: '7-Zip File Manager' },
          { identifier: '.7z', progId: '7-Zip.7z', appName: '7-Zip File Manager' },
          { identifier: '.rar', progId: '7-Zip.rar', appName: '7-Zip File Manager' },
          { identifier: '.tar', progId: '7-Zip.tar', appName: '7-Zip File Manager' },
          { identifier: '.gz', progId: '7-Zip.gz', appName: '7-Zip File Manager' }
        ]
      },
      {
        id: 'winrar',
        name: 'WinRAR',
        entries: [
          { identifier: '.zip', progId: 'WinRAR.ZIP', appName: 'WinRAR archiver' },
          { identifier: '.rar', progId: 'WinRAR', appName: 'WinRAR archiver' },
          { identifier: '.7z', progId: 'WinRAR', appName: 'WinRAR archiver' }
        ]
      }
    ]
  }
};

export const TASKBAR_PIN_PRESETS = [
  { id: 'explorer', name: 'File Explorer', type: 'desktop', target: '%APPDATA%\\Microsoft\\Windows\\Start Menu\\Programs\\File Explorer.lnk' },
  { id: 'chrome', name: 'Google Chrome', type: 'desktop', target: '%ALLUSERSPROFILE%\\Microsoft\\Windows\\Start Menu\\Programs\\Google Chrome.lnk' },
  { id: 'firefox', name: 'Mozilla Firefox', type: 'desktop', target: '%ALLUSERSPROFILE%\\Microsoft\\Windows\\Start Menu\\Programs\\Firefox.lnk' },
  { id: 'brave', name: 'Brave Browser', type: 'desktop', target: '%ALLUSERSPROFILE%\\Microsoft\\Windows\\Start Menu\\Programs\\Brave.lnk' },
  { id: 'edge', name: 'Microsoft Edge', type: 'desktop', target: '%ALLUSERSPROFILE%\\Microsoft\\Windows\\Start Menu\\Programs\\Microsoft Edge.lnk' },
  { id: 'vlc', name: 'VLC Media Player', type: 'desktop', target: '%ALLUSERSPROFILE%\\Microsoft\\Windows\\Start Menu\\Programs\\VideoLAN\\VLC media player.lnk' },
  { id: 'mpchc', name: 'MPC-HC (K-Lite)', type: 'desktop', target: '%ALLUSERSPROFILE%\\Microsoft\\Windows\\Start Menu\\Programs\\K-Lite Codec Pack\\Media Player Classic.lnk' },
  { id: 'winpulse', name: 'WinPulse (Updater & Cleaner)', type: 'desktop', target: '%ALLUSERSPROFILE%\\Microsoft\\Windows\\Start Menu\\Programs\\WinPulse.lnk' },
  { id: 'notepadpp', name: 'Notepad++', type: 'desktop', target: '%ALLUSERSPROFILE%\\Microsoft\\Windows\\Start Menu\\Programs\\Notepad++.lnk' },
  { id: 'vscode', name: 'Visual Studio Code', type: 'desktop', target: '%ALLUSERSPROFILE%\\Microsoft\\Windows\\Start Menu\\Programs\\Visual Studio Code\\Visual Studio Code.lnk' },
  { id: 'word', name: 'Microsoft Word', type: 'desktop', target: '%ALLUSERSPROFILE%\\Microsoft\\Windows\\Start Menu\\Programs\\Word.lnk' },
  { id: 'excel', name: 'Microsoft Excel', type: 'desktop', target: '%ALLUSERSPROFILE%\\Microsoft\\Windows\\Start Menu\\Programs\\Excel.lnk' },
  { id: 'powerpoint', name: 'Microsoft PowerPoint', type: 'desktop', target: '%ALLUSERSPROFILE%\\Microsoft\\Windows\\Start Menu\\Programs\\PowerPoint.lnk' },
  { id: 'outlook', name: 'Microsoft Outlook', type: 'desktop', target: '%ALLUSERSPROFILE%\\Microsoft\\Windows\\Start Menu\\Programs\\Outlook.lnk' },
  { id: 'terminal', name: 'Windows Terminal', type: 'uwp', target: 'Microsoft.WindowsTerminal_8wekyb3d8bbwe!App' },
  { id: 'settings', name: 'Windows Settings', type: 'uwp', target: 'windows.immersivecontrolpanel_cw5n1h2txyewy!microsoft.windows.immersivecontrolpanel' },
  { id: 'calc', name: 'Calculator', type: 'uwp', target: 'Microsoft.WindowsCalculator_8wekyb3d8bbwe!App' },
  { id: 'cmd', name: 'Command Prompt', type: 'desktop', target: '%APPDATA%\\Microsoft\\Windows\\Start Menu\\Programs\\System Tools\\Command Prompt.lnk' },
  { id: 'control', name: 'Control Panel', type: 'desktop', target: '%APPDATA%\\Microsoft\\Windows\\Start Menu\\Programs\\System Tools\\Control Panel.lnk' }
];

export const SILENT_INSTALLER_HINTS = [
  { pattern: 'msi', args: '/qn /norestart', label: 'MSI Standard (Windows Installer)' },
  { pattern: 'chrome', args: '/silent /install', label: 'Google Chrome Enterprise/Standalone' },
  { pattern: 'firefox', args: '/S', label: 'Mozilla Firefox' },
  { pattern: 'brave', args: '--silent --install', label: 'Brave Browser' },
  { pattern: '7z', args: '/S', label: '7-Zip' },
  { pattern: 'winrar', args: '/S', label: 'WinRAR' },
  { pattern: 'vlc', args: '/L=1033 /S', label: 'VLC Media Player' },
  { pattern: 'npp', args: '/S', label: 'Notepad++' },
  { pattern: 'vscode', args: '/VERYSILENT /NORESTART /MERGETASKS=!runcode,addcontextmenufiles,addcontextmenufolders,addtopath', label: 'VS Code' },
  { pattern: 'acrobat', args: '/sAll /rs /rps /msi /norestart /quiet EULA_ACCEPT=YES', label: 'Adobe Acrobat Reader' },
  { pattern: 'anydesk', args: '--install "C:\\Program Files (x86)\\AnyDesk" --start-with-win --silent', label: 'AnyDesk' },
  { pattern: 'inno', args: '/VERYSILENT /NORESTART /SUPPRESSMSGBOXES', label: 'Inno Setup (Generic)' },
  { pattern: 'nsis', args: '/S', label: 'NSIS Installer (Generic)' }
];

export const TIMEZONES = [
  { id: 'UTC', label: '(UTC+00:00) Coordinated Universal Time' },
  { id: 'GMT Standard Time', label: '(UTC+00:00) London, Dublin, Lisbon' },
  { id: 'W. Europe Standard Time', label: '(UTC+01:00) Berlin, Rome, Amsterdam' },
  { id: 'Romance Standard Time', label: '(UTC+01:00) Paris, Madrid, Brussels' },
  { id: 'GTB Standard Time', label: '(UTC+02:00) Athens, Bucharest (GTB Standard Time)' },
  { id: 'E. Europe Standard Time', label: '(UTC+02:00) Eastern Europe' },
  { id: 'Eastern Standard Time', label: '(UTC-05:00) Eastern Time (US & Canada)' },
  { id: 'Pacific Standard Time', label: '(UTC-08:00) Pacific Time (US & Canada)' }
];

export const LOCALES = [
  { id: 'en-US', label: 'English - United States (en-US)', keyboard: '0409:00000409' },
  { id: 'en-GB', label: 'English - United Kingdom (en-GB)', keyboard: '0809:00000809' },
  { id: 'el-GR', label: 'Greek (el-GR)', keyboard: '0408:00000408' },
  { id: 'de-DE', label: 'Deutsch (de-DE)', keyboard: '0407:00000407' },
  { id: 'fr-FR', label: 'Français (fr-FR)', keyboard: '040c:0000040c' }
];
