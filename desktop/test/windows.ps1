# Only for a fresh, disposable GitHub-hosted Windows runner.
# Input: an already verified 1.4.3 release EXE and the 1.4.2 setup.
param([Parameter(Mandatory)][string]$Previous, [Parameter(Mandatory)][string]$Installer)
$ErrorActionPreference = 'Stop'
if ($env:GITHUB_ACTIONS -ne 'true' -or $env:RUNNER_ENVIRONMENT -ne 'github-hosted' -or $env:RUNNER_OS -ne 'Windows') {
  throw 'Use an isolated GitHub Windows runner'
}
$base = Join-Path $env:LOCALAPPDATA 'Programs\Orbita'
$exe = Join-Path $base 'Orbita.exe'
$icon = Join-Path $base 'resources\EcoVodProekt.ico'
$data = Join-Path $env:APPDATA 'Orbita'
if ((Test-Path $base) -or (Test-Path $data)) { throw 'Existing installation or profile' }
function Install-EcoPackage([string]$File) {
  $setup = Start-Process -FilePath (Resolve-Path $File).Path -ArgumentList '/S' -Wait -PassThru
  if ($setup.ExitCode -ne 0) { throw "Setup failed $($setup.ExitCode)" }
  if (!(Test-Path $exe)) { throw 'Missing executable' }
  Write-Host "Installed $((Get-Item $exe).VersionInfo.FileVersion)"
}
Install-EcoPackage $Previous
$testData = New-Item -ItemType Directory -Force -Path (Join-Path $data 'data')
$marker = Join-Path $testData.FullName 'keep-test.txt'
Set-Content -LiteralPath $marker -Value 'Preserve during upgrade'
$before = (Get-FileHash $marker).Hash
# Test the new update mechanism against an actual 1.4.2 installation.
# The separate test harness supplies the code missing from pre-1.4.3 clients.
$payload = Join-Path $env:RUNNER_TEMP 'eco-delivery'
& 7z.exe x -y "-o$payload" $Installer | Out-Null
if ($LASTEXITCODE -ne 0) { throw 'Extract failed' }
$dist = (Get-ChildItem -LiteralPath $payload -Filter 'EcoUpdate.exe' -Recurse | Select-Object -First 1).DirectoryName
if (!$dist) { throw 'Missing update payload' }
& node ./source/EcoVodProekt/desktop/test/windows-update.cjs $dist $data $base
if ($LASTEXITCODE -ne 0) { throw 'Automatic delivery failed' }
$automatic = $null
for ($i=0; $i -lt 180; $i++) {
  Start-Sleep -Milliseconds 500
  $automatic = Get-Process -Name Orbita -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowHandle -ne 0 -and $_.Path -eq $exe } | Select-Object -First 1
  if ($automatic) { break }
}
if (!$automatic) { throw 'Automatic restart failed' }
if ((Get-Item $exe).VersionInfo.FileVersion -notlike '1.4.3*') { throw 'Automatic upgrade failed' }
if ((Get-FileHash $marker).Hash -ne $before) { throw 'Data changed during automatic maintenance' }
Write-Host "Automatic restart OK. Preserved marker and verified backup."
Start-Sleep -Seconds 2
Stop-Process -InputObject $automatic
Start-Sleep -Seconds 3
# Also test the hand-installed public wrapper in silent maintenance mode.
Install-EcoPackage $Installer
foreach ($file in 'EcoUpdate.exe','release.json') {
  if ((Get-FileHash (Join-Path $dist $file)).Hash -ne (Get-FileHash (Join-Path $base "resources\distribution\$file")).Hash) { throw "Missing or damaged $file" }
}
if ((Get-FileHash $marker).Hash -ne $before) { throw 'Profile changed during setup' }
if (!(Test-Path $icon)) { throw 'Missing Windows icon' }
if ((Get-Item $exe).VersionInfo.FileVersion -notlike '1.4.3*') { throw 'Wrong version' }
$shell = New-Object -ComObject WScript.Shell
function Test-EcoLinks {
  foreach ($folder in 'Programs','DesktopDirectory') {
    $location = Join-Path ([Environment]::GetFolderPath($folder)) 'ЭкоВодПроект.lnk'
    if (!(Test-Path $location)) { throw "Missing $location" }
    # WScript.Shell uses the system ANSI code page for the .lnk path.
    # Read a byte-identical copy under an ASCII name on English Windows.
    $safe = Join-Path $env:RUNNER_TEMP "$folder.lnk"
    Copy-Item -LiteralPath $location -Destination $safe -Force
    if ((Get-FileHash $location).Hash -ne (Get-FileHash $safe).Hash) { throw 'Copy mismatch' }
    $link = $shell.CreateShortcut($safe)
    $hasIcon = [Text.Encoding]::Unicode.GetString([IO.File]::ReadAllBytes($safe)).Contains("EcoVodProekt.ico")
    Write-Host "Target $($link.TargetPath), Icon data $hasIcon"
    Write-Host "$folder : $($link.IconLocation)"
    if ($link.TargetPath -ne $exe -or ($link.IconLocation -split ',')[0].Trim('"') -ne $icon) {
      throw 'Invalid icon or target'
    }
  }
}
Test-EcoLinks
Add-Type -AssemblyName System.Drawing
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class EcoWin {
  [DllImport("user32.dll", CharSet=CharSet.Unicode)]
  public static extern IntPtr SendMessageTimeout(IntPtr w, uint msg, IntPtr wp, IntPtr lp,
      uint flags, uint timeout, out IntPtr result);
}
'@
function Test-EcoIcon([Drawing.Icon]$Logo,[string]$Source) {
  $bmp = $Logo.ToBitmap()
  $green = $blue = 0
  for ($y=0; $y -lt $bmp.Height; $y++) {
    for ($x=0; $x -lt $bmp.Width; $x++) {
      $c = $bmp.GetPixel($x,$y)
      if ($c.A -lt 128) { continue }
      if ($c.G -gt ($c.R+30) -and $c.G -gt ($c.B+30)) { $green++ }
      if ($c.B -gt ($c.R+40) -and $c.B -gt ($c.G+20)) { $blue++ }
    }
  }
  Write-Host "$Source $($bmp.Width) px. Green pixels $green. Blue pixels $blue. Corner alpha $($bmp.GetPixel(0,0).A)."
  if ($green -lt 5 -or $blue -lt 3 -or $bmp.GetPixel(0,0).A -gt 50) { throw "Unexpected logo in $Source" }
  $bmp.Dispose()
}
Test-EcoIcon ([Drawing.Icon]::ExtractAssociatedIcon($exe)) 'EXE'
Test-EcoIcon ([Drawing.Icon]::new($icon,32,32)) 'ICO'
$program = Start-Process -FilePath $exe -PassThru
try {
  for ($i=0; $i -lt 90; $i++) {
    Start-Sleep -Milliseconds 500
    $program.Refresh()
    if ($program.HasExited) { throw 'Program exited' }
    if ($program.MainWindowHandle -ne 0) { break }
  }
  $hwnd = $program.MainWindowHandle
  Write-Host "Main window $hwnd $($program.MainWindowTitle)"
  if (!$hwnd -or $program.MainWindowTitle -notlike '*ЭкоВодПроект*') { throw 'Main window not ready' }
  foreach ($kind in 0,1) {
    $ptr = [IntPtr]::Zero
    $ok = [EcoWin]::SendMessageTimeout($hwnd,0x7f,[IntPtr]$kind,[IntPtr]::Zero,2,5000,[ref]$ptr)
    if (!$ok -or !$ptr) { throw "WM_GETICON $kind unavailable" }
    Test-EcoIcon ([Drawing.Icon]::FromHandle($ptr)) "Window $kind"
  }
  Test-EcoLinks
  if ((Get-FileHash $marker).Hash -ne $before) { throw 'Missing data after launch' }
} finally {
  if (!$program.HasExited) { Stop-Process -InputObject $program }
}
