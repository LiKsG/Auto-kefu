# tools/sync-kb-api.ps1 — 知识库对外 API 同步到服务器
#
# 做三件事：
#   1) 把 kb-keys.json（发 Key / 停用后的最新版）推到服务器，改完即时生效，不用重启；
#   2) 把 web/kb-api.html（对接文档）推上去；
#   3) 如果 kb-api.mjs 变了，一起推上去并重启 exampleai-kefu（约 2 秒）。
#
# 用法：powershell -NoProfile -ExecutionPolicy Bypass -File tools\sync-kb-api.ps1
# 发完 Key（tools\kb-key.mjs create）后跑一次这个，友商那边就能用了。

$ErrorActionPreference = 'Stop'
$Root = Split-Path -Parent $PSScriptRoot
$EnvFile = Join-Path $Root '.env'
$KeyFile = Join-Path $Root 'data\ssh\kefu_vps'
# known_hosts 不能直接用工作区那份：路径带中文、ssh 在沙箱里也写不了 data\ssh（2026-12-04 发版踩到）。
# 每次拷到纯英文的临时路径再用——同一份密钥，主机校验不放松（仍是 StrictHostKeyChecking=yes）。
# 拷不成（源文件缺失、临时目录写不了）就直接停，不带着「没有主机校验」去连服务器。
$KhSrc = Join-Path $Root 'data\ssh\known_hosts'
if (-not (Test-Path $KhSrc)) { Write-Host 'ERROR: 找不到 data\ssh\known_hosts（主机校验不能放松，先补上再同步）' -ForegroundColor Red; exit 2 }
$KnownHosts = Join-Path $env:TEMP 'dsh_kh'
Copy-Item $KhSrc $KnownHosts -Force
$RemoteDir = '/opt/exampleai-kefu'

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
if (-not (Test-Path $KeyFile)) { Write-Host 'ERROR: 找不到 SSH 私钥 data\ssh\kefu_vps' -ForegroundColor Red; exit 2 }

$target = "$user@$VpsHost"
$common = @('-i', $KeyFile, '-o', 'BatchMode=yes', '-o', 'IdentitiesOnly=yes', '-o', "UserKnownHostsFile=$KnownHosts", '-o', 'StrictHostKeyChecking=yes')
$scp = $common + @('-P', $port)
$ssh = $common + @('-p', $port)

$localModule = Join-Path $Root 'src\kb-api.mjs'
$localKeys = Join-Path $Root 'data\kb-keys.json'
$localDoc = Join-Path $Root 'web\kb-api.html'

if (-not (Test-Path $localModule)) { Write-Host 'ERROR: 找不到 kb-api.mjs' -ForegroundColor Red; exit 2 }
if (-not (Test-Path $localKeys)) { Write-Host 'WARN: 还没有 kb-keys.json，先 node tools\kb-key.mjs create --name "友商A"' -ForegroundColor Yellow }

$localMd5 = (Get-FileHash $localModule -Algorithm MD5).Hash
$remoteMd5 = (& ssh @ssh $target "md5sum $RemoteDir/kb-api.mjs 2>/dev/null | cut -d' ' -f1") -join ''
$moduleChanged = ($remoteMd5.Trim().ToUpper() -ne $localMd5.ToUpper())
Write-Host ("kb-api.mjs 本机 MD5=" + $localMd5 + "  服务器=" + ($(if ($remoteMd5) { $remoteMd5 } else { '(还没有)' })))
Write-Host ("模块" + $(if ($moduleChanged) { '有变化，会上传并重启（约 2 秒）' } else { '没变化，跳过重启' }))

Write-Host '上传 kb-api.mjs / kb-keys.json / kb-api.html …'
if ($moduleChanged) {
  & scp @scp $localModule "${target}:$RemoteDir/kb-api.mjs.new"
  if ($LASTEXITCODE -ne 0) { Write-Host '上传 kb-api.mjs 失败' -ForegroundColor Red; exit 1 }
}
if (Test-Path $localKeys) {
  & scp @scp $localKeys "${target}:$RemoteDir/kb-keys.json"
  if ($LASTEXITCODE -ne 0) { Write-Host '上传 kb-keys.json 失败' -ForegroundColor Red; exit 1 }
}
if (Test-Path $localDoc) {
  & scp @scp $localDoc "${target}:$RemoteDir/web/kb-api.html"
  if ($LASTEXITCODE -ne 0) { Write-Host '上传 kb-api.html 失败' -ForegroundColor Red; exit 1 }
}

$remote = @'
set -e
cd /opt/exampleai-kefu
chmod 600 kb-keys.json 2>/dev/null || true
chmod 644 web/kb-api.html 2>/dev/null || true
if [ -f kb-api.mjs.new ]; then
  cp kb-api.mjs.new /tmp/kb-api-check.mjs
  node --check /tmp/kb-api-check.mjs
  rm -f /tmp/kb-api-check.mjs
  cp -a kb-api.mjs /root/backups/kb-api.mjs-$(date +%Y%m%d-%H%M%S) 2>/dev/null || true
  mv kb-api.mjs.new kb-api.mjs
  systemctl restart exampleai-kefu
  sleep 2
fi
echo -n 'health='; curl -s -o /dev/null -w '%{http_code}\n' http://127.0.0.1:8899/api/health
echo -n 'kb-api='; curl -s --max-time 5 http://127.0.0.1:8899/v1/kb/health
echo
echo -n 'keys='; curl -s -o /dev/null -w '%{http_code}\n' http://127.0.0.1:8899/v1/kb/sections
systemctl is-active exampleai-kefu
'@

Write-Host '服务器处理中 …'
$ErrorActionPreference = 'Continue'
$out = & ssh @ssh $target $remote 2>&1
$code = $LASTEXITCODE
$out | ForEach-Object { Write-Host $_ }
$ErrorActionPreference = 'Stop'
if ($code -ne 0) { Write-Host '服务器处理失败，看上面的报错' -ForegroundColor Red; exit 1 }

Write-Host ''
Write-Host '完成。对外地址：' -ForegroundColor Green
Write-Host '  https://kefu.example.com/v1/kb/health'
Write-Host '  https://kefu.example.com/kb-api.html'
