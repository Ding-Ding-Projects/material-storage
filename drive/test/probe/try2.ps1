param([string]$Step)
$ErrorActionPreference = 'Stop'; $at = "$env:PUBLIC\probe"; $m = "$at\A.msix"
"== $Step : $([Security.Principal.WindowsIdentity]::GetCurrent().Name)"
function Do1($n, [scriptblock]$b) { try { & $b; $p = @(Get-AppxPackage 'MaterialStorage.ProbeA'); "$Step $n : done, here for this person: $($p.Count) $($p.Status) $($p.InstallLocation)" } catch { $x = "$($_.Exception.Message)" -replace '\s+', ' '; "$Step $n : NO $($x.Substring(0, [Math]::Min(300, $x.Length)))" } }
switch ($Step) {
  'stage' { Do1 'stage' { Add-AppxPackage -Path $m -ExternalLocation "$at\A" -AllowUnsigned -Stage } }
  'register' { Do1 'by family' { Add-AppxPackage -RegisterByFamilyName -MainPackage 'MaterialStorage.ProbeA_ne64dnwwjmksc' }; Do1 'by file' { Add-AppxPackage -Path $m -ExternalLocation "$at\A" -AllowUnsigned }; Do1 'away' { Get-AppxPackage 'MaterialStorage.ProbeA' | Remove-AppxPackage }; Do1 'again by family' { Add-AppxPackage -RegisterByFamilyName -MainPackage 'MaterialStorage.ProbeA_ne64dnwwjmksc' } }
}
