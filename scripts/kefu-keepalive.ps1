# tools\kefu-keepalive.ps1 — 本机客服站看护：8899 没响应就拉起来（给计划任务用）
# 计划任务每 5 分钟跑一次，服务在跑就什么都不做。
$ErrorActionPreference = 'SilentlyContinue'
$Root = Split-Path -Parent $PSScriptRoot
$Health = 'http://127.0.0.1:8899/api/health'
$LogDir = Join-Path $Root 'data\logs'
$ServiceLog = Join-Path $LogDir 'service.log'
$KeepLog = Join-Path $LogDir 'keepalive.log'
if (-not (Test-Path $LogDir)) { New-Item -ItemType Directory -Path $LogDir -Force | Out-Null }

function Test-Local {
  try {
    $r = Invoke-WebRequest $Health -UseBasicParsing -TimeoutSec 3
    return ($r.StatusCode -eq 200)
  } catch { return $false }
}

if (Test-Local) { exit 0 }

$stamp = Get-Date -Format 'yyyy-MM-dd HH:mm:ss'
"[$stamp] 8899 没响应，拉起 node src\server.mjs" | Out-File -Append -Encoding utf8 $KeepLog
$a = '/c', "node src\server.mjs >> `"$ServiceLog`" 2>&1"
Start-Process -FilePath 'cmd.exe' -ArgumentList $a -WorkingDirectory $Root -WindowStyle Hidden | Out-Null
for ($i = 0; $i -lt 40; $i++) {
  Start-Sleep -Milliseconds 500
  if (Test-Local) {
    "$(Get-Date -Format 'yyyy-MM-dd HH:mm:ss') 已起来 ✔" | Out-File -Append -Encoding utf8 $KeepLog
    exit 0
  }
}
"$(Get-Date -Format 'yyyy-MM-dd HH:mm:ss') 20 秒内没起来，看 data\logs\service.log" | Out-File -Append -Encoding utf8 $KeepLog
exit 1
