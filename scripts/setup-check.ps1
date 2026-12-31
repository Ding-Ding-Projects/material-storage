# Only for a throwaway Windows computer such as a GitHub Actions runner: runs the one-command setup for real.
if (-not $env:GITHUB_ACTIONS) { throw 'This installs the app, so it only runs on a GitHub Actions computer.' }
$ErrorActionPreference = 'Stop'
$setup = [scriptblock]::Create((Get-Content (Join-Path $PSScriptRoot '..\setup.ps1') -Raw))
try { & $setup -Yes -Look 'nice'; throw 'A wrong look was taken.' } catch { if ("$_" -notmatch 'nice|Look') { throw } }
& $setup -Yes -DryRun -Language both
& $setup -Yes -Language yue -Look plain -Start no
$first = Get-Content "$env:APPDATA\Material Storage\first-values.json" -Raw -ErrorAction SilentlyContinue
Write-Host "first values: $first"
$exe = Get-ChildItem "$env:LOCALAPPDATA\MaterialStorage" -Recurse -Filter 'Material Storage.exe' | Select-Object -First 1
if (-not $exe) { throw 'The app is not there.' }
& $setup -Yes -Kind portable -Start no
$kept = Get-Content "$env:APPDATA\Material Storage\setup-values.json" -Raw | ConvertFrom-Json
if ($kept.Language -ne 'yue' -or $kept.Look -ne 'plain') { throw 'The second run did not keep the values.' }
if (-not (Test-Path "$env:LOCALAPPDATA\Programs\Material Storage\Material-Storage-portable.exe")) { throw 'The portable version is not there.' }
Write-Host 'Both runs held.'
exit 0
