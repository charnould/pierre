# Installe l’exécutable autonome otto sans droits administrateur (Windows x64).
# irm https://github.com/charnould/pierre/releases/download/channels/otto-install.ps1 | iex
$ErrorActionPreference = 'Stop'

$PinnedTag = '__TAG__'
$Asset = 'otto-windows-x64.exe'

if (-not [Environment]::Is64BitOperatingSystem) {
  throw 'Plateforme non prise en charge : Windows 64 bits (x64) requis.'
}

$Tag = $env:OTTO_TAG
if (-not $Tag) {
  if ($PinnedTag -match '^otto-\d+\.\d+\.\d+$') {
    $Tag = $PinnedTag
  } else {
    $Channel = Invoke-RestMethod `
      -Uri 'https://github.com/charnould/pierre/releases/download/channels/otto.json' `
      -Headers @{ 'User-Agent' = 'otto-installer' }
    if (-not $Channel.tag -or $Channel.tag -notmatch '^otto-\d+\.\d+\.\d+$') {
      throw 'Impossible de déterminer la dernière version publiée de otto.'
    }
    $Tag = $Channel.tag
  }
}

$InstallDir = if ($env:OTTO_DEST) {
  Split-Path -Parent $env:OTTO_DEST
} else {
  Join-Path $env:LOCALAPPDATA 'otto'
}
$Dest = if ($env:OTTO_DEST) {
  $env:OTTO_DEST
} else {
  Join-Path $InstallDir 'otto.exe'
}

$WorkDir = Join-Path ([System.IO.Path]::GetTempPath()) ("otto-" + [Guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $WorkDir -Force | Out-Null

try {
  $AssetPath = Join-Path $WorkDir $Asset
  $ChecksumsPath = Join-Path $WorkDir 'checksums.txt'

  if ($env:OTTO_ASSET_DIR) {
    Copy-Item -Path (Join-Path $env:OTTO_ASSET_DIR $Asset) -Destination $AssetPath -Force
    Copy-Item -Path (Join-Path $env:OTTO_ASSET_DIR 'checksums.txt') -Destination $ChecksumsPath -Force
  } else {
    $BaseUrl = "https://github.com/charnould/pierre/releases/download/$Tag"
    Invoke-WebRequest -Uri "$BaseUrl/$Asset" -OutFile $AssetPath -UseBasicParsing
    Invoke-WebRequest -Uri "$BaseUrl/checksums.txt" -OutFile $ChecksumsPath -UseBasicParsing
  }

  $Expected = $null
  foreach ($Line in Get-Content -Path $ChecksumsPath) {
    $Trimmed = $Line.Trim()
    if (-not $Trimmed) { continue }
    $Parts = $Trimmed -split '\s+'
    if ($Parts.Length -ge 2) {
      $Name = $Parts[1].TrimStart('*')
      if ($Name -eq $Asset) {
        $Expected = $Parts[0].ToLowerInvariant()
        break
      }
    }
  }

  $Actual = (Get-FileHash -Path $AssetPath -Algorithm SHA256).Hash.ToLowerInvariant()
  if (-not $Expected -or $Expected -ne $Actual) {
    throw "Empreinte SHA-256 invalide pour $Asset."
  }

  New-Item -ItemType Directory -Path $InstallDir -Force | Out-Null
  $Staging = "$Dest.new"
  Copy-Item -Path $AssetPath -Destination $Staging -Force

  if (Test-Path -Path $Dest) {
    $Backup = "$Dest.old"
    if (Test-Path -Path $Backup) { Remove-Item -Path $Backup -Force -ErrorAction SilentlyContinue }
    Move-Item -Path $Dest -Destination $Backup -Force
    try {
      Move-Item -Path $Staging -Destination $Dest -Force
    } catch {
      Move-Item -Path $Backup -Destination $Dest -Force -ErrorAction SilentlyContinue
      throw
    }
    Remove-Item -Path $Backup -Force -ErrorAction SilentlyContinue
  } else {
    Move-Item -Path $Staging -Destination $Dest -Force
  }

  $UserPath = [Environment]::GetEnvironmentVariable('Path', 'User')
  $PathEntries = if ($UserPath) { $UserPath -split ';' | Where-Object { $_ } } else { @() }
  if (-not ($PathEntries -contains $InstallDir)) {
    $NewUserPath = (@($PathEntries) + $InstallDir) -join ';'
    [Environment]::SetEnvironmentVariable('Path', $NewUserPath, 'User')
    if (-not (($env:Path -split ';') -contains $InstallDir)) {
      $env:Path = "$env:Path;$InstallDir"
    }
  }

  $InstalledVersion = (& $Dest --version).Trim()
  Write-Host "Installé : $InstalledVersion → $Dest"
} finally {
  Remove-Item -Path $WorkDir -Recurse -Force -ErrorAction SilentlyContinue
}
