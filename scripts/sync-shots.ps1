# tools/sync-shots.ps1 — 把本机 shots\ 里的配图同步到服务器（同名覆盖，改完即时生效）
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
$SrcDir = Join-Path $Root 'assets\shots'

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
if (-not (Test-Path $SrcDir)) { Write-Host "ERROR: 找不到 $SrcDir" -ForegroundColor Red; exit 2 }

$files = Get-ChildItem $SrcDir -File
if ($files.Count -eq 0) { Write-Host '本机 shots\ 里没有文件' -ForegroundColor Yellow; exit 0 }

Write-Host ("本地配图 " + $files.Count + " 个，正在同步…")
# 只同步 shots\ 顶层文件，不递归子目录（2026-12-05 实跑时 scp -r 把 shots\qa\layout 一起推到了线上）。
# shots\ 下有子目录就跳过并提示——测试截图、脚本这类东西不该进线上配图库。
$dirs = @(Get-ChildItem $SrcDir -Directory)
if ($dirs.Count -gt 0) {
  Write-Host ("跳过子目录（不上传）：" + ($dirs.Name -join '、')) -ForegroundColor Yellow
}
$target = "$user@$VpsHost"
$scp = @('-i', $KeyFile, '-o', 'BatchMode=yes', '-o', 'IdentitiesOnly=yes', '-o', "UserKnownHostsFile=$KnownHosts", '-o', 'StrictHostKeyChecking=yes', '-P', $port)
foreach ($f in $files) {
  & scp @scp $f.FullName "${target}:/opt/exampleai-kefu/assets/shots/$($f.Name)"
  if ($LASTEXITCODE -ne 0) { Write-Host ("同步失败：" + $f.Name + "（看上面的报错）") -ForegroundColor Red; exit 1 }
}

$ssh = @('-i', $KeyFile, '-o', 'BatchMode=yes', '-o', 'IdentitiesOnly=yes', '-o', "UserKnownHostsFile=$KnownHosts", '-o', 'StrictHostKeyChecking=yes', '-p', $port)
# 只给顶层文件设 644；不带 -R，免得把子目录也设成 644（没有执行位就进不去了）
& ssh @ssh $target 'find /opt/exampleai-kefu/assets/shots -maxdepth 1 -type f -exec chmod 644 {} +; ls -lt /opt/exampleai-kefu/assets/shots | head -6'

Write-Host ''
Write-Host '完成。shots 里的图不缓存，刷新页面就能看到新图。' -ForegroundColor Green
Write-Host '注意：文件名要跟知识库里引用的路径一致（例如 /shots/netdisk-folders.jpg）。' -ForegroundColor Gray
