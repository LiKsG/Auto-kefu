# tools/sync-pages.ps1 — 同步客服前端页面（site\*.html + sw.js / manifest）到服务器
# 只同步前端文件；知识库另有 更新知识库.bat
# 用法：powershell -NoProfile -ExecutionPolicy Bypass -File tools\sync-pages.ps1 [-IncludeAdmin]
#   默认跳过 admin.html（服务器维护版，别用本地旧版覆盖）；
#   确认本机 site\admin.html 就是这次要发的那份时，才加 -IncludeAdmin 一起传。
param([switch]$IncludeAdmin)
$ErrorActionPreference = 'Stop'
$Root = Split-Path -Parent $PSScriptRoot
$EnvFile = Join-Path $Root '.env'
$KeyFile = Join-Path $Root 'data\ssh\kefu_vps'
# known_hosts 不能直接用工作区那份：路径带中文、ssh 在沙箱里也写不了 data\ssh（2026-12-04 发版踩到）。
# 每次拷到纯英文的临时路径再用——同一份密钥，主机校验不放松（仍是 StrictHostKeyChecking=yes）。
$KnownHosts = Join-Path $env:TEMP 'dsh_kh'
# 源文件缺失就中止：不能在没有主机校验的情况下往线上推页面（与 deploy-service.ps1 一致）
$KnownHostsSrc = Join-Path $Root 'data\ssh\known_hosts'
if (-not (Test-Path $KnownHostsSrc)) { throw "missing known_hosts: $KnownHostsSrc" }
Copy-Item $KnownHostsSrc $KnownHosts -Force
$SiteDir = Join-Path $Root 'web'

function Read-EnvFile([string]$path) {
  $map = @{}
  if (-not (Test-Path $path)) { return $map }
  foreach ($line in [IO.File]::ReadAllLines($path)) {
    $t = $line.Trim()
    if (-not $t -or $t.StartsWith('#')) { continue }
    $i = $t.IndexOf('=')
    if ($i -lt 1) { continue }
    $map[$t.Substring(0, $i).Trim()] = $t.Substring($i + 1).Trim()
  }
  return $map
}

$envMap = Read-EnvFile $EnvFile
$VpsHost = $envMap['VPS_HOST']; $user = $envMap['VPS_USER']
$port = if ($envMap['VPS_SSH_PORT']) { $envMap['VPS_SSH_PORT'] } else { '22' }
if (-not $VpsHost -or -not $user) { Write-Host 'ERROR: .env 里缺 VPS_HOST / VPS_USER' -ForegroundColor Red; exit 2 }

$files = Get-ChildItem $SiteDir -File | Where-Object {
  ($_.Name -match '\.(html|js|webmanifest)$') -and ($_.Name -ne 'admin.html' -or $IncludeAdmin)  # 默认跳过 admin.html（服务器维护版）；-IncludeAdmin 才一起传
}
if ($files.Count -eq 0) { Write-Host 'site\ 里没有 html' -ForegroundColor Yellow; exit 0 }

Write-Host ("同步 " + ($files.Name -join '、'))
$target = "$user@$VpsHost"
$scp = @('-i', $KeyFile, '-o', 'BatchMode=yes', '-o', 'IdentitiesOnly=yes', '-o', "UserKnownHostsFile=$KnownHosts", '-o', 'StrictHostKeyChecking=yes', '-P', $port)

foreach ($f in $files) {
  & scp @scp $f.FullName "${target}:/opt/exampleai-kefu/web/$($f.Name)"
  if ($LASTEXITCODE -ne 0) { Write-Host ("失败：" + $f.Name) -ForegroundColor Red; exit 1 }
}

$ssh = @('-i', $KeyFile, '-o', 'BatchMode=yes', '-o', 'IdentitiesOnly=yes', '-o', "UserKnownHostsFile=$KnownHosts", '-o', 'StrictHostKeyChecking=yes', '-p', $port)
& ssh @ssh $target 'chmod 644 /opt/exampleai-kefu/web/*.html; ls -l /opt/exampleai-kefu/web/*.html'

Write-Host ''
Write-Host '完成。页面文件即时生效，浏览器 Ctrl+F5 强刷即可。' -ForegroundColor Green
