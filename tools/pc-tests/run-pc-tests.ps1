<#
orOS weekly PC tests (A5, Chris 2026-12-24 "Yes, PC and Actions").
Keep this file ASCII only: Windows PowerShell 5.1 reads a file without a
BOM as ANSI, and one curly quote ends a string (first run, 2026-12-26).

Run on Chris's Windows PC by the weekly Remote Control session:
  powershell -NoProfile -ExecutionPolicy Bypass -File run-pc-tests.ps1

What it does, and the rules it keeps:
  - works only in %USERPROFILE%\Dev\orOS-tests (never Documents, Desktop,
    Music...: Proton Drive backs those up); each run's files are removed at
    the end, only reports\<date>.md stays (the last 8)
  - orOS Drive: READ ONLY. The installed version against the latest
    release, the app's own summary (state, held deletions, update), the
    size of its Trash and cache, free space on the disk. It never
    installs, stops, signs in or changes anything of the real app.
  - REAPER: Studio's "Save to REAPER" output (the real studio/rpp.js from
    orOS main, see reaper-pack.js) opened in a SECOND REAPER instance
    (-newinst) by check.lua, which checks every effect, value, lane,
    folder and send, saves REAPER's own copy in the run folder and quits
    that instance; then Studio reads REAPER's copy back. Only NULL JSFX
    CLAP effects, no media, no other project is touched. A REAPER that
    is already open stays as it is.
  - Node: the one on PATH, else the official Windows zip from nodejs.org
    (SHA-256 checked) kept in Dev\orOS-tests\_tools.
Exit code 0 when everything passed, 1 otherwise; the report says what.
#>
param(
  [string]$Root = (Join-Path $env:USERPROFILE 'Dev\orOS-tests'),
  [string]$Ref = 'main',
  [int]$ReaperSeconds = 180
)
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

foreach ($bad in 'Documents', 'Desktop', 'Downloads', 'Music', 'Pictures', 'Videos') {
  if ($Root -like (Join-Path $env:USERPROFILE "$bad*")) { throw "refusing to work under $bad ($Root)" }
}
$stamp = Get-Date -Format 'yyyy-MM-dd_HHmm'
$run = Join-Path $Root "run-$stamp"
$reports = Join-Path $Root 'reports'
New-Item -ItemType Directory -Force $run, $reports, (Join-Path $Root '_tools') | Out-Null

$lines = New-Object System.Collections.Generic.List[string]
$fails = 0
function Say($s) { $lines.Add($s); Write-Host $s }
function Fail($s) { $script:fails++; Say "- FAIL $s" }
function Ok($s) { Say "- ok $s" }
function Note($s) { Say "- note $s" }
Say "# orOS PC tests $stamp"
Say ''
Say "Windows $([Environment]::OSVersion.Version), PowerShell $($PSVersionTable.PSVersion)"

