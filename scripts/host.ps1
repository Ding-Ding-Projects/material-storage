# Run the tracked Compose service locally or through an existing verified SSH connection.
$ErrorActionPreference = 'Stop'
$mode = 'menu'
$name = 'default'
$target = ''
$port = 8787
$bind = '127.0.0.1'
for ($i = 0; $i -lt $args.Count; $i++) {
  $arg = $args[$i]
  switch ($arg) {
    '--help' { Write-Output 'host.bat [--detached|--logs|--stop|--status|--check] [--name NAME] [--where USER@HOST] [--bind PRIVATE_IPV4] [--port PORT]'; exit 0 }
    { $_ -in '--detached','--logs','--stop','--status','--check' } {
      if ($mode -ne 'menu') { throw 'Choose one operating mode.' }
      $mode = $arg.Substring(2)
    }
    { $_ -in '--name','--where','--bind','--port' } {
      $i++
      if ($i -ge $args.Count) { throw 'Missing option value.' }
      switch ($arg) {
        '--name' { $name = $args[$i] }
        '--where' { $target = $args[$i] }
        '--port' { $port = [int]$args[$i] }
        '--bind' { $bind = $args[$i] }
      }
    }
    default { throw 'Unknown option. Use --help.' }
  }
}
if ($name -cnotmatch '^[a-z0-9][a-z0-9-]{0,39}$') { throw 'Use a short lowercase host name with letters, digits and hyphens.' }
if ($target -and $target -cnotmatch '^[a-zA-Z0-9_][a-zA-Z0-9_.-]{0,63}@[a-zA-Z0-9][a-zA-Z0-9.-]{0,252}$') { throw 'Use user@computer with an existing trusted SSH key.' }
if ($port -lt 1024 -or $port -gt 65535) { throw 'Choose a port from 1024 through 65535.' }
if ($bind -notmatch '^(127\.0\.0\.1$|10\.|192\.168\.|172\.(1[6-9]|2[0-9]|3[01])\.)' -or
    $bind -notmatch '^\d+\.\d+\.\d+\.\d+$' -or ([ipaddress]$bind).ToString() -ne $bind) { throw 'Bind to loopback or a private IPv4 address.' }
