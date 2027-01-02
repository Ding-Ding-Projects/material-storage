# Run the SSH path with a simulated engine. No connections are made.
$ErrorActionPreference = 'Stop'
$scriptPath = Join-Path $PSScriptRoot '../../scripts/host.ps1'
$global:seenCommands = @()
function global:gh {
  $global:LASTEXITCODE = 0
  '{"tagName":"desktop-v0.1.226-226-e1edc0f2c2ef","isDraft":false,"isPrerelease":false}'
}
function global:ssh {
  $global:seenCommands += ,$args
  if ($args -notcontains 'StrictHostKeyChecking=yes' -or $args -notcontains 'BatchMode=yes' -or $args -notcontains 'ForwardAgent=no') { throw 'Missing connection protections' }
  if ($args -contains 'info') { '{"OSType":"linux"}' }
  elseif ($args -contains 'ps') { if (!$global:installTrial) { '12345678abcd' } }
  elseif ($args -contains 'volume') { }
  elseif ($args -contains 'imagetools') { 'Digest: sha256:' + ('1' * 64) }
  elseif ($args -contains 'pull' -or $args -contains 'up') {
    $model = ($input | Out-String) | ConvertFrom-Json
    if ($model.services.storage.image -ne ('ghcr.io/ding-ding-projects/material-storage@sha256:' + ('1' * 64))) { throw 'Mutable image reference' }
    if (!$model.services.storage.labels.'material-storage.host' -or $model.services.storage.labels.'material-storage.host' -ne $model.volumes.storage.labels.'material-storage.host') { throw 'Missing labels' }
  }
  elseif ($args -contains 'inspect') { '[{"Config":{"Labels":{"material-storage.part":"storage"}},"HostConfig":{"PortBindings":{"8787/tcp":[{"HostIp":"192.168.1.5","HostPort":"8787"}]}},"State":{"Running":true}}]' }
  else { throw 'Unexpected engine mutation' }
  $global:LASTEXITCODE = 0
}
function global:Invoke-RestMethod {
  if ($args -notcontains 'http://192.168.1.5:8787/api/v1/about') { throw 'Unexpected address' }
  return @{ name='Material Storage'; id='test'; accounts='invite' }
}
& $scriptPath --detached --where test@host --bind 192.168.1.5 --name example
if ($global:seenCommands.Count -ne 3) { throw 'Expected engine, status and binding reads.' }
foreach ($options in @(@('--bind','0.0.0.0'), @('--where','-bad@host'), @('--port','65536'), @('--name','../outside'))) {
  $failed = $false
  try { & $scriptPath --detached @options } catch { $failed = $true }
  if (!$failed) { throw 'Invalid input accepted.' }
}
if ($global:seenCommands.Count -ne 3) { throw 'Invalid input reached the engine.' }
$global:installTrial = $true
$env:FIRST_CODE_HASH = 'a' * 64
& $scriptPath --detached --where test@host --bind 192.168.1.5 --name example
if ($global:seenCommands.Count -ne 9) { throw 'Expected service checks, pull and start.' }
Write-Output 'Host preflight, existing setup and unsafe input checks passed.'
