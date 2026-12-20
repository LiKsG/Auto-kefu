# tools/deploy-service.ps1 - push ./server.mjs to the VPS, validate, restart exampleai-kefu
# usage: powershell -NoProfile -ExecutionPolicy Bypass -File tools\deploy-service.ps1
# notes: the remote gets server.mjs.new first, is syntax-checked as /tmp/kefu-check.mjs
#        (node --check refuses unknown extensions), then old file is backed up to
#        /root/backups/server.mjs-<timestamp>, atomically replaced and the service restarted.
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$m = @{}
foreach ($line in [IO.File]::ReadAllLines((Join-Path $root '.env'))) {
  $t = $line.Trim(); if (-not $t -or $t.StartsWith('#')) { continue }
  $i = $t.IndexOf('='); if ($i -lt 1) { continue }
  $m[$t.Substring(0, $i).Trim()] = $t.Substring($i + 1).Trim()
}
$h = $m['VPS_HOST']; $u = $m['VPS_USER']; $p = $m['VPS_SSH_PORT']; if (-not $p) { $p = '22' }
$key = Join-Path $root 'data\ssh\kefu_vps'
$khSrc = Join-Path $root 'data\ssh\known_hosts'
$kh = Join-Path $env:TEMP 'dsh_kh'
if (-not (Test-Path $key)) { throw "missing ssh key: $key" }
# known_hosts 每次拷到纯英文临时路径再用（沙箱里 ssh 读写不了工作区中文路径）；
# 拷不成就不发版——不能在没有主机校验的情况下往线上推代码。
if (-not (Test-Path $khSrc)) { throw "missing known_hosts: $khSrc" }
Copy-Item $khSrc $kh -Force
if (-not $h -or -not $u) { throw 'VPS_HOST / VPS_USER missing in .env' }

$common = @('-i', $key, '-o', 'BatchMode=yes', '-o', 'IdentitiesOnly=yes', '-o', "UserKnownHostsFile=$kh", '-o', 'StrictHostKeyChecking=accept-new')
$scp = $common + @('-P', $p)
$local = Join-Path $root 'server.mjs'
$localKbApi = Join-Path $root 'kb-api.mjs'
$localGap = Join-Path $root 'kb-gap.mjs'
$localKeys = Join-Path $root 'kb-keys.json'

Write-Host 'local md5 : ' + (Get-FileHash $local -Algorithm MD5).Hash
Write-Host 'uploading server.mjs.new + kb-api.mjs.new + kb-gap.mjs.new ...'
& scp @scp $local "${u}@${h}:/opt/exampleai-kefu/server.mjs.new"
if ($LASTEXITCODE -ne 0) { throw 'scp server.mjs failed' }
if (Test-Path $localKbApi) {
  & scp @scp $localKbApi "${u}@${h}:/opt/exampleai-kefu/kb-api.mjs.new"
  if ($LASTEXITCODE -ne 0) { throw 'scp kb-api.mjs failed' }
}
if (Test-Path $localGap) {
  & scp @scp $localGap "${u}@${h}:/opt/exampleai-kefu/kb-gap.mjs.new"
  if ($LASTEXITCODE -ne 0) { throw 'scp kb-gap.mjs failed' }
}
if (Test-Path $localKeys) {
  & scp @scp $localKeys "${u}@${h}:/opt/exampleai-kefu/kb-keys.json"
  if ($LASTEXITCODE -ne 0) { throw 'scp kb-keys.json failed' }
}

$remote = @'
set -e
cd /opt/exampleai-kefu
TS=$(date +%Y%m%d-%H%M%S)
# 第一步：所有 .new 全部语法校验，任何一个不过就整体退出，线上文件一个都不动
cp server.mjs.new /tmp/kefu-check.mjs
node --check /tmp/kefu-check.mjs
rm -f /tmp/kefu-check.mjs
if [ -f kb-api.mjs.new ]; then
  cp kb-api.mjs.new /tmp/kb-api-check.mjs
  node --check /tmp/kb-api-check.mjs
  rm -f /tmp/kb-api-check.mjs
fi
if [ -f kb-gap.mjs.new ]; then
  cp kb-gap.mjs.new /tmp/kb-gap-check.mjs
  node --check /tmp/kb-gap-check.mjs
  rm -f /tmp/kb-gap-check.mjs
fi
# 第二步：校验全过，先备份再统一替换（多文件不会出现「新的 server + 旧的模块」）
cp -a server.mjs /root/backups/server.mjs-$TS
if [ -f kb-api.mjs.new ]; then
  cp -a kb-api.mjs /root/backups/kb-api.mjs-$TS 2>/dev/null || true
  mv kb-api.mjs.new kb-api.mjs
fi
if [ -f kb-gap.mjs.new ]; then
  cp -a kb-gap.mjs /root/backups/kb-gap.mjs-$TS 2>/dev/null || true
  mv kb-gap.mjs.new kb-gap.mjs
fi
mv server.mjs.new server.mjs
chmod 600 kb-keys.json 2>/dev/null || true
systemctl restart exampleai-kefu
sleep 2
echo -n 'health='; curl -s -o /dev/null -w '%{http_code} ' http://127.0.0.1:8899/api/health
echo -n 'kb-api='; curl -s -o /dev/null -w '%{http_code} ' http://127.0.0.1:8899/v1/kb/health
echo -n 'root='; curl -s -o /dev/null -w '%{http_code} ' http://127.0.0.1:8899/
echo -n 'pan='; curl -s -o /dev/null -w '%{http_code} ' http://127.0.0.1:8899/go/pan
echo
echo -n 'remote md5: '; md5sum server.mjs kb-api.mjs kb-gap.mjs 2>/dev/null
systemctl is-active exampleai-kefu
'@

Write-Host 'deploy + restart ...'
# 远端 systemctl 的 warning 会走 stderr，别让 ErrorActionPreference 把它当成失败
$ErrorActionPreference = 'Continue'
$out = & ssh @common -p $p "${u}@${h}" $remote 2>&1
$code = $LASTEXITCODE
$out | ForEach-Object { Write-Host $_ }
$ErrorActionPreference = 'Stop'
if ($code -ne 0) { throw "remote deploy failed (exit $code)" }
