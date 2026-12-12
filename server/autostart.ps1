# TeXTogether: start the compiler by itself, hidden, every time you sign in to Windows.
# Run by autostart-on.cmd and autostart-off.cmd. Needs no administrator rights.
param([switch]$Off)
$ErrorActionPreference = 'Stop'
$app = Join-Path $env:LOCALAPPDATA 'TeXTogether\compiler'
$link = Join-Path ([Environment]::GetFolderPath('Startup')) 'TeXTogether compiler.lnk'
$port = 4790

# Stop a TeXTogether compiler that is already running (and nothing else that may use the port)
function Stop-Compiler {
  $c = Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1
  if (-not $c) { return }
  $p = Get-CimInstance Win32_Process -Filter "ProcessId=$($c.OwningProcess)"
  if ($p.CommandLine -notmatch 'server\.js"?\s+--local') { throw "Another program is using port $port ($($p.Name))." }
  Stop-Process -Id $p.ProcessId -Force
  Start-Sleep -Seconds 1
}

try {
  if ($Off) {
    Stop-Compiler
    if (Test-Path $link) { Remove-Item $link }
    if (Test-Path $app) { Remove-Item $app -Recurse -Force }
    Write-Host 'Automatic start is off, and the compiler has been stopped.'
    exit 0
  }

  $node = (Get-Command node.exe -ErrorAction SilentlyContinue | Select-Object -First 1).Source
  if (-not $node) { throw 'Node.js is not installed. Get the LTS version from https://nodejs.org/ and run this again.' }

  # A copy of its own, so it keeps working if this folder is moved or deleted
  Stop-Compiler
  New-Item -ItemType Directory -Force $app | Out-Null
  foreach ($f in 'server.js', 'package.json', 'package-lock.json') { Copy-Item (Join-Path $PSScriptRoot $f) $app -Force }
  Write-Host 'Installing...'
  Push-Location $app
  try { & npm.cmd ci --omit=dev --no-audit --no-fund --loglevel=error } finally { Pop-Location }
  if ($LASTEXITCODE -ne 0) { throw 'npm could not install the compiler. Check the internet connection and run this again.' }

  # conhost --headless runs a console program without a window
  $s = (New-Object -ComObject WScript.Shell).CreateShortcut($link)
  $s.TargetPath = Join-Path $env:SystemRoot 'System32\conhost.exe'
  $s.Arguments = "--headless `"$node`" server.js --local"
  $s.WorkingDirectory = $app
  $s.Description = 'TeXTogether: compile LaTeX on this computer'
  $s.Save()
  Start-Process $link

  $health = $null
  foreach ($i in 1..30) {
    Start-Sleep -Seconds 1
    try { $health = Invoke-RestMethod "http://127.0.0.1:$port/health" -TimeoutSec 3; if ($health.tex) { break } } catch { }
  }
  if (-not $health) { throw 'The compiler did not start. Run start-local.cmd to see why.' }
  if (-not $health.tex) { throw 'The compiler runs, but LaTeX was not found. Install TeX Live (https://tug.org/texlive/) and restart the computer.' }
  Write-Host "`nDone. The compiler is running ($($health.tex))."
  Write-Host 'From now on it starts by itself when you sign in to Windows. You can close this window.'
  Write-Host 'In TeXTogether, turn on Settings > Compile on this computer (once).'
} catch {
  Write-Host "`nProblem: $($_.Exception.Message)" -ForegroundColor Red
  exit 1
}
