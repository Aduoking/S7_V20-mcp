# install-v20.ps1 - install the TIA Portal V20 bridge plugin files.
# ASCII-only on purpose: PowerShell 5.1 reads BOM-less scripts as GBK on this host.
# Usage: powershell -File install-v20.ps1 -Extract <extracted delivery root> -Build <plugin-build dir> -Plugin <plugin dir>
param(
  [Parameter(Mandatory=$true)][string]$Extract,
  [Parameter(Mandatory=$true)][string]$Build,
  [Parameter(Mandatory=$true)][string]$Plugin
)

$ErrorActionPreference = 'Stop'
$engineSrc = Join-Path $Extract 'runtime\v20'
$engineDst = Join-Path $Plugin 'runtime\v20'

if (-not (Test-Path (Join-Path $engineSrc 'TiaMcpServer.exe'))) { throw "engine exe not found: $engineSrc\TiaMcpServer.exe" }
if (-not (Test-Path $Plugin)) { throw "plugin dir not found: $Plugin" }

# 1) git checkpoint so the old v16 guard state stays recoverable
git -C $Plugin add -A 2>$null
$st = git -C $Plugin status --porcelain 2>$null
if ($LASTEXITCODE -eq 0) {
  if ($st) { git -C $Plugin commit -m 'checkpoint before v2.8.0 V20 retrofit' | Out-Null }
  Write-Host 'GIT_CHECKPOINT_OK'
} else {
  Write-Host 'GIT_CHECKPOINT_SKIPPED (not a repo or git missing)'
}

# 2) engine runtime
New-Item -ItemType Directory -Force -Path (Join-Path $Plugin 'runtime') | Out-Null
if (Test-Path $engineDst) { Remove-Item -Recurse -Force $engineDst }
robocopy $engineSrc $engineDst /E /NFL /NDL /NJH /NJS | Out-Null
if ($LASTEXITCODE -ge 8) { throw "robocopy failed with $LASTEXITCODE" }
if (-not (Test-Path (Join-Path $engineDst 'TiaMcpServer.exe'))) { throw 'engine exe missing after copy' }
Write-Host 'ENGINE_COPIED'

# 3) plugin files (index.js / tools.js / cordis.patch.yml / package.json / assets + README)
Copy-Item -Force (Join-Path $Build 'index.js') (Join-Path $Plugin 'index.js')
Copy-Item -Force (Join-Path $Build 'tools.js') (Join-Path $Plugin 'tools.js')
Copy-Item -Force (Join-Path $Build 'cordis.patch.yml') (Join-Path $Plugin 'cordis.patch.yml')
Copy-Item -Force (Join-Path $Build 'package.json') (Join-Path $Plugin 'package.json')
New-Item -ItemType Directory -Force -Path (Join-Path $Plugin 'assets') | Out-Null
Copy-Item -Force (Join-Path $Build 'assets\tia-bridge.md') (Join-Path $Plugin 'assets\tia-bridge.md')
Write-Host 'FILES_COPIED'

# 4) drop dead v16/v21 build remnants (recoverable via git checkpoint)
foreach ($p in @('patches\v16-local.patch','scripts\build-v16.ps1','scripts\bootstrap-v21.ps1','scripts\quick-install.ps1','scripts\install.ps1','scripts\validate.mjs','cordis.patch.yml.template')) {
  $f = Join-Path $Plugin $p
  if (Test-Path $f) { Remove-Item -Force $f }
}
Write-Host 'DEAD_FILES_CLEANED'

# 5) summary
$exe = Get-Item (Join-Path $engineDst 'TiaMcpServer.exe')
Write-Host ("ENGINE_VERSION=" + $exe.VersionInfo.FileVersion)
Write-Host ("ENGINE_SIZE=" + $exe.Length)
Get-ChildItem $Plugin | Select-Object -ExpandProperty Name | ForEach-Object { Write-Host ("ENTRY " + $_) }
Write-Host 'INSTALL_OK'
