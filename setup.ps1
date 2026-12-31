<#
Sets up Material Storage on Windows with one command. It asks a few things with the arrow keys,
fetches the newest release, checks it, installs it and starts it. Nothing has to be edited by hand.
  irm https://raw.githubusercontent.com/Ding-Ding-Projects/material-storage/main/setup.ps1 | iex
Without questions:
  & ([scriptblock]::Create((irm https://raw.githubusercontent.com/Ding-Ding-Projects/material-storage/main/setup.ps1))) -Yes -Language yue
#>
param(
  [ValidateSet('', 'installer', 'portable')][string]$Kind = '',
  [ValidateSet('', 'en', 'yue', 'both')][string]$Language = '',
  [ValidateSet('', 'modern', 'plain')][string]$Look = '',
  [ValidateSet('', 'yes', 'no')][string]$Start = '',
  [switch]$Yes, [switch]$PlainQuestions, [switch]$DryRun
)
& {
  $ErrorActionPreference = 'Stop'
  $ProgressPreference = 'SilentlyContinue'
  try { [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12 } catch { }
  $repo = 'Ding-Ding-Projects/material-storage'
  $conf = Join-Path $env:APPDATA 'Material Storage'
  $savedFile = Join-Path $conf 'setup-values.json'
  $steps = @(
    @{ Id = 'Kind'; Ask = 'How should it be installed?'; Choices = [ordered]@{ installer = 'Installed, and it keeps itself up to date'; portable = 'One file that installs nothing' } }
    @{ Id = 'Language'; Ask = 'Which language?'; Choices = [ordered]@{ en = 'English'; yue = 'Cantonese'; both = 'Both together' } }
    @{ Id = 'Look'; Ask = 'How should it look?'; Choices = [ordered]@{ modern = 'Modern'; plain = 'Plain, uses less memory' } }
    @{ Id = 'Start'; Ask = 'Start it when it is ready?'; Choices = [ordered]@{ yes = 'Yes'; no = 'No' } }
  )
  $v = @{ Kind = 'installer'; Language = 'en'; Look = 'modern'; Start = 'yes' }
  function Test-Value([string]$id, [string]$x) {
    $s = $steps | Where-Object { $_.Id -eq $id }; if (-not $s.Choices.Contains($x)) { return "Choose one of: $(@($s.Choices.Keys) -join ', ')." }
    return ''
  }
  # Values of an earlier run stay the starting point.
  if (Test-Path -LiteralPath $savedFile) { try { $old = Get-Content -LiteralPath $savedFile -Raw -Encoding UTF8 | ConvertFrom-Json; foreach ($k in @($v.Keys)) { if ($old.$k -and -not (Test-Value $k $old.$k)) { $v[$k] = [string]$old.$k } } } catch { } }
  $given = @{ Kind = $Kind; Language = $Language; Look = $Look; Start = $Start }
  foreach ($k in @($given.Keys)) { if ($given[$k]) { $wrong = Test-Value $k $given[$k]; if ($wrong) { throw "-${k}: $wrong" }; $v[$k] = $given[$k] } }

  function Show-Value($s) { if ($s.Choices) { $s.Choices[$v[$s.Id]] } else { $v[$s.Id] } }
  function Show-Review { Write-Host ''; Write-Host 'This is what will happen:'; foreach ($s in $steps) { Write-Host ('  {0,-32} {1}' -f $s.Ask, (Show-Value $s)) } }
  function Read-Menu($s) {
    $keys = @($s.Choices.Keys); $i = [Math]::Max(0, [array]::IndexOf($keys, $v[$s.Id]))
    Write-Host $s.Ask -ForegroundColor Cyan
    $first = $true
    while ($true) {
      if (-not $first) { [Console]::SetCursorPosition(0, [Math]::Max(0, [Console]::CursorTop - $keys.Count - 1)) }
      $first = $false
      for ($n = 0; $n -lt $keys.Count; $n++) { $line = $s.Choices[$keys[$n]].PadRight(50); if ($n -eq $i) { Write-Host "  > $line" -ForegroundColor Black -BackgroundColor Yellow } else { Write-Host "    $line" } }
      Write-Host 'Up and down to choose, Enter to go on, left to go back' -ForegroundColor DarkGray
      switch ([Console]::ReadKey($true).Key) {
        'UpArrow' { $i = ($i + $keys.Count - 1) % $keys.Count } 'DownArrow' { $i = ($i + 1) % $keys.Count }
        'Enter' { $v[$s.Id] = $keys[$i]; return 1 } 'RightArrow' { $v[$s.Id] = $keys[$i]; return 1 }
        'LeftArrow' { return -1 } 'Escape' { return -1 } 'Q' { throw 'Stopped. Nothing was changed.' }
      }
    }
  }
  function Read-Text($s, [bool]$back) {
    while ($true) {
      $hint = if ($s.Choices) { " ($(@($s.Choices.Keys) -join ' | '))" } else { '' }
      $x = Read-Host "$($s.Ask)$hint [$($v[$s.Id])]$(if ($back) { ', < goes back' })"
      if ($back -and $x -eq '<') { return -1 }
      if (-not $x) { return 1 }
      $wrong = Test-Value $s.Id $x
      if (-not $wrong) { $v[$s.Id] = $x; return 1 }
      Write-Host "  $wrong" -ForegroundColor Yellow
    }
  }
  $keysWork = $false
  try { $keysWork = [Environment]::UserInteractive -and -not [Console]::IsInputRedirected -and -not [Console]::IsOutputRedirected -and [Console]::WindowHeight -gt 5 } catch { }
  $ask = -not $Yes
  if ($ask -and [Console]::IsInputRedirected -and -not $PlainQuestions) { Write-Host 'There is no keyboard here, so the usual answers are used. Give others as options.'; $ask = $false }
  if ($ask) {
    Write-Host 'Material Storage'; Write-Host ''
    if ($PlainQuestions -or -not $keysWork) {
      foreach ($s in $steps) { [void](Read-Text $s $false) }
      Show-Review
      if ((Read-Host 'Go on? [yes]') -notmatch '^(|y|yes)$') { throw 'Stopped. Nothing was changed.' }
    } else {
      $i = 0
      while ($true) {
        if ($i -ge $steps.Count) {
          Show-Review; Write-Host 'Enter to install, left to go back, q to stop' -ForegroundColor DarkGray
          $k = [Console]::ReadKey($true).Key
          if ($k -eq 'Enter') { break } elseif ($k -eq 'LeftArrow' -or $k -eq 'Escape') { $i-- } elseif ($k -eq 'Q') { throw 'Stopped. Nothing was changed.' }
          continue
        }
        $go = if ($steps[$i].Choices) { Read-Menu $steps[$i] } else { Read-Text $steps[$i] $true }
        $i = [Math]::Max(0, $i + $go); Write-Host ''
      }
    }
  }

  if (-not [Environment]::Is64BitOperatingSystem) { throw 'There is only a version for 64-bit Windows.' }
  Write-Host 'Looking for the newest version'
  $headers = @{ 'User-Agent' = 'material-storage-setup' }
  if ($env:GH_TOKEN) { $headers.Authorization = "Bearer $env:GH_TOKEN" }
  # GitHub gives the releases in pages, and not the newest first, so all of them are read.
  $all = @(); foreach ($page in 1..6) { $l = @(Invoke-RestMethod "https://api.github.com/repos/$repo/releases?per_page=100&page=$page" -Headers $headers | ForEach-Object { $_ }); $all += $l; if ($l.Count -lt 100) { break } }
  $release = $all | Where-Object { $_.tag_name -match '^desktop-v(\d+\.\d+\.\d+)-' -and -not $_.draft -and -not $_.prerelease } | Sort-Object { [version]([regex]::Match($_.tag_name, 'v(\d+\.\d+\.\d+)').Groups[1].Value) } | Select-Object -Last 1
  if (-not $release) { throw 'No release was found.' }
  # The release holds every app, so the file is asked for by its whole name: the drive's has another.
  $version = [regex]::Match($release.tag_name, 'v(\d+\.\d+\.\d+)').Groups[1].Value
  $name = "Material-Storage-$version-$(if ($v.Kind -eq 'portable') { 'portable' } else { 'Setup' }).exe"
  $file = $release.assets | Where-Object { $_.name -ceq $name } | Select-Object -First 1
  $sums = $release.assets | Where-Object { $_.name -eq 'SHA256SUMS.txt' }
  if (-not $file -or -not $sums) { throw "The release $($release.tag_name) is not complete." }
  Write-Host "Fetching $($file.name)"
  if ($DryRun) { Write-Host 'Only looking: nothing was fetched or installed.'; [pscustomobject]$v | ConvertTo-Json; return }
  $work = Join-Path ([IO.Path]::GetTempPath()) ('ms-setup-' + [guid]::NewGuid().ToString('N')); [void](New-Item -ItemType Directory $work)
  try {
    $got = Join-Path $work $file.name
    Invoke-WebRequest $file.browser_download_url -OutFile $got -Headers @{ 'User-Agent' = 'material-storage-setup' } -UseBasicParsing
    $list = Join-Path $work 'sums.txt'; Invoke-WebRequest $sums.browser_download_url -OutFile $list -UseBasicParsing
    $want = Get-Content -LiteralPath $list | ForEach-Object { if ($_ -match '^([0-9a-fA-F]{64})\s+\*?(.+)$' -and $Matches[2].Trim() -eq $file.name) { $Matches[1] } } | Select-Object -First 1
    if (-not $want -or (Get-FileHash -LiteralPath $got -Algorithm SHA256).Hash -ne $want) { throw 'The file is not the one that was published.' }
    Write-Host 'The file is the one that was published.'
    [void](New-Item -ItemType Directory -Force $conf)
    $utf8 = New-Object Text.UTF8Encoding $false
    [IO.File]::WriteAllText($savedFile, ([pscustomobject]$v | ConvertTo-Json), $utf8)
    # Written before the app starts for the first time, which Setup does by itself.
    [IO.File]::WriteAllText((Join-Path $conf 'first-values.json'), (@{ look = $v.Look; language = $v.Language } | ConvertTo-Json), $utf8)
    if ($v.Kind -eq 'portable') {
      $place = Join-Path $env:LOCALAPPDATA 'Programs\Material Storage'; [void](New-Item -ItemType Directory -Force $place)
      $exe = Join-Path $place 'Material-Storage-portable.exe'; Copy-Item -LiteralPath $got $exe -Force
    } else {
      $p = Start-Process -FilePath $got -ArgumentList '--silent' -PassThru -Wait
      if ($p.ExitCode) { throw "Setup ended with $($p.ExitCode)." }
      $root = Join-Path $env:LOCALAPPDATA 'MaterialStorage'
      $app = Get-ChildItem $root -Directory -Filter 'app-*' | Sort-Object { [version]($_.Name -replace '^app-', '') } | Select-Object -Last 1
      if (-not $app) { throw 'Setup ended, but the app is not there.' }
      $exe = Join-Path $app.FullName 'Material Storage.exe'
    }
    Write-Host ''; Write-Host "Material Storage is ready: $exe" -ForegroundColor Green
    if ($v.Kind -ne 'portable') { Write-Host 'In a new window you can also start it with: material-storage' }
    if ($v.Start -eq 'yes') { Start-Process -FilePath $exe; Write-Host 'It is starting now.' }
  } finally { Remove-Item -LiteralPath $work -Recurse -Force -ErrorAction SilentlyContinue }
}