# ---------- orOS Drive (read only) ----------
Say ''
Say '## orOS Drive'
try {
  $latest = (Invoke-RestMethod 'https://api.github.com/repos/koulaxizis/oros-drive/releases/latest' -Headers @{ 'User-Agent' = 'oros-pc-tests' }).tag_name.TrimStart('v')
  $exe = Join-Path $env:LOCALAPPDATA 'Programs\orOS Drive\orosdrive.exe'
  if (Test-Path $exe) {
    $ver = (& $exe version) -join ' '
    if ($ver -match [regex]::Escape($latest)) { Ok "installed $ver (latest $latest)" } else { Note "installed '$ver', latest release is $latest (the app offers its own update)" }
  } else { Fail "not installed at $exe" }
  $cfg = Join-Path $env:APPDATA 'orOS Drive'
  $inst = Join-Path $cfg 'instance.json'
  if (Test-Path $inst) {
    $i = Get-Content $inst -Raw | ConvertFrom-Json
    # Windows PowerShell 5.1 drops a Cookie header (its cookie container
    # wins), so the app's cookie goes in a web session.
    $ws = New-Object Microsoft.PowerShell.Commands.WebRequestSession
    $ws.Cookies.Add((New-Object System.Net.Cookie('orosdrive', $i.token, '/', '127.0.0.1')))
    $sum = Invoke-RestMethod "http://127.0.0.1:$($i.port)/api/summary" -WebSession $ws -TimeoutSec 10
    $txt = "state $($sum.state), signed in $($sum.signedIn), unlocked $($sum.unlocked), paused $($sum.paused), folders $($sum.folders), managed $($sum.managed)"
    if ($sum.state -eq 'ok' -or $sum.state -eq 'sync') { Ok $txt } else {
      Fail $txt
      # Say why: the app's own error and every folder that is not ok.
      $st = Invoke-RestMethod "http://127.0.0.1:$($i.port)/api/status" -WebSession $ws -TimeoutSec 10
      if ($st.error) { Say "  - app error: $($st.error)" }
      if ($st.signal) { Say "  - signal: $($st.signal)" }
      foreach ($f in $st.folders.PSObject.Properties) {
        $fs = $f.Value
        if ($fs.state -ne 'ok' -and $fs.state -ne 'paused') { Say "  - folder $($f.Name): $($fs.state) $($fs.error)" }
      }
    }
    if ($sum.held) { Fail "$($sum.held) deletions wait for a yes on the settings page" }
    if ($sum.update) { Note "the app itself offers $($sum.update)" }
  } else { Fail 'the app is not running (no instance.json)' }
  foreach ($d in 'Trash', 'cache') {
    $p = Join-Path $cfg $d
    if (Test-Path $p) {
      $gb = [math]::Round(((Get-ChildItem $p -Recurse -Force -File -ErrorAction SilentlyContinue | Measure-Object Length -Sum).Sum) / 1GB, 2)
      if ($d -eq 'Trash' -and $gb -gt 20) { Fail "Trash holds $gb GB" } else { Ok "$d $gb GB" }
    }
  }
  $c = Get-PSDrive C
  $free = [math]::Round($c.Free / 1GB, 1)
  if ($free -lt 20) { Fail "C: has $free GB free" } else { Ok "C: $free GB free" }
} catch { Fail "Drive check: $($_.Exception.Message)" }

# ---------- Node ----------
function Get-Node {
  $n = Get-Command node -ErrorAction SilentlyContinue
  if ($n) { return $n.Source }
  $tools = Join-Path $Root '_tools'
  $have = Get-ChildItem $tools -Filter 'node-v*-win-x64' -Directory -ErrorAction SilentlyContinue | Select-Object -Last 1
  if ($have) { return (Join-Path $have.FullName 'node.exe') }
  $idx = Invoke-RestMethod 'https://nodejs.org/dist/index.json'
  $v = ($idx | Where-Object { $_.lts -and $_.version -like 'v22.*' } | Select-Object -First 1).version
  $zip = "node-$v-win-x64.zip"
  # A zip left by an earlier run is checked like a new one.
  if (-not (Test-Path (Join-Path $tools $zip))) { Invoke-WebRequest "https://nodejs.org/dist/$v/$zip" -OutFile (Join-Path $tools $zip) -UseBasicParsing }
  $sums = (Invoke-WebRequest "https://nodejs.org/dist/$v/SHASUMS256.txt" -UseBasicParsing).Content
  $want = ($sums -split "`n" | Where-Object { $_ -match "  $([regex]::Escape($zip))$" }) -replace '\s.*$', ''
  $got = (Get-FileHash (Join-Path $tools $zip) -Algorithm SHA256).Hash.ToLower()
  if (-not $want -or $got -ne $want.Trim().ToLower()) { Remove-Item (Join-Path $tools $zip); throw "node zip checksum does not match" }
  Expand-Archive (Join-Path $tools $zip) -DestinationPath $tools
  Remove-Item (Join-Path $tools $zip)
  return (Join-Path $tools "node-$v-win-x64\node.exe")
}

