# Builds the online installer: one small file that fetches the newest release and installs it.
# It uses the C# compiler that comes with Windows, so there is nothing to download for it.
. (Join-Path $PSScriptRoot 'common.ps1')
$net = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319'
$csc = Join-Path $net 'csc.exe'
if (-not (Test-Path $csc)) { Fail 'The C# compiler of Windows (.NET Framework 4) is not here.' }
$desktop = Join-Path $Root 'desktop'; $from = Join-Path $desktop 'online'; $out = Join-Path $desktop 'release'
$version = (Get-Content (Join-Path $desktop 'package.json') -Raw | ConvertFrom-Json).version
$number = ($version -replace '-.*$', '') + '.0'
$made = Join-Path $out 'online'; New-Item -ItemType Directory -Force $made | Out-Null
$info = Join-Path $made 'Version.cs'
"[assembly: System.Reflection.AssemblyVersion(""$number"")]`n[assembly: System.Reflection.AssemblyFileVersion(""$number"")]" | Set-Content $info -Encoding ascii
$exe = Join-Path $out "Material-Storage-$version-Online-Installer.exe"
Write-Phase 'Building the online installer'
Invoke-Checked 'csc' { & $csc /nologo /langversion:5 /target:winexe /platform:anycpu /optimize+ /warn:4 "/out:$exe" "/lib:$net\WPF" /r:System.dll /r:System.Core.dll /r:System.Xaml.dll /r:PresentationCore.dll /r:PresentationFramework.dll /r:WindowsBase.dll /r:System.IO.Compression.dll /r:System.IO.Compression.FileSystem.dll "/win32icon:$desktop\build\icon.ico" "/win32manifest:$from\app.manifest" "/resource:$desktop\build\icon.png,logo.png" "$from\Fetch.cs" "$from\Window.cs" $info }
# It must fetch the app, never carry it.
$size = (Get-Item $exe).Length
if ($size -gt 2MB) { Fail "The online installer is $size bytes. It must be a small file that fetches the app." }
Write-Ok "$exe ($([Math]::Round($size / 1KB)) KB)"
exit 0
