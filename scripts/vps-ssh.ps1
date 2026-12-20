# tools/vps-ssh.ps1 — run one command on the VPS (key auth first, password fallback)
# Usage: powershell -NoProfile -ExecutionPolicy Bypass -File tools\vps-ssh.ps1 -Command "id -un"
#        add -Password to force password auth (uses VPS_PASS from .env)

param(
  [Parameter(Mandatory = $true)][string]$Command,
  [switch]$Password
)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$envFile = Join-Path $root '.env'
$keyFile = Join-Path $Root 'data\ssh\kefu_vps'

function Read-EnvFile([string]$path) {
  $map = @{}
  if (-not (Test-Path $path)) { return $map }
  foreach ($line in [IO.File]::ReadAllLines($path)) {
    $t = $line.Trim()
    if (-not $t -or $t.StartsWith('#')) { continue }
    $i = $t.IndexOf('=')
    if ($i -lt 1) { continue }
    $k = $t.Substring(0, $i).Trim()
    $v = $t.Substring($i + 1).Trim()
    if ($v.Length -ge 2) {
      $q1 = $v.Substring(0, 1); $q2 = $v.Substring($v.Length - 1, 1)
      if (($q1 -eq '"' -and $q2 -eq '"') -or ($q1 -eq "'" -and $q2 -eq "'")) { $v = $v.Substring(1, $v.Length - 2) }
    }
    $map[$k] = $v
  }
  return $map
}

function Invoke-Remote([string]$cmd, [bool]$usePassword) {
  $tmpDir = Join-Path $root 'logs\tmp'
  New-Item -ItemType Directory -Force -Path $tmpDir | Out-Null
  $envMap = Read-EnvFile $envFile
  $hostName = $envMap['VPS_HOST']; $user = $envMap['VPS_USER']
  $port = if ($envMap['VPS_SSH_PORT']) { $envMap['VPS_SSH_PORT'] } else { '22' }
  if (-not $hostName -or -not $user) { throw 'VPS_HOST / VPS_USER missing in .env' }

  $outFile = Join-Path $tmpDir ('vssh_' + [guid]::NewGuid().ToString('N') + '.out')
  $errFile = Join-Path $tmpDir ('vssh_' + [guid]::NewGuid().ToString('N') + '.err')
  # known_hosts 不能直接用工作区那份：路径带中文、ssh 在沙箱里也写不了 data\ssh（2026-12-04 发版踩到）。
  # 每次拷到纯英文的临时路径再用——同一份密钥，主机校验不放松。
  $kh = Join-Path $env:TEMP 'dsh_kh'
  $khSrc = Join-Path $Root 'data\ssh\known_hosts'
  if (Test-Path $khSrc) { Copy-Item $khSrc $kh -Force }
  $argList = @('-p', $port, '-o', 'StrictHostKeyChecking=accept-new', '-o', "UserKnownHostsFile=$kh", '-o', 'ConnectTimeout=20', '-o', 'ServerAliveInterval=15')

  $askDir = $null
  if ($usePassword) {
    $pass = $envMap['VPS_PASS']
    if (-not $pass) { throw 'VPS_PASS missing in .env' }
    $askDir = Join-Path $env:TEMP ('kefu_askpass_' + [guid]::NewGuid().ToString('N'))
    New-Item -ItemType Directory -Force -Path $askDir | Out-Null
    $pwFile = Join-Path $askDir 'pw.txt'
    [IO.File]::WriteAllText($pwFile, $pass)
    $askCmd = Join-Path $askDir 'askpass.cmd'
    [IO.File]::WriteAllText($askCmd, "@echo off`r`ntype `"$pwFile`"`r`n")
    $env:SSH_ASKPASS = $askCmd
    $env:SSH_ASKPASS_REQUIRE = 'force'
    $env:DISPLAY = 'localhost:0'
    $argList += @('-o', 'PreferredAuthentications=password,keyboard-interactive', '-o', 'PubkeyAuthentication=no')
  } else {
    $argList += @('-i', $keyFile, '-o', 'BatchMode=yes', '-o', 'IdentitiesOnly=yes')
  }

  $argList += @(($user + '@' + $hostName), $cmd)
  # ssh 的 warning（如首次加主机密钥）走 stderr，别让 ErrorActionPreference=Stop 把它当失败（跟 deploy-service.ps1 一致）
  $ErrorActionPreference = 'Continue'
  $raw = (& ssh @argList 2>&1 | Out-String)
  $rc = $LASTEXITCODE
  $ErrorActionPreference = 'Stop'
  $out = $raw
  $err = ''
  if ($askDir) {
    Remove-Item $askDir -Recurse -Force -ErrorAction SilentlyContinue
    Remove-Item Env:SSH_ASKPASS, Env:SSH_ASKPASS_REQUIRE, Env:DISPLAY -ErrorAction SilentlyContinue
  }
  return [pscustomobject]@{ ExitCode = $rc; Out = $out; Err = $err }
}

if (-not $Password) {
  $r = Invoke-Remote $Command $false
  if ($r.ExitCode -ne 0 -and ($r.Err -match 'Permission denied|publickey')) {
    $r = Invoke-Remote $Command $true
  }
} else {
  $r = Invoke-Remote $Command $true
}

if ($r.Out) { Write-Host $r.Out.TrimEnd() }
if ($r.Err) { Write-Host $r.Err.TrimEnd() }
exit $r.ExitCode
