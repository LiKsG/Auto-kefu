# tools/upload-kb.ps1 — 把本机 data\knowledge.md 推到服务器并确认热更新生效
# 服务器的服务会自动按 mtime 重读，不需要重启。

$ErrorActionPreference = 'Stop'
$Root = Split-Path -Parent $PSScriptRoot
$EnvFile = Join-Path $Root '.env'
$KeyFile = Join-Path $Root 'data\ssh\kefu_vps'
# known_hosts 不能直接用工作区那份：路径带中文、ssh 在沙箱里也写不了 data\ssh（2026-12-04 发版踩到）。
# 每次拷到纯英文的临时路径再用——同一份密钥，主机校验不放松（仍是 StrictHostKeyChecking=yes）。
# 拷不成（源文件缺失、临时目录写不了）就直接停，不带着「没有主机校验」去连服务器。
$KhSrc = Join-Path $Root 'data\ssh\known_hosts'
if (-not (Test-Path $KhSrc)) { Write-Host 'ERROR: 找不到 data\ssh\known_hosts（主机校验不能放松，先补上再传）' -ForegroundColor Red; exit 2 }
$KnownHosts = Join-Path $env:TEMP 'dsh_kh'
Copy-Item $KhSrc $KnownHosts -Force
$LocalKb = Join-Path $Root 'data\knowledge.md'
$RemoteKb = '/opt/exampleai-kefu/web/knowledge.md'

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
$VpsHost = $envMap['VPS_HOST']
$user = $envMap['VPS_USER']
$port = if ($envMap['VPS_SSH_PORT']) { $envMap['VPS_SSH_PORT'] } else { '22' }
if (-not $VpsHost -or -not $user) { Write-Host 'ERROR: .env 里缺 VPS_HOST / VPS_USER' -ForegroundColor Red; exit 2 }
if (-not (Test-Path $LocalKb)) { Write-Host "ERROR: 找不到 $LocalKb" -ForegroundColor Red; exit 2 }
if (-not (Test-Path $KeyFile)) { Write-Host 'ERROR: 找不到 SSH 私钥 data\ssh\kefu_vps' -ForegroundColor Red; exit 2 }

$localText = [IO.File]::ReadAllText($LocalKb, [Text.Encoding]::UTF8)
$localChars = $localText.Length
Write-Host ("本地知识库：" + $localChars + " 字符")

$target = "$user@$VpsHost"
$commonSsh = @('-i', $KeyFile, '-o', 'BatchMode=yes', '-o', 'IdentitiesOnly=yes', '-o', "UserKnownHostsFile=$KnownHosts", '-o', 'StrictHostKeyChecking=yes', '-p', $port)
$commonScp = @('-i', $KeyFile, '-o', 'BatchMode=yes', '-o', 'IdentitiesOnly=yes', '-o', "UserKnownHostsFile=$KnownHosts", '-o', 'StrictHostKeyChecking=yes', '-P', $port)

Write-Host '上传中…'
& scp @commonScp $LocalKb "${target}:$RemoteKb"
if ($LASTEXITCODE -ne 0) { Write-Host '上传失败（看上面的报错）' -ForegroundColor Red; exit 1 }

$remote = @(
  "chmod 644 $RemoteKb",
  "sleep 1",
  "curl -s --max-time 8 http://127.0.0.1:8899/api/health"
) -join '; '
$body = (& ssh @commonSsh $target $remote) -join ''
if (-not $body) { Write-Host '没拿到 health 响应（服务可能没起）' -ForegroundColor Yellow; exit 1 }

$kb = 0
if ($body -match '"kb":(\d+)') { $kb = [int]$Matches[1] }
Write-Host ("服务器 health：kb=" + $kb + " 字符")
if ($kb -gt 0 -and [math]::Abs($kb - $localChars) -le 5) {
  Write-Host 'OK：已生效，下一句提问就用新内容（热更新，无需重启）' -ForegroundColor Green
  exit 0
}
Write-Host '注意：服务器字数与本地不一致，可能服务刚重启或上传没覆盖成功' -ForegroundColor Yellow
exit 1
