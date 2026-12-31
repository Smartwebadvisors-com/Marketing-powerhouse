# Milestone 5.4 private Windows preflight. Fictional loopback checks only; no model downloads or live activation.
param(
  [switch]$RealQwen
)

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

function Write-Step([string]$Message) {
  Write-Host "M5.4 preflight: $Message"
}

Write-Step "checking Node and npm"
$nodeVersion = (& node --version) 2>$null
if (-not $nodeVersion) { throw "Node.js is not on PATH. Install Node 22 before running the private walkthrough." }
$npmVersion = (& npm --version) 2>$null
if (-not $npmVersion) { throw "npm is not on PATH. Repair the Node.js installation." }
Write-Host "Node $nodeVersion; npm $npmVersion"

$forbidden = @(
  "MP_LIVE_DISCOVERY_ENABLED",
  "MP_ALLOW_LIVE_PROSPECT_RETRIEVAL",
  "MP_OUTREACH_LIVE_TRANSPORT_ENABLED",
  "MP_OUTREACH_DELIVERY_ACTIVATION"
)
$active = @($forbidden | Where-Object { [Environment]::GetEnvironmentVariable($_) })
if ($active.Count -gt 0) {
  throw "Live/activation variables must stay unset for the fictional preflight: $($active -join ', ')"
}

if (-not (Test-Path "node_modules")) {
  Write-Step "installing locked dependencies with npm ci"
  & npm ci
  if ($LASTEXITCODE -ne 0) { throw "npm ci failed" }
}

if ($RealQwen) {
  Write-Step "probing the operator-supplied local Qwen endpoint only"
  $endpoint = if ($env:MP_MODEL_ENDPOINT) { $env:MP_MODEL_ENDPOINT } else { "http://127.0.0.1:11434/api/generate" }
  $uri = [Uri]$endpoint
  if ($uri.Host -notin @("127.0.0.1", "localhost")) { throw "RealQwen comparison requires a loopback MP_MODEL_ENDPOINT; got $endpoint" }
  $tags = $endpoint -replace "/api/generate/?$", "/api/tags"
  try {
    $models = Invoke-RestMethod -Uri $tags -TimeoutSec 5
    Write-Host "Local model endpoint reachable; model inventory was not printed or modified."
  } catch {
    throw "Local Qwen endpoint is not reachable at $tags. Start the already-installed local service first; this script never downloads models."
  }
  $env:MP_COMPARE_REAL_QWEN = "1"
} else {
  $env:MP_COMPARE_REAL_QWEN = "0"
  Write-Step "using the clearly labeled simulated loopback model comparison"
}

Write-Step "running consulting-quality comparison"
& node scripts/check-m54-qwen-comparison.cjs --report "$env:TEMP\m54-qwen-comparison.json"
if ($LASTEXITCODE -ne 0) { throw "M5.4 Qwen comparison failed" }

Write-Step "running isolated fixture retrieval and quality verification"
& node scripts/verify-m54-live-quality.cjs
if ($LASTEXITCODE -ne 0) { throw "M5.4 fixture verification failed" }

Write-Host "M5.4 Windows preflight passed. This did not collect real prospects, send mail, download models, activate live retrieval or modify production."
