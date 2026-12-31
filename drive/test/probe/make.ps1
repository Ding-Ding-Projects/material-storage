$at = "$env:PUBLIC\probe"; Remove-Item $at -Recurse -Force -ErrorAction SilentlyContinue; New-Item -ItemType Directory $at | Out-Null
$kit = Get-ChildItem 'C:\Program Files (x86)\Windows Kits\10\bin' -Recurse -Filter makeappx.exe | Where-Object FullName -match "\\$(if ($env:PROCESSOR_ARCHITECTURE -eq 'ARM64') { 'arm64' } else { 'x64' })\\" | Sort-Object FullName | Select-Object -Last 1
$C = '7C2B6B0E-3B0C-4B5C-9C43-6E1E7A5D0D12'
$com = "<com:Extension Category='windows.comServer'><com:ComServer><com:SurrogateServer DisplayName='probe'><com:Class Id='$C' Path='menu.dll' ThreadingModel='STA' /></com:SurrogateServer></com:ComServer></com:Extension>"
$menu = "<desktop4:Extension Category='windows.fileExplorerContextMenus'><desktop4:FileExplorerContextMenus><desktop5:ItemType Type='*'><desktop5:Verb Id='Probe' Clsid='$C' /></desktop5:ItemType></desktop4:FileExplorerContextMenus></desktop4:Extension>"
$full = "<Capabilities><rescap:Capability Name='runFullTrust' /></Capabilities>"; $out = '<uap10:AllowExternalContent>true</uap10:AllowExternalContent>'
$look = "<uap:VisualElements AppListEntry='none' DisplayName='probe' Description='probe' BackgroundColor='transparent' Square150x150Logo='logo.png' Square44x44Logo='logo.png' />"
function One($n, $app, $ext, $caps, $outside, $deps = '', $pkgExt = '') {
  $d = "$at\$n"; New-Item -ItemType Directory $d | Out-Null; Copy-Item drive\app\logo.png $d; '<html>probe</html>' | Set-Content "$d\index.html"
  @"
<?xml version="1.0" encoding="utf-8"?>
<Package IgnorableNamespaces="uap uap10 rescap com desktop4 desktop5" xmlns="http://schemas.microsoft.com/appx/manifest/foundation/windows10" xmlns:uap="http://schemas.microsoft.com/appx/manifest/uap/windows10" xmlns:uap10="http://schemas.microsoft.com/appx/manifest/uap/windows10/10" xmlns:com="http://schemas.microsoft.com/appx/manifest/com/windows10" xmlns:desktop4="http://schemas.microsoft.com/appx/manifest/desktop/windows10/4" xmlns:desktop5="http://schemas.microsoft.com/appx/manifest/desktop/windows10/5" xmlns:rescap="http://schemas.microsoft.com/appx/manifest/foundation/windows10/restrictedcapabilities">
<Identity Name="MaterialStorage.Probe$n" Publisher="CN=Material Storage, OID.2.25.311729368913984317654407730594956997722=1" Version="1.0.0.0" ProcessorArchitecture="neutral" />
<Properties><DisplayName>probe</DisplayName><PublisherDisplayName>Material Storage</PublisherDisplayName><Logo>logo.png</Logo>$outside</Properties>
<Resources><Resource Language="en-us" /></Resources><Dependencies><TargetDeviceFamily Name="Windows.Desktop" MinVersion="10.0.22000.0" MaxVersionTested="10.0.26100.0" />$deps</Dependencies>
$caps
<Applications><Application Id="Drive" $app>$look<Extensions>$ext</Extensions></Application></Applications>$pkgExt
</Package>
"@ | Set-Content "$d\AppxManifest.xml"
  $r = & $kit.FullName pack /o /nv /d $d /p "$at\$n.msix" 2>&1 | Select-String error; if ($r) { "$n pack: $r" }
}
$exe = "Executable='menu.exe' uap10:TrustLevel='mediumIL' uap10:RuntimeBehavior='win32App'"
One 'A' $exe "$com$menu" $full $out            # as the drive has it
One 'B' '' $menu $full $out                    # no program named at all
One 'C' '' $menu '' $out
One 'D' '' $menu '' ''
One 'E' "StartPage='index.html'" $menu '' ''   # a page as the app
One 'F' "StartPage='index.html'" $menu $full $out
One 'G' "StartPage='index.html'" "$com$menu" $full $out
One 'H' '' "$com$menu" $full $out
One 'I' '' $menu $full ''
One 'J' "StartPage='index.html'" $menu $full ''
icacls $at /grant 'Users:(OI)(CI)RX' /T | Out-Null
