# All of it on Windows: the made-up server as an administrator, the program as an ordinary user that is made for this
# and has no administrator's rights. Only for a computer that is thrown away afterwards. Usage: windows.ps1 <program>
param([Parameter(Mandatory)][string]$Program)
$ErrorActionPreference = 'Stop'; $here = $PSScriptRoot; $work = 'C:\ms-vpn-test'; New-Item -ItemType Directory -Force "$work\t" | Out-Null
$bin = 'C:\Program Files\OpenVPN\bin'; $env:OPENVPN = "$bin\openvpn.exe"; & $env:OPENVPN --version | Select-Object -First 1
foreach ($k in 'udp', 'tcp', 'old') { & "$bin\tapctl.exe" create --hwid root\tap0901 --name "ms-$k"; if ($LASTEXITCODE) { throw "No network device for the made-up server ($k)." } }
$node = (Get-Command node).Source
# Windows closes every port of a new network by itself, so the made-up server's own are opened. The program itself needs none.
New-NetFirewallRule -DisplayName 'ms-vpn-test names' -Direction Inbound -Action Allow -Protocol UDP -LocalPort 53 | Out-Null
New-NetFirewallRule -DisplayName 'ms-vpn-test files' -Direction Inbound -Action Allow -Protocol TCP -LocalPort 18080 | Out-Null
$server = Start-Process $node -ArgumentList "`"$here\server.mjs`"", "$work\s" -RedirectStandardOutput "$work\server.txt" -RedirectStandardError "$work\server-err.txt" -PassThru -NoNewWindow
for ($i = 0; $i -lt 180 -and -not (Select-String -Quiet '^ready' "$work\server.txt" -ErrorAction SilentlyContinue); $i++) { if ($server.HasExited) { Get-Content "$work\server-err.txt"; throw 'The made-up server ended.' }; Start-Sleep 1 }
Get-Content "$work\server.txt"; if (-not (Select-String -Quiet '^ready' "$work\server.txt")) { Get-Content "$work\server-err.txt"; Get-ChildItem "$work\s\*.log" | ForEach-Object { $_.Name; Get-Content $_ | Select-Object -Last 30 }; throw 'The made-up server never got ready.' }
Copy-Item $Program "$work\t\program.exe"; Copy-Item "$here\test.mjs" "$work\t\"; Copy-Item "$work\s\*.ovpn" "$work\t\"
$word = 'Aa1!' + [guid]::NewGuid().ToString('N').Substring(0, 20); $safe = ConvertTo-SecureString $word -AsPlainText -Force
New-LocalUser ms-plain -Password $safe | Out-Null; Add-LocalGroupMember -SID S-1-5-32-545 -Member ms-plain -ErrorAction SilentlyContinue
icacls "$work\t" /grant 'ms-plain:(OI)(CI)M' | Out-Null
$before = (Get-NetAdapter | Sort-Object Name | ForEach-Object Name) -join ', '
@"
@echo off
cd /d $work\t
whoami > who.txt
whoami /groups | findstr /c:"S-1-5-32-544" >> who.txt
set BIG_MB=$($env:BIG_MB)
"$node" test.mjs $work\t\program.exe $work\t > out.txt 2>&1
echo %errorlevel% > code.txt
"@ | Set-Content -Encoding ascii "$work\t\go.cmd"
$p = Start-Process cmd.exe -ArgumentList '/c', "$work\t\go.cmd" -Credential (New-Object pscredential('ms-plain', $safe)) -WorkingDirectory "$work\t" -PassThru
if (-not $p.WaitForExit(600000)) { $p.Kill() }
Get-Content "$work\t\who.txt", "$work\t\out.txt"; $after = (Get-NetAdapter | Sort-Object Name | ForEach-Object Name) -join ', '
if ($before -ne $after) { throw "The network devices changed: $before / $after" } else { "ok      no network device came or went" }
if (Select-String -Quiet 'S-1-5-32-544' "$work\t\who.txt") { throw 'The user was an administrator after all.' } else { 'ok      it ran as a user without administrator rights' }
Stop-Process -Id $server.Id -Force -ErrorAction SilentlyContinue; exit [int](Get-Content "$work\t\code.txt")
