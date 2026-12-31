# Builds the program, its menu and its screens, and sticks them together: drive\out\setup.exe and portable.exe.
param([string]$Version = '0.1.0')
$ErrorActionPreference = 'Stop'; Set-Location (Join-Path $PSScriptRoot '..\..')
$pages = Start-Process npx.cmd 'vite build -c drive/ui/vite.config.ts --logLevel error' -NoNewWindow -PassThru; $null = $pages.Handle
cmake -S drive -B build -A x64 "-DCMAKE_TOOLCHAIN_FILE=$env:VCPKG_INSTALLATION_ROOT\scripts\buildsystems\vcpkg.cmake" -DVCPKG_TARGET_TRIPLET=x64-windows-static "-DVERSION=$Version"; if ($LASTEXITCODE) { throw 'cmake' }
# The menu first: it travels inside the program, once for each kind of processor. Its version is raised by hand, only when the menu changes.
$kit = Get-ChildItem 'C:\Program Files (x86)\Windows Kits\10\bin' -Recurse -Filter makeappx.exe | Where-Object FullName -match '\\x64\\' | Sort-Object FullName | Select-Object -Last 1
Remove-Item drive\out -Recurse -Force -ErrorAction SilentlyContinue; New-Item -ItemType Directory drive\out\extra | Out-Null; $own = (Get-Content drive\app\menu\version.txt -Raw).Trim(); Copy-Item drive\app\logo.png drive\out\extra
foreach ($kind in 'x64', 'arm64') {
  cmake -S drive/app/menu -B build/menu-$kind -A $kind; if ($LASTEXITCODE) { throw "menu for $kind" }; cmake --build build/menu-$kind --config Release --parallel; if ($LASTEXITCODE) { throw "menu for $kind" }
  $in = "build\menu-$kind\pack"; Remove-Item $in -Recurse -Force -ErrorAction SilentlyContinue; New-Item -ItemType Directory $in | Out-Null; Copy-Item drive\app\logo.png, build\menu-$kind\Release\menu.dll $in; Copy-Item build\menu-$kind\Release\none.exe $in\menu.exe; Copy-Item build\menu-$kind\Release\menu.dll "drive\out\extra\$(if ($kind -eq 'x64') { 'menu.dll' } else { 'menu-arm64.dll' })"
  # An older one too, for a test: what someone has already goes on working.
  foreach ($v in '0.9.0.0', $own) { (Get-Content drive\app\menu\AppxManifest.xml -Raw).Replace('@VERSION@', $v).Replace('ProcessorArchitecture="x64"', "ProcessorArchitecture=`"$kind`"") | Set-Content $in\AppxManifest.xml; & $kit.FullName pack /o /d $in /p "build\menu-$kind$(if ($v -ne $own) { '-old' }).msix" | Out-Null; if ($LASTEXITCODE) { throw 'menu package' } }
}
cmake --build build --config Release --parallel; if ($LASTEXITCODE) { throw 'build' }
$pages.WaitForExit(); if ($pages.ExitCode) { throw 'pages' }
# What this build is, and the licences of what is linked into it, travel with the screens.
New-Item -ItemType Directory ui\dist -Force | Out-Null; node scripts/build-facts.mjs; $facts = Get-Content ui\dist\build.json -Raw -Encoding utf8 | ConvertFrom-Json; $facts.version = $Version; $facts | ConvertTo-Json -Compress | Set-Content drive\ui\dist\build.json -Encoding utf8NoBOM
# The two programs for VPN files are the ones that vpn/release.json names, each checked against its sum.
node desktop/scripts/get-vpn.mjs win32-x64; if ($LASTEXITCODE) { throw 'vpn' }; New-Item -ItemType Directory drive\out\extra\vpn -Force | Out-Null; Copy-Item desktop\app-vpn\*.exe drive\out\extra\vpn
$notices = foreach ($f in @(Get-ChildItem build\vcpkg_installed\x64-windows-static\share\*\copyright) + @(Get-Item build\_deps\webview2-src\LICENSE.txt)) { "==== $($f.Directory.Name)"; Get-Content $f -Raw }; $notices = @($notices) + '==== The programs for VPN files' + (Get-Content desktop\app-vpn\LICENCES.txt -Raw); $notices | Set-Content drive\ui\dist\notices.txt -Encoding utf8NoBOM; node scripts/licences.mjs drive/ui/dist/licences.txt; if ($LASTEXITCODE) { throw 'licences' }
foreach ($kind in 'setup', 'portable') { node drive/pack.mjs 'build/Release/Material Storage Drive.exe' "drive/out/$kind.exe" $kind $Version drive/ui/dist=ui/ drive/out/extra=; if ($LASTEXITCODE) { throw 'pack' } }
# The small installer that fetches the newest setup, and the same without a window for the test after the release.
$net = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319'; node drive/online/make.mjs build/online $Version; if ($LASTEXITCODE) { throw 'online' }
$with = '/nologo', '/langversion:5', '/platform:anycpu', '/optimize+', "/lib:$net\WPF", '/r:System.dll', '/r:System.Core.dll', '/r:System.Web.Extensions.dll', '/r:System.Xaml.dll', '/r:PresentationCore.dll', '/r:PresentationFramework.dll', '/r:WindowsBase.dll', '/r:System.IO.Compression.dll', '/r:System.IO.Compression.FileSystem.dll'
& "$net\csc.exe" @with /target:winexe /out:drive\out\online.exe /win32icon:desktop\build\icon.ico /win32manifest:build\online\app.manifest '/resource:desktop\build\icon.png,logo.png' build\online\Fetch.cs build\online\Window.cs build\online\Version.cs; if ($LASTEXITCODE) { throw 'online installer' }
New-Item -ItemType Directory build\check -Force | Out-Null; & "$net\csc.exe" @with /define:TEST /target:exe /out:build\check\online-check.exe build\online\Fetch.cs build\online\Check.cs; if ($LASTEXITCODE) { throw 'online check' }
if ((Get-Item drive\out\online.exe).Length -gt 1MB) { throw 'The online installer has to stay small.' }
