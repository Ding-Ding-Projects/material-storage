# Opens the menu of a file in Explorer as a person does, writes down what it says, and takes pictures of it.
param([string]$Root, [string]$Out)
# The first steps of a fresh Windows 11 cover the whole screen of a test machine.
Get-Process WWAHost, UserOOBEBroker -ErrorAction SilentlyContinue | Stop-Process -Force
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes, System.Windows.Forms, System.Drawing
Add-Type @'
using System; using System.Runtime.InteropServices;
public static class W { [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h); [DllImport("user32.dll")] public static extern void keybd_event(byte k, byte s, uint f, UIntPtr e); [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y); [DllImport("user32.dll")] public static extern void mouse_event(uint f, int x, int y, uint d, UIntPtr e); }
'@
$auto = [System.Windows.Automation.AutomationElement]; $scope = [System.Windows.Automation.TreeScope]; $true_ = [System.Windows.Automation.Condition]::TrueCondition
function Shot($f) { $b = [System.Windows.Forms.SystemInformation]::VirtualScreen; $m = New-Object Drawing.Bitmap $b.Width, $b.Height; $g = [Drawing.Graphics]::FromImage($m); $g.CopyFromScreen($b.Location, [Drawing.Point]::Empty, $b.Size); $m.Save($f); $g.Dispose(); $m.Dispose() }
$kinds = New-Object System.Windows.Automation.PropertyCondition($auto::ControlTypeProperty, [System.Windows.Automation.ControlType]::MenuItem); $mine = $null; $came = $false
# On a busy test machine the press sometimes opens no menu at all. Only then it is pressed again: a menu that came without our entry is a fault.
foreach ($turn in 1..3) {
  (New-Object -ComObject Shell.Application).Windows() | ForEach-Object { $_.Quit() }; Start-Sleep 1
  Start-Process explorer.exe "/select,`"$Root\hello.txt`""; Start-Sleep 7
  $win = $auto::RootElement.FindAll($scope::Children, $true_) | Where-Object { $_.Current.ClassName -eq 'CabinetWClass' } | Select-Object -First 1
  if (-not $win) { 'no Explorer window'; Shot "$Out\explorer.png"; continue }
  [W]::SetForegroundWindow([IntPtr]$win.Current.NativeWindowHandle) | Out-Null; Start-Sleep 1; Shot "$Out\explorer.png"
  $row = $win.FindAll($scope::Descendants, (New-Object System.Windows.Automation.PropertyCondition($auto::ControlTypeProperty, [System.Windows.Automation.ControlType]::ListItem))) | Where-Object { $_.Current.Name -like 'hello*' } | Select-Object -First 1
  if ($row) { $r = $row.Current.BoundingRectangle; [W]::SetCursorPos([int]($r.X + 40), [int]($r.Y + $r.Height / 2)) | Out-Null; [W]::mouse_event(8, 0, 0, 0, [UIntPtr]::Zero); [W]::mouse_event(16, 0, 0, 0, [UIntPtr]::Zero) } else { [System.Windows.Forms.SendKeys]::SendWait('+{F10}') }
  Start-Sleep 5; Shot "$Out\menu.png"
  foreach ($w in $auto::RootElement.FindAll($scope::Children, $true_)) { $all = @($w.FindAll($scope::Descendants, $kinds)); if (@($all | Where-Object { $_.Current.Name -eq 'Show more options' })) { $came = $true }; if ($all) { "[$($w.Current.ClassName)] $(($all | ForEach-Object { $_.Current.Name }) -join ' | ')" }; foreach ($x in $all) { if (-not $mine -and $x.Current.Name -eq 'Material Storage' -and $x.Current.BoundingRectangle.Width -gt 0) { $mine = $x } } }
  if ($came) { break }; "no menu came ($turn)"; [System.Windows.Forms.SendKeys]::SendWait('{ESC}{ESC}')
}
if ($mine) { $r = $mine.Current.BoundingRectangle; foreach ($k in 1..12) { [W]::SetCursorPos([int]($r.X + 40 + $k * 6), [int]($r.Y + $r.Height / 2)) | Out-Null; [W]::mouse_event(1, 1, 0, 0, [UIntPtr]::Zero); Start-Sleep -Milliseconds 60 }; [W]::mouse_event(2, 0, 0, 0, [UIntPtr]::Zero); [W]::mouse_event(4, 0, 0, 0, [UIntPtr]::Zero); Start-Sleep 4; Shot "$Out\menu-open.png"; foreach ($w in $auto::RootElement.FindAll($scope::Children, $true_)) { $all = @($w.FindAll($scope::Descendants, $kinds)); if ($all) { "opened: [$($w.Current.ClassName)] $(($all | ForEach-Object { $_.Current.Name }) -join ' | ')" } } } else { 'FAILED our entry is not in the first menu'; $gone = $true }
[System.Windows.Forms.SendKeys]::SendWait('{ESC}{ESC}'); (New-Object -ComObject Shell.Application).Windows() | ForEach-Object { $_.Quit() }
# Someone who is no administrator has no package. Windows still shows its own two entries in the first menu, and ours is behind "Show more options".
if (Get-AppxPackage MaterialStorage.DriveMenu) {
  Get-AppxPackage MaterialStorage.DriveMenu | Remove-AppxPackage; Start-Sleep 2; Start-Process explorer.exe "/select,`"$Root\hello.txt`""; Start-Sleep 6
  $win = $auto::RootElement.FindAll($scope::Children, $true_) | Where-Object { $_.Current.ClassName -eq 'CabinetWClass' } | Select-Object -First 1; if ($win) { [W]::SetForegroundWindow([IntPtr]$win.Current.NativeWindowHandle) | Out-Null; Start-Sleep 1
    $row = $win.FindAll($scope::Descendants, (New-Object System.Windows.Automation.PropertyCondition($auto::ControlTypeProperty, [System.Windows.Automation.ControlType]::ListItem))) | Where-Object { $_.Current.Name -like 'hello*' } | Select-Object -First 1
    if ($row) { $r = $row.Current.BoundingRectangle; [W]::SetCursorPos([int]($r.X + 40), [int]($r.Y + $r.Height / 2)) | Out-Null; [W]::mouse_event(8, 0, 0, 0, [UIntPtr]::Zero); [W]::mouse_event(16, 0, 0, 0, [UIntPtr]::Zero); Start-Sleep 4; Shot "$Out\menu-without.png"
      foreach ($w in $auto::RootElement.FindAll($scope::Children, $true_)) { $all = @($w.FindAll($scope::Descendants, $kinds)); if ($all) { "without the package: [$($w.Current.ClassName)] $(($all | ForEach-Object { $_.Current.Name }) -join ' | ')" } } } }
  [System.Windows.Forms.SendKeys]::SendWait('{ESC}{ESC}'); (New-Object -ComObject Shell.Application).Windows() | ForEach-Object { $_.Quit() }
}
if ($gone) { exit 1 }