# ---------- REAPER round trip ----------
Say ''
Say '## REAPER round trip (Studio -> REAPER -> Studio)'
try {
  $node = Get-Node
  Say "Node $(& $node --version)"
  $src = Join-Path $run 'src'
  $raw = "https://raw.githubusercontent.com/koulaxizis/oros/$Ref"
  $tool = Join-Path $src 'tools\pc-tests'
  New-Item -ItemType Directory -Force $tool | Out-Null
  foreach ($f in 'reaper-pack.js', 'check.lua') { Invoke-WebRequest "$raw/tools/pc-tests/$f" -OutFile (Join-Path $tool $f) -UseBasicParsing }
  $files = (& $node (Join-Path $tool 'reaper-pack.js') files) | Where-Object { $_ }
  foreach ($f in $files) {
    $to = Join-Path $src ($f -replace '/', '\')
    New-Item -ItemType Directory -Force (Split-Path $to) | Out-Null
    Invoke-WebRequest "$raw/$f" -OutFile $to -UseBasicParsing
  }
  $pack = Join-Path $run 'pack'
  $env:OROS_SRC = $src
  $out = (& $node (Join-Path $tool 'reaper-pack.js') make $pack) -join "`n"
  if ($LASTEXITCODE) { throw "making the pack: $out" }
  Ok 'Studio wrote studio.rpp'

  $reaper = $null
  foreach ($k in 'HKLM:\SOFTWARE\REAPER', 'HKCU:\SOFTWARE\REAPER', 'HKLM:\SOFTWARE\WOW6432Node\REAPER') {
    $p = (Get-ItemProperty $k -ErrorAction SilentlyContinue).'(default)'
    if ($p -and (Test-Path (Join-Path $p 'reaper.exe'))) { $reaper = Join-Path $p 'reaper.exe'; break }
  }
  foreach ($p in "$env:ProgramFiles\REAPER (x64)\reaper.exe", "$env:ProgramFiles\REAPER\reaper.exe") { if (-not $reaper -and (Test-Path $p)) { $reaper = $p } }
  if (-not $reaper) { throw 'REAPER not found' }
  $lua = Join-Path $pack 'check.lua'
  $proc = Start-Process $reaper -ArgumentList '-newinst', '-nosplash', "`"$lua`"" -PassThru
  $report = Join-Path $pack 'report.txt'
  for ($s = 0; $s -lt $ReaperSeconds -and -not (Test-Path $report); $s++) { Start-Sleep 1 }
  if (-not (Test-Path $report)) {
    Fail "REAPER wrote no report in $ReaperSeconds s (did it run check.lua from the command line?)"
  } else {
    $r = Get-Content $report
    if ($r[0] -eq 'ok') { Ok "REAPER read everything Studio wrote ($($r[1]))" } else { Fail "REAPER: $($r[0])"; $r | Select-Object -Skip 1 | Where-Object { $_ -like 'FAIL*' } | ForEach-Object { Say "  - $_" } }
  }
  # Only the instance this script started, and only if it did not quit.
  if (-not $proc.WaitForExit(30000)) { Stop-Process -Id $proc.Id -Force; Say '- note: the test instance of REAPER had to be closed' }
  if (Test-Path (Join-Path $pack 'reaper.rpp')) {
    $b = (& $node (Join-Path $tool 'reaper-pack.js') back $pack) -join "`n"
    if ($LASTEXITCODE) { Fail "Studio reading REAPER's save:"; $b -split "`n" | ForEach-Object { Say "  - $_" } } else { Ok "Studio read REAPER's save back, nothing lost" }
  } elseif (Test-Path $report) { Fail 'REAPER saved no reaper.rpp' }
} catch { Fail "REAPER round trip: $($_.Exception.Message)" }

# ---------- Report and clean-up ----------
Say ''
Say $(if ($fails) { "**$fails failed**" } else { '**All passed**' })
$file = Join-Path $reports "$stamp.md"
[IO.File]::WriteAllLines($file, $lines, (New-Object Text.UTF8Encoding $false))
Remove-Item $run -Recurse -Force -ErrorAction SilentlyContinue
Get-ChildItem $reports -Filter '*.md' | Sort-Object Name -Descending | Select-Object -Skip 8 | Remove-Item -Force
Write-Host "report: $file"
exit $(if ($fails) { 1 } else { 0 })
