$ErrorActionPreference='Stop'
if ($env:GITHUB_ACTIONS -ne 'true' -or $env:RUNNER_ENVIRONMENT -ne 'github-hosted' -or $env:RUNNER_OS -ne 'Windows') {throw 'CI only'}
$stage=Join-Path $env:RUNNER_TEMP 'eco-browser-check'
$base=Join-Path $env:LOCALAPPDATA 'Programs\Orbita'
New-Item $stage -ItemType Directory | Out-Null
Get-ChildItem $base -File | Copy-Item -Destination $stage
Copy-Item "$base\locales" $stage -Recurse
$res=Join-Path $stage 'resources'
New-Item "$res\app" -ItemType Directory -Force | Out-Null
Copy-Item "$base\resources\*.node" $res
Copy-Item "$base\resources\EcoNetwork.exe" $res
Copy-Item "$base\resources\app.asar" "$res\distribution-test.asar"
Copy-Item source/EcoVodProekt/desktop/test/connection17.cjs "$res\app\index.cjs"
'{"name":"evp-network-test","version":"1.0.0","main":"index.cjs"}' | Set-Content "$res\app\package.json" -Encoding ascii
$p=Start-Process "$stage\Orbita.exe" -ArgumentList "--user-data-dir=$stage\profile" -PassThru
if (!$p.WaitForExit(85000)) {Stop-Process -Id $p.Id;throw 'Network test timed out'}
$message=Get-Content "$res\test-result.txt"
Write-Host $message
if ($p.ExitCode -ne 0 -or $message -notlike 'PASS*') {throw 'Embedded transport failed'}
