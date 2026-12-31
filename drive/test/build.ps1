# Builds the program, its menu and its screens, and sticks them together: drive\out\setup.exe and portable.exe.
param([string]$Version = '0.1.0')
$ErrorActionPreference = 'Stop'; Set-Location (Join-Path $PSScriptRoot '..\..')
$pages = Start-Process npx.cmd 'vite build -c drive/ui/vite.config.ts --logLevel error' -NoNewWindow -PassThru; $null = $pages.Handle
cmake -S drive -B build -A x64 "-DCMAKE_TOOLCHAIN_FILE=$env:VCPKG_INSTALLATION_ROOT\scripts\buildsystems\vcpkg.cmake" -DVCPKG_TARGET_TRIPLET=x64-windows-static "-DVERSION=$Version"; if ($LASTEXITCODE) { throw 'cmake' }
cmake --build build --config Release --parallel; if ($LASTEXITCODE) { throw 'build' }
$pages.WaitForExit(); if ($pages.ExitCode) { throw 'pages' }
# What this build is, and the licences of what is linked into it, travel with the screens.
New-Item -ItemType Directory ui\dist -Force | Out-Null; node scripts/build-facts.mjs; $facts = Get-Content ui\dist\build.json -Raw -Encoding utf8 | ConvertFrom-Json; $facts.version = $Version; $facts | ConvertTo-Json -Compress | Set-Content drive\ui\dist\build.json -Encoding utf8NoBOM
$notices = foreach ($f in @(Get-ChildItem build\vcpkg_installed\x64-windows-static\share\*\copyright) + @(Get-Item build\_deps\webview2-src\LICENSE.txt)) { "==== $($f.Directory.Name)"; Get-Content $f -Raw }; $notices | Set-Content drive\ui\dist\notices.txt -Encoding utf8NoBOM
$kit = Get-ChildItem 'C:\Program Files (x86)\Windows Kits\10\bin' -Recurse -Filter makeappx.exe | Where-Object FullName -match '\\x64\\' | Sort-Object FullName | Select-Object -Last 1
Remove-Item drive\out, build\menu-pack -Recurse -Force -ErrorAction SilentlyContinue; New-Item -ItemType Directory drive\out\extra, build\menu-pack | Out-Null
(Get-Content drive\app\menu\AppxManifest.xml -Raw).Replace('@VERSION@', $Version) | Set-Content build\menu-pack\AppxManifest.xml; Copy-Item drive\app\logo.png build\menu-pack; Copy-Item drive\app\logo.png, build\Release\menu.dll drive\out\extra
& $kit.FullName pack /o /nv /d build\menu-pack /p drive\out\extra\menu.msix | Out-Null; if ($LASTEXITCODE) { throw 'menu package' }
foreach ($kind in 'setup', 'portable') { node drive/pack.mjs 'build/Release/Material Storage Drive.exe' "drive/out/$kind.exe" $kind $Version drive/ui/dist=ui/ drive/out/extra=; if ($LASTEXITCODE) { throw 'pack' } }
