param([string]$At, [string]$Who)
$id = [Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()
"== $Who : $([Security.Principal.WindowsIdentity]::GetCurrent().Name), administrator: $($id.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator))"
foreach ($d in Get-ChildItem $At -Directory | Sort-Object Name) {
  $n = $d.Name; try {
    if (Test-Path "$At\$n.msix") { if ((Get-Content "$($d.FullName)\AppxManifest.xml" -Raw) -match 'AllowExternalContent') { Add-AppxPackage -Path "$At\$n.msix" -ExternalLocation $d.FullName -AllowUnsigned -ErrorAction Stop } else { Add-AppxPackage -Path "$At\$n.msix" -AllowUnsigned -ErrorAction Stop }; $p = Get-AppxPackage "MaterialStorage.Probe*"; "$n : TAKEN $($p.PackageFullName)"; $p | Remove-AppxPackage }
    else { "$n : not packed" }
  } catch { $m = "$($_.Exception.Message)" -replace '\s+', ' '; "$n : NO $($m.Substring(0, [Math]::Min(520, $m.Length)))" }
}
