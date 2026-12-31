# Runs the program as another person of this computer, who is no administrator, or one whose programs do not run as one.
# The machine of GitHub does everything as an administrator, and Windows lets those do more. Most people are like these two.
# Meanwhile this script is the administrator of that computer: it does what the story writes into the file "want".
param([string]$Who, [switch]$Administrator, [string]$Story = '')
$at = "C:\$Who"; New-Item -ItemType Directory $at, "$at\pictures" -Force | Out-Null; Copy-Item drive\out\setup.exe, drive\out\portable.exe, drive\test\app.mjs $at; Copy-Item (Get-Command node).Source $at\node.exe; icacls $at /grant 'Users:(OI)(CI)M' | Out-Null
$s = ConvertTo-SecureString ([guid]::NewGuid().ToString('N') + 'aA1!') -AsPlainText -Force; New-LocalUser $Who -Password $s | Out-Null; Add-LocalGroupMember Users $Who -ErrorAction SilentlyContinue; if ($Administrator) { Add-LocalGroupMember Administrators $Who }
$rules = 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Policies\System'; $ps = 'C:\Windows\System32\WindowsPowerShell\v1.0\powershell.exe'; $menu = 'MaterialStorage.DriveMenu'
function All { (& $ps -NoProfile -Command "Get-AppxPackage -AllUsers $menu | ForEach-Object { `$_.PackageFullName + ' ' + ((`$_.PackageUserInformation | ForEach-Object { `$_.UserSecurityId.Username + '=' + `$_.InstallState }) -join ',') }") -join '; ' }
function Sweep { & $ps -NoProfile -Command "Get-AppxPackage -AllUsers $menu | Remove-AppxPackage -AllUsers" }
function Do_($what) {
  switch ($what) {
    'rules refuse' { Set-ItemProperty $rules ConsentPromptBehaviorUser 0 }
    'rules ask' { Set-ItemProperty $rules ConsentPromptBehaviorUser 3 }
    'sweep' { Sweep }
    'old menu' { $r = & $ps -NoProfile -Command "try { Add-AppxPackage -Stage -Path '$((Resolve-Path build\menu-x64-old.msix).Path)' -AllowUnsigned -ErrorAction Stop; 'ok' } catch { `$_.Exception.Message }"; if ($r -ne 'ok') { return "$r" } }
    'let it in' { $exe = "C:\Users\$Who\AppData\Local\Programs\Material Storage Drive\Material Storage Drive.exe"; $p = Start-Process $exe '--menu-for-this-computer' -PassThru -Wait; if ($p.ExitCode) { return "it ended with $($p.ExitCode)" }; $left = Get-ChildItem $env:ProgramFiles -Filter 'Material Storage*'; if ($left) { return "it left $left" } }
    { $_ -in 'vpn stop', 'vpn start' } { $w = $what.Substring(4); $vpn.StandardInput.WriteLine($w); do { $l = $vpn.StandardOutput.ReadLine() } until ($null -eq $l -or $l -eq "did $w"); if ($null -eq $l) { return 'the made-up server is gone' } }
    'nothing left' { "left on this computer: $(All)" | Out-Host }
    default { return "I do not know $what" }
  }; 'ok'
}
# A made-up VPN server, and behind it a host that takes files. Only this script can take the server away.
if ($Story -eq 'vpn') {
  # Its name reads like one at home, and this computer knows it under an address of the outside.
  Add-Content "$env:SystemRoot\System32\drivers\etc\hosts" "`r`n203.0.113.7 nas.local"
  $env:STORAGE_DIR = "$at\host"; $env:PORT = '8791'; $env:OPEN_ACCOUNTS = '1'; $env:ADDRESS = '127.0.0.1'; New-Item -ItemType Directory $env:STORAGE_DIR -Force | Out-Null; $behind = Start-Process node 'host/src/main.js' -NoNewWindow -PassThru -RedirectStandardOutput "$at\host.txt"
  $i = [Diagnostics.ProcessStartInfo]::new($env:VPN_SERVER, '-test.run Serve -test.timeout 0'); $i.UseShellExecute = $false; $i.RedirectStandardInput = $i.RedirectStandardOutput = $true; $i.Environment['FORWARD'] = '127.0.0.1:8791'; $i.Environment['FILE'] = "$at\made-up.conf"; $vpn = [Diagnostics.Process]::Start($i); do { $l = $vpn.StandardOutput.ReadLine() } until ($null -eq $l -or $l -eq 'ready'); if ($null -eq $l) { throw 'the made-up server did not start' }; icacls "$at\made-up.conf" /grant 'Users:R' | Out-Null
  $r = [Security.Cryptography.RSA]::Create(2048); $q = [Security.Cryptography.X509Certificates.CertificateRequest]::new('CN=Made up', $r, 'SHA256', [Security.Cryptography.RSASignaturePadding]::Pkcs1); $q.CertificateExtensions.Add([Security.Cryptography.X509Certificates.X509BasicConstraintsExtension]::new($true, $false, 0, $true)); $q.CreateSelfSigned([DateTimeOffset]::Now.AddDays(-1), [DateTimeOffset]::Now.AddDays(9)).ExportCertificatePem() | Set-Content "$at\ca.crt"
}
Sweep; "== $Who, administrator: $Administrator. The menu before: $(All)"
@"
`$h = [Environment]::GetFolderPath('UserProfile'); `$env:USERPROFILE = `$h; `$env:HOMEPATH = `$h.Substring(2); `$env:LOCALAPPDATA = "`$h\AppData\Local"; `$env:APPDATA = "`$h\AppData\Roaming"; `$env:TEMP = `$env:TMP = "`$h\AppData\Local\Temp"; `$env:USERNAME = '$Who'; `$env:AFTER = ''; `$env:WHERE = 'more'; `$env:ADMIN = '$at'; `$env:STORY = '$Story'; New-Item -ItemType Directory `$env:TEMP -Force | Out-Null
Set-Location $at; .\node.exe app.mjs setup.exe portable.exe pictures; exit `$LASTEXITCODE
"@ | Set-Content $at\go.ps1
$p = Start-Process $ps "-NoProfile -ExecutionPolicy Bypass -Command `"& $at\go.ps1 *> $at\log.txt; exit `$LASTEXITCODE`"" -Credential (New-Object PSCredential $Who, $s) -WorkingDirectory $at -LoadUserProfile -PassThru; $null = $p.Handle
$end = (Get-Date).AddMinutes(10); while (-not $p.HasExited -and (Get-Date) -lt $end) { if (Test-Path $at\want) { Start-Sleep -Milliseconds 100; $w = Get-Content $at\want; Remove-Item $at\want; $r = Do_ $w | Select-Object -Last 1; Set-Content $at\did $r }; Start-Sleep -Milliseconds 200 }
Do_ 'rules ask' | Out-Null; Get-Content $at\log.txt -Encoding Unicode; "The menu after: $(All)"
if ($vpn) { $vpn.Kill(); $behind.Kill(); Get-Content "$at\host.txt" }
New-Item -ItemType Directory pictures -Force | Out-Null; Get-ChildItem $at\pictures\*.png | ForEach-Object { Copy-Item $_ "pictures\$Who-$($_.Name)" }; if (-not (Select-String -Quiet -SimpleMatch 'app: good' $at\log.txt)) { exit 1 }
