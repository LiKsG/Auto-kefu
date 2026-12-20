# tools/totp.ps1 — 生成后台 6 位动态码（TOTP，30 秒一换）
# 密钥来自 .env 的 ADMIN_TOTP_SECRET（和服务端同一个），所以本机生成的码服务器认。
$ErrorActionPreference = 'Stop'
$Root = Split-Path -Parent $PSScriptRoot
$EnvFile = Join-Path $Root '.env'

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
$secret = ($envMap['ADMIN_TOTP_SECRET'] + '').Trim().ToUpper()
if (-not $secret) { Write-Host 'ERROR: .env 里没有 ADMIN_TOTP_SECRET' -ForegroundColor Red; Read-Host '回车关闭'; exit 2 }

# base32 解码
$alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'
$bits = ''
foreach ($ch in $secret.ToCharArray()) {
  $idx = $alphabet.IndexOf($ch)
  if ($idx -lt 0) { continue }
  $bits += [Convert]::ToString($idx, 2).PadLeft(5, '0')
}
$bytes = New-Object System.Collections.Generic.List[byte]
for ($i = 0; $i + 8 -le $bits.Length; $i += 8) {
  $bytes.Add([Convert]::ToByte($bits.Substring($i, 8), 2))
}
$key = $bytes.ToArray()

# 时间片（30 秒）
$unix = [DateTimeOffset]::UtcNow.ToUnixTimeSeconds()
$counter = [int64][Math]::Floor($unix / 30)
$cb = [BitConverter]::GetBytes($counter)
[Array]::Reverse($cb)

$hmac = New-Object System.Security.Cryptography.HMACSHA1 -ArgumentList (, $key)
$hash = $hmac.ComputeHash($cb)
$offset = $hash[$hash.Length - 1] -band 0x0f
$bin = ([int64]($hash[$offset] -band 0x7f) * 16777216) +
       ([int64]$hash[$offset + 1] * 65536) +
       ([int64]$hash[$offset + 2] * 256) +
       [int64]$hash[$offset + 3]
$code = ($bin % 1000000).ToString('000000')
$left = 30 - ($unix % 30)

Write-Host ''
Write-Host '  ==========================================' -ForegroundColor DarkGray
Write-Host '   客服后台 · 动态码（30 秒一换）' -ForegroundColor Cyan
Write-Host '   注意：这是后台专用的码，不是「示例AI·登录码」那个窗口的码' -ForegroundColor Yellow
Write-Host '   登录网址：https://admin.example.com/admin.html' -ForegroundColor DarkGray
Write-Host '  ==========================================' -ForegroundColor DarkGray
Write-Host ''
Write-Host ('   动态码：' + $code.Substring(0, 3) + ' ' + $code.Substring(3)) -ForegroundColor Green
Write-Host ('   还有 ' + $left + ' 秒失效') -ForegroundColor DarkGray
Write-Host ''
try { Set-Clipboard -Value $code; Write-Host '   （已复制到剪贴板，直接粘到后台登录框）' -ForegroundColor DarkGray } catch {}
