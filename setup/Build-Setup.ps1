$ErrorActionPreference = "Stop"

$RootDir   = Split-Path -Parent $PSScriptRoot
$SetupDir  = $PSScriptRoot
$StageDir  = Join-Path $SetupDir "stage"
$PayloadZip = Join-Path $SetupDir "payload.zip"
$DistDir   = Join-Path $RootDir "dist"
$CscExe    = "C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe"

Write-Host "[1/5] Compiling native launcher executables..." -ForegroundColor Cyan
if (-not (Test-Path $CscExe)) { throw ".NET Framework 4.x csc.exe not found at $CscExe" }
Push-Location $RootDir
try {
  Get-Process -Name "WINSOBuilder" -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
  Start-Sleep -Milliseconds 300
  & $CscExe /nologo /target:winexe /optimize+ /out:WINSOBuilder.exe /win32icon:launcher\winso.ico /win32manifest:launcher\app.manifest /r:System.Windows.Forms.dll /r:System.Drawing.dll launcher\Program.cs
  if ($LASTEXITCODE -ne 0) { throw "Failed compiling WINSOBuilder.exe" }
  & $CscExe /nologo /target:winexe /optimize+ /out:launcher\WinForgeDialog.exe /r:System.Windows.Forms.dll /r:System.Drawing.dll launcher\DialogHelper.cs
  if ($LASTEXITCODE -ne 0) { throw "Failed compiling WinForgeDialog.exe" }
} finally {
  Pop-Location
}

Write-Host "[2/5] Ensuring production node_modules..." -ForegroundColor Cyan
if (-not (Test-Path (Join-Path $RootDir "node_modules\express"))) {
  Push-Location $RootDir
  try { npm ci --omit=dev } finally { Pop-Location }
}

Write-Host "[3/5] Staging clean application payload..." -ForegroundColor Cyan
if (Test-Path $StageDir) { Remove-Item $StageDir -Recurse -Force }
if (Test-Path $PayloadZip) { Remove-Item $PayloadZip -Force }
New-Item -ItemType Directory -Path $StageDir, (Join-Path $StageDir "launcher"), (Join-Path $StageDir "profiles") -Force | Out-Null

foreach ($f in @("WINSOBuilder.exe", "package.json", "package-lock.json", "README.md", "LICENSE")) {
  $src = Join-Path $RootDir $f
  if (Test-Path $src) { Copy-Item $src -Destination $StageDir -Force }
}
foreach ($lf in @("WinForgeDialog.exe", "winso.ico", "app.manifest")) {
  $src = Join-Path $RootDir "launcher\$lf"
  if (Test-Path $src) { Copy-Item $src -Destination (Join-Path $StageDir "launcher") -Force }
}
Copy-Item (Join-Path $RootDir "server") -Destination (Join-Path $StageDir "server") -Recurse -Force
Copy-Item (Join-Path $RootDir "public") -Destination (Join-Path $StageDir "public") -Recurse -Force
Copy-Item (Join-Path $RootDir "node_modules") -Destination (Join-Path $StageDir "node_modules") -Recurse -Force

# Copy only clean starter profiles (never user private session files)
foreach ($pf in @("Win11_Clean_Pro.json", "LowRAM_Rust_Win11.json")) {
  $src = Join-Path $RootDir "profiles\$pf"
  if (Test-Path $src) { Copy-Item $src -Destination (Join-Path $StageDir "profiles") -Force }
}

Write-Host "[4/5] Compressing embedded payload.zip..." -ForegroundColor Cyan
Add-Type -AssemblyName System.IO.Compression.FileSystem
[System.IO.Compression.ZipFile]::CreateFromDirectory($StageDir, $PayloadZip, [System.IO.Compression.CompressionLevel]::Optimal, $false)
$zipMb = [Math]::Round((Get-Item $PayloadZip).Length / 1MB, 2)
Write-Host "  payload.zip created ($zipMb MB)" -ForegroundColor Green

Write-Host "[5/5] Building single-file WINSOBuilder-Setup.exe..." -ForegroundColor Cyan
& dotnet build (Join-Path $SetupDir "WINSOBuilderSetup.csproj") -c Release
if ($LASTEXITCODE -ne 0) { throw "dotnet build failed for WINSOBuilderSetup.csproj" }

$builtExe = Join-Path $SetupDir "bin\Release\net48\WINSOBuilder-Setup.exe"
if (-not (Test-Path $builtExe)) { throw "Expected installer not found at $builtExe" }

New-Item -ItemType Directory -Path $DistDir -Force | Out-Null
$distExe = Join-Path $DistDir "WINSOBuilder-Setup.exe"
Copy-Item $builtExe -Destination $distExe -Force

# Cleanup temporary stage folder
Remove-Item $StageDir -Recurse -Force -ErrorAction SilentlyContinue

$exeMb = [Math]::Round((Get-Item $distExe).Length / 1MB, 2)
$sha   = (Get-FileHash -LiteralPath $distExe -Algorithm SHA256).Hash
Write-Host ""
Write-Host "==========================================================" -ForegroundColor Green
Write-Host "  SETUP BUILD SUCCESSFUL!" -ForegroundColor Green
Write-Host "  Output  : $distExe ($exeMb MB)" -ForegroundColor Green
Write-Host "  SHA-256 : $sha" -ForegroundColor Green
Write-Host "==========================================================" -ForegroundColor Green