if ($env:FIRST_CODE_HASH -and $env:FIRST_CODE_HASH -notmatch '^[a-fA-F0-9]{64}$') { throw 'Invalid setup code configuration.' }
if ($target -and $bind -eq '127.0.0.1') { throw 'Specify the remote private address with --bind.' }
$project = "material-storage-$name"
$base = "http://${bind}:$port/"
$source = Join-Path $PSScriptRoot '../compose.yml'
$sshOptions = @('-T','-o','BatchMode=yes','-o','StrictHostKeyChecking=yes','-o','ConnectTimeout=10','-o','ServerAliveInterval=15','-o','ForwardAgent=no','-o','ForwardX11=no','-o','ClearAllForwardings=yes','-o','PermitLocalCommand=no')
# Never inherit a remote engine when this computer was selected.
$localEndpoint = 'npipe:////./pipe/dockerDesktopLinuxEngine'
$env:DOCKER_CONTEXT = $null
$env:DOCKER_HOST = $localEndpoint
$OutputEncoding = [Text.UTF8Encoding]::new($false)
function Invoke-Engine([string[]]$Words, [string]$Body = '') {
  if ($target) {
    foreach ($word in $Words) { if ($word -cnotmatch '^[a-zA-Z0-9_@./:=-]+$') { throw 'Unsupported remote argument.' } }
    $Body | ssh @sshOptions $target docker @Words
  } else {
    $Body | docker --host $localEndpoint @Words
  }
  if ($LASTEXITCODE -ne 0) { throw "Docker $($Words[0]) did not complete." }
}
function Invoke-Stack([string[]]$Command) {
  Invoke-Engine (@('compose','-p',$project,'-f','-') + $Command) $script:config
}
function Test-Service {
  try {
    $about = Invoke-RestMethod -Uri ($base + 'api/v1/about') -TimeoutSec 3 -MaximumRedirection 0
    return ($about.name -eq 'Material Storage' -and $about.id -and
      ($bind -eq '127.0.0.1' -or $about.accounts -ne 'first' -or $about.first -eq 'code'))
  } catch { return $false }
}
function Start-Storage {
  $existing = @(Invoke-Stack @('ps','--all','--quiet','storage'))
  if ($existing.Count) {
    if ($existing.Count -ne 1 -or $existing[0] -notmatch '^[a-f0-9]{12,64}$') { throw 'Unexpected existing services. No changes made.' }
    $container = (Invoke-Engine @('inspect', $existing[0]) | ConvertFrom-Json)[0]
    $binding = $container.HostConfig.PortBindings.'8787/tcp'
    if ($container.Config.Labels.'material-storage.part' -ne 'storage' -or $binding.Count -ne 1 -or $binding[0].HostIp -ne $bind -or [int]$binding[0].HostPort -ne $port) {
      throw 'Existing service does not match this setup and port. No changes made.'
    }
    if (!$container.State.Running) { Invoke-Stack @('start','storage') }
    Wait-Storage
    return
  }
  if ($bind -ne '127.0.0.1' -and $env:FIRST_CODE_HASH -notmatch '^[a-fA-F0-9]{64}$') {
    throw 'A private network deployment requires a first-account code digest.'
  }
  $prior = @(Invoke-Engine @('volume','ls','--quiet','--filter',"name=${project}_storage"))
  if ($prior.Count) { throw 'A data volume already exists. Reconnect it explicitly instead of starting a new host.' }
  $image = 'ghcr.io/ding-ding-projects/material-storage'
  $release = gh release view -R Ding-Ding-Projects/material-storage --json tagName,isDraft,isPrerelease | ConvertFrom-Json
  if ($LASTEXITCODE -or $release.isDraft -or $release.isPrerelease -or $release.tagName -notmatch '^desktop-v(0\.1\.(\d+))-\d+-[a-f0-9]{12}$') { throw 'Cannot verify a published release.' }
  $version = $Matches[1]
  if ($env:FIRST_CODE_HASH -and [int]$Matches[2] -lt 226) { throw 'This release predates owner code protection.' }
  $pinned = "${image}:$version"
  $manifest = Invoke-Engine @('buildx','imagetools','inspect',$pinned)
  if (($manifest -join "`n") -notmatch '(?m)^Digest:\s+(sha256:[0-9a-f]{64})\s*$') { throw 'Could not resolve the published image digest.' }
  $spec = $script:config | ConvertFrom-Json
  $spec.services.storage | Add-Member -NotePropertyName labels -NotePropertyValue @{ 'material-storage.part' = 'storage'; 'material-storage.host' = [guid]::NewGuid().ToString('N') } -Force
  $spec.volumes.storage | Add-Member -NotePropertyName labels -NotePropertyValue @{ 'material-storage.part' = 'data'; 'material-storage.host' = $spec.services.storage.labels.'material-storage.host' } -Force
  $spec.services.storage.image = "$image@$($Matches[1])"
  $script:config = ConvertTo-Json $spec -Depth 24 -Compress
  Invoke-Stack @('pull','storage')
  Invoke-Stack @('up','-d','--no-build','--pull','never','storage')
  Wait-Storage
}
function Wait-Storage {
  $until = [DateTime]::UtcNow.AddSeconds(120)
  do {
    if (Test-Service) { Write-Output "Material Storage is ready at $base"; return }
    Start-Sleep -Seconds 2
  } while ([DateTime]::UtcNow -lt $until)
  throw 'The host did not answer at its published address. Check --logs and verify the network binding.'
}
function Show-StorageLogs {
  $follow = $true
  $services = @((Invoke-Stack @('config','--services')))
  $index = 0
  do {
    Clear-Host
    Invoke-Stack @('ps')
    Invoke-Stack @('logs','--no-color','--tail=20',$services[$index])
    Write-Host "F follow ($follow)    S next service    Q leave without stopping"
    for ($tick = 0; $tick -lt 20 -or !$follow; $tick++) {
      Start-Sleep -Milliseconds 100
      if (![Console]::KeyAvailable) { continue }
      switch ([Console]::ReadKey($true).Key) {
        'Q' { return }
        'F' { $follow = !$follow }
        'S' { $index = ($index + 1) % $services.Count }
      }
      break
    }
  } while ($true)
}
$env:HOST_BIND = $bind
$env:HOST_PORT = [string]$port
$env:HOST_IMAGE = 'ghcr.io/ding-ding-projects/material-storage'
$env:COMPOSE_DISABLE_ENV_FILE = '1'
$spec = docker --host $localEndpoint compose -p $project -f $source config --format json | ConvertFrom-Json
if ($LASTEXITCODE -or !$spec.services.storage) { throw 'Docker Compose v2 is required.' }
$script:config = ConvertTo-Json $spec -Depth 24 -Compress
if (!$target) {
  $pipe = [System.IO.Pipes.NamedPipeClientStream]::new('.', 'dockerDesktopLinuxEngine', [System.IO.Pipes.PipeDirection]::InOut)
  try { $pipe.Connect(3000) } catch { throw 'The local Docker Desktop Linux engine is not available.' } finally { $pipe.Dispose() }
}
if ($target) {
  $engine = (Invoke-Engine @('info','--format=json') | ConvertFrom-Json).OSType
} else {
  # A pipe can accept connections even while the engine behind it is unavailable.
  $probe = [Diagnostics.ProcessStartInfo]::new()
  $probe.FileName = (Get-Command docker.exe -CommandType Application).Source
  $probe.Arguments = "--host $localEndpoint info --format={{.OSType}}"
  $probe.UseShellExecute = $false
  $probe.CreateNoWindow = $true
  $probe.RedirectStandardOutput = $true
  $check = [Diagnostics.Process]::Start($probe)
  try {
    if (!$check.WaitForExit(8000)) { $check.Kill(); throw 'The local engine did not answer within eight seconds.' }
    if ($check.ExitCode) { throw 'The local engine is unavailable.' }
    $engine = $check.StandardOutput.ReadToEnd().Trim()
  } finally { $check.Dispose() }
}
if ($engine -ne 'linux') { throw 'Use a Docker engine running Linux containers.' }
if ($mode -eq 'check') { Write-Output "Compose and engine ready. Planned address $base"; exit 0 }
$items = @('Start','Logs','Status','Stop','Open','Leave')
$pick = 0
do {
  $action = $mode
  if ($mode -eq 'menu') {
    Clear-Host
    Write-Host "Material Storage - $project - $base"
    for ($k = 0; $k -lt $items.Count; $k++) { if ($pick -eq $k) { Write-Host "> $($items[$k])" } else { Write-Host "  $($items[$k])" } }
    switch ([Console]::ReadKey($true).Key) {
      'UpArrow' { $pick = ($pick + $items.Count - 1) % $items.Count }
      'DownArrow' { $pick = ($pick + 1) % $items.Count }
      'Enter' { $action = $items[$pick] }
      'Escape' { exit 0 }
    }
    if ($action -eq 'menu') { continue }
  }
  switch ($action) {
    'detached' { Start-Storage }
    'Start' { Start-Storage }
    'logs' { Start-Storage; Show-StorageLogs }
    'status' { Invoke-Stack @('ps') }
    'stop' {
      $ids = @(Invoke-Stack @('ps','--quiet','storage'))
      if ($ids.Count -ne 1 -or $ids[0] -notmatch '^[a-f0-9]{12,64}$') { throw 'No single running host to stop.' }
      $item = (Invoke-Engine @('inspect', $ids[0]) | ConvertFrom-Json)[0]
      if ($item.Config.Labels.'material-storage.part' -ne 'storage') { throw 'This setup does not own that service.' }
      Invoke-Stack @('stop','storage')
    }
    'open' { if (!(Test-Service)) { throw 'Host unavailable.' }; Start-Process $base }
    'leave' { exit 0 }
  }
  if ($mode -eq 'menu') { [void](Read-Host 'Press Enter to return') }
} while ($mode -eq 'menu')
