# LUNA Windows installer
# Usage (PowerShell):
#   irm https://raw.githubusercontent.com/HardDisk011/LUNA/main/scripts/install-windows.ps1 | iex
#   powershell -ExecutionPolicy Bypass -File scripts/install-windows.ps1 [-Version X.Y.Z] [-Silent] [-Uninstall]
# Env vars (for irm|iex): $env:LUNA_VERSION="2.0.2"; $env:LUNA_SILENT="1"

param(
  [string]$Version = "",
  [switch]$Silent,
  [switch]$Uninstall,
  [switch]$Help
)

$ErrorActionPreference = "Stop"
$Repo = "HardDisk011/LUNA"
$AppName = "LUNA"

function Write-Log([string]$Msg) { Write-Host "[luna-install] $Msg" }
function Fail([string]$Msg) { throw "[luna-install] ERROR: $Msg" }

function Show-Help {
  @"
LUNA Windows installer

Options:
  -Version X.Y.Z   Install a specific version (default: latest)
  -Silent          Run the installer silently (no UI)
  -Uninstall       Uninstall LUNA
  -Help            Show this help

Examples:
  .\install-windows.ps1
  .\install-windows.ps1 -Version 2.0.2 -Silent
  irm https://raw.githubusercontent.com/HardDisk011/LUNA/main/scripts/install-windows.ps1 | iex
"@
}

function Get-LatestVersion {
  $api = "https://api.github.com/repos/$Repo/releases/latest"
  $headers = @{ "User-Agent" = "LUNA-install"; "Accept" = "application/vnd.github+json" }
  $resp = Invoke-RestMethod -Uri $api -Headers $headers -TimeoutSec 30
  $tag = [string]$resp.tag_name
  if (-not $tag) { Fail "Impossibile determinare l'ultima release (tag_name vuoto)." }
  return $tag.TrimStart("v")
}

function Get-InstalledUninstaller {
  $candidates = @(
    "HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*",
    "HKLM:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*",
    "HKLM:\Software\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall\*"
  )
  foreach ($path in $candidates) {
    try {
      $items = Get-ItemProperty -Path $path -ErrorAction SilentlyContinue |
        Where-Object { $_.DisplayName -like "LUNA*" -or $_.DisplayName -eq $AppName }
      foreach ($item in $items) {
        $cmd = $item.QuietUninstallString
        if (-not $cmd) { $cmd = $item.UninstallString }
        if ($cmd) {
          return [pscustomobject]@{
            DisplayName = $item.DisplayName
            Version     = $item.DisplayVersion
            Command     = $cmd
          }
        }
      }
    } catch { }
  }
  return $null
}

function Invoke-Uninstall([bool]$IsSilent) {
  $installed = Get-InstalledUninstaller
  if (-not $installed) { Write-Log "Nessuna installazione di LUNA trovata."; return }
  Write-Log "Disinstallazione: $($installed.DisplayName) $($installed.Version)"
  $cmd = $installed.Command.Trim()
  $exe = $cmd
  $uargs = @()
  if ($cmd -match '^"([^"]+)"(.*)$') { $exe = $Matches[1]; $rest = $Matches[2].Trim(); if ($rest) { $uargs = @($rest) } }
  if ($IsSilent -and ($uargs -notcontains "/S")) { $uargs += "/S" }
  if (-not (Test-Path -LiteralPath $exe)) { Fail "Uninstaller non trovato: $exe" }
  $proc = Start-Process -FilePath $exe -ArgumentList $uargs -Wait -PassThru
  if ($proc.ExitCode -ne 0) { Fail "Disinstallazione fallita (exit code $($proc.ExitCode))." }
  Write-Log "LUNA disinstallata."
}

function Install-Luna {
  $targetVersion = $Version
  $isSilent = [bool]$Silent

  # Allow env-var overrides for irm|iex usage
  if (-not $targetVersion -and $env:LUNA_VERSION) { $targetVersion = $env:LUNA_VERSION }
  if (-not $isSilent -and $env:LUNA_SILENT) { $isSilent = $true }

  if ($Help) { Show-Help; return }

  if ($env:OS -ne "Windows_NT") { Fail "Questo installer supporta solo Windows." }
  $arch = [System.Runtime.InteropServices.RuntimeInformation]::OSArchitecture.ToString()
  if ($arch -ne "X64") { Fail "Architettura non supportata: $arch (supportata: X64)." }

  if ($Uninstall) { Invoke-Uninstall -IsSilent $isSilent; return }

  if (-not $targetVersion) {
    Write-Log "Recupero ultima versione..."
    try { $targetVersion = Get-LatestVersion } catch { Fail "Impossibile determinare l'ultima release. Specifica -Version X.Y.Z. ($_ )" }
  }
  $targetVersion = $targetVersion.TrimStart("v")
  Write-Log "Versione: $targetVersion  Arch: $arch"

  $asset = "LUNA-$targetVersion-x64.exe"
  $url = "https://github.com/$Repo/releases/download/v$targetVersion/$asset"
  $tmpDir = Join-Path ([System.IO.Path]::GetTempPath()) ("luna-install-" + [System.Guid]::NewGuid().ToString("N"))
  New-Item -ItemType Directory -Path $tmpDir -Force | Out-Null
  $installer = Join-Path $tmpDir $asset

  try {
    Write-Log "Download $asset ..."
    try {
      if (Get-Command Start-BitsTransfer -ErrorAction SilentlyContinue) {
        Start-BitsTransfer -Source $url -Destination $installer -ErrorAction Stop
      } else {
        Invoke-WebRequest -Uri $url -OutFile $installer -UseBasicParsing -TimeoutSec 300
      }
    } catch {
      Fail "Download fallito: $url. Controlla che la release v$targetVersion contenga l'asset Windows. ($_ )"
    }

    if (-not (Test-Path -LiteralPath $installer)) { Fail "Installer non trovato dopo il download." }
    $size = (Get-Item -LiteralPath $installer).Length
    if ($size -lt 1000000) {
      $head = ""
      try { $head = Get-Content -LiteralPath $installer -TotalCount 1 -ErrorAction SilentlyContinue } catch { }
      if ($head -match "<!doctype|<html") {
        Fail "Asset non trovato (ricevuta pagina HTML). Controlla: https://github.com/$Repo/releases/tag/v$targetVersion"
      }
    }

    $existing = Get-InstalledUninstaller
    if ($existing) { Write-Log "Versione esistente rilevata: $($existing.Version). Aggiornamento..." }

    Write-Log "Avvio installer..."
    $iargs = @()
    if ($isSilent) { $iargs += "/S" }
    $proc = Start-Process -FilePath $installer -ArgumentList $iargs -Wait -PassThru
    if ($proc.ExitCode -ne 0) { Fail "Installer terminato con codice $($proc.ExitCode)." }

    Write-Log "LUNA $targetVersion installata."
    if (-not $isSilent) { Write-Log "Puoi avviare LUNA dal menu Start." }
  } finally {
    try { Remove-Item -LiteralPath $tmpDir -Recurse -Force -ErrorAction SilentlyContinue } catch { }
  }
}

try {
  Install-Luna
} catch {
  Write-Host $_ -ForegroundColor Red
  # Exit with error only when run as a script (not when dot-sourced/iex in a way that would kill the shell unexpectedly)
  if ($MyInvocation.ScriptName) { exit 1 } else { throw }
}
