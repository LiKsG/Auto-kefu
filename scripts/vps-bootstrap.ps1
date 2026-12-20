# tools/vps-bootstrap.ps1
# One-time: install this PC's dedicated public key on the VPS, then verify key-only login.
# Requires in .env: VPS_HOST, VPS_USER, VPS_PASS (VPS_SSH_PORT optional, default 22)
# After this runs, tools\tunnel-vps.ps1 can connect passwordless.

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

$envMap = Read-EnvFile $envFile
$VpsHost = $envMap['VPS_HOST']
$user = $envMap['VPS_USER']
$pass = $envMap['VPS_PASS']
$sshPort = if ($envMap['VPS_SSH_PORT']) { $envMap['VPS_SSH_PORT'] } else { '22' }

if (-not $VpsHost -or -not $user) { Write-Host 'ERROR: .env needs VPS_HOST and VPS_USER'; exit 2 }
if (-not (Test-Path $keyFile)) { Write-Host "ERROR: key not found $keyFile"; exit 2 }

# public key derived from the private key (no .pub needed)
$pub = (& ssh-keygen -y -f $keyFile).Trim()
if (-not $pub.StartsWith('ssh-ed25519')) { Write-Host 'ERROR: cannot derive public key'; exit 2 }

$target = "$user@$VpsHost"
$common = @('-p', $sshPort, '-o', 'StrictHostKeyChecking=accept-new', '-o', 'ConnectTimeout=20')

function New-Askpass([string]$secret) {
  $dir = Join-Path $env:TEMP ('askpass_' + [guid]::NewGuid().ToString('N'))
  New-Item -ItemType Directory -Force -Path $dir | Out-Null
  $pwFile = Join-Path $dir 'pw.txt'
  [IO.File]::WriteAllText($pwFile, $secret)
  $cmd = Join-Path $dir 'askpass.cmd'
  [IO.File]::WriteAllText($cmd, "@echo off`r`ntype `"$pwFile`"`r`n")
  return @{ dir = $dir; exe = $cmd; pw = $pwFile }
}

$ask = New-Askpass $pass
$env:SSH_ASKPASS = $ask.exe
$env:SSH_ASKPASS_REQUIRE = 'force'
$env:DISPLAY = 'localhost:0'

# run remote command with password auth (first time only)
$remote = "umask 077; mkdir -p ~/.ssh; touch ~/.ssh/authorized_keys; grep -qxF '$pub' ~/.ssh/authorized_keys || echo '$pub' >> ~/.ssh/authorized_keys; chmod 700 ~/.ssh; chmod 600 ~/.ssh/authorized_keys; echo INSTALLED"

Write-Host "installing public key on $target ..."
& ssh @common -o PreferredAuthentications=password -o PubkeyAuthentication=no $target $remote
$rc = $LASTEXITCODE

Remove-Item $ask.dir -Recurse -Force -ErrorAction SilentlyContinue
Remove-Item Env:SSH_ASKPASS, Env:SSH_ASKPASS_REQUIRE, Env:DISPLAY -ErrorAction SilentlyContinue

if ($rc -ne 0) {
  Write-Host "ERROR: password login / key install failed (exit $rc). Check VPS_PASS, VPS_USER, VPS_SSH_PORT, and that sshd allows password auth."
  exit $rc
}

# verify key-only login
$probe = (& ssh -p $sshPort -i $keyFile -o BatchMode=yes -o IdentitiesOnly=yes -o StrictHostKeyChecking=accept-new -o ConnectTimeout=20 $target 'echo KEYOK; id -un; hostname').Trim()
Write-Host $probe
if ($probe -notmatch 'KEYOK') { Write-Host 'ERROR: key login verification failed'; exit 3 }
Write-Host 'OK: passwordless key login works'
