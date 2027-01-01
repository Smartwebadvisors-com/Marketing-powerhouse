# Larry Powerhouse Windows qwen2.5:14b-instruct Fleet worker.
# Outbound HTTPS control-plane polling only. Ollama stays on loopback. No model downloads.
param(
  [string]$ServerUrl = "https://larry-powerhouse.p2psites.com",
  [string]$WorkerId = "larry-windows-qwen14b",
  [string]$PairingCodeFile = "",
  [switch]$Repair,
  [switch]$Once
)

$ErrorActionPreference = "Stop"
$repoRoot = Split-Path -Parent $PSScriptRoot
$workerScript = Join-Path $PSScriptRoot "fleet-ai-worker.cjs"
$tokenDir = Join-Path $env:LOCALAPPDATA "LarryPowerhouse"
$tokenFile = Join-Path $tokenDir "qwen14b-fleet-worker-token.secure"
$modelName = "qwen2.5:14b-instruct"

function ConvertFrom-SecureText([securestring]$Secure) {
  $bstr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($Secure)
  try { [Runtime.InteropServices.Marshal]::PtrToStringAuto($bstr) }
  finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr) }
}

if (-not (Test-Path $workerScript)) { throw "Missing worker script: $workerScript. Run this from the reviewed Marketing-powerhouse commit." }
$nodeCommand = Get-Command node -ErrorAction SilentlyContinue
$nodeExe = if ($nodeCommand) { $nodeCommand.Source } elseif (Test-Path "$env:ProgramFiles\nodejs\node.exe") { "$env:ProgramFiles\nodejs\node.exe" } else { "" }
if (-not $nodeExe) { throw "Node.js was not found on PATH or in the standard Program Files installation. Install/repair Node outside this script; it never downloads anything." }

try {
  $tags = Invoke-RestMethod -Method Get -Uri "http://127.0.0.1:11434/api/tags" -TimeoutSec 5
} catch {
  throw "Loopback Ollama did not answer at 127.0.0.1:11434. Start the existing Ollama service/application; do not expose it publicly or change firewall/router settings."
}
$modelPresent = @($tags.models | Where-Object { $_.name -eq $modelName -or $_.model -eq $modelName }).Count -gt 0
if (-not $modelPresent) {
  throw "$modelName is not reported by local loopback Ollama. This script never downloads models; install/verify it outside this process."
}

if ($Repair -and (Test-Path $tokenFile)) { Remove-Item $tokenFile -Force }

if (-not (Test-Path $tokenFile)) {
  $codeFile = if ($PairingCodeFile) { $PairingCodeFile } else { $env:FLEET_PAIRING_CODE_FILE }
  $pairingCode = ""
  if ($codeFile) {
    if (-not (Test-Path $codeFile)) { throw "Pairing code file not found: $codeFile" }
    $pairingCode = (Get-Content $codeFile -Raw).Trim()
  } else {
    Write-Host "A one-time model-only pairing code is required. Generate it in the authenticated operator app under Fleet API & Integrations."
    $secureCode = Read-Host "Paste pairing code (hidden)" -AsSecureString
    $pairingCode = ConvertFrom-SecureText $secureCode
  }
  if (-not $pairingCode.StartsWith("fpc_")) { throw "A valid one-time model-only pairing code is required." }
  try {
    $pairBody = @{ code = $pairingCode; workerId = $WorkerId; label = "Larry Windows qwen2.5:14b loopback Ollama" } | ConvertTo-Json -Compress
    $pair = Invoke-RestMethod -Method Post -Uri "$ServerUrl/api/fleet-ai/worker/pair" -ContentType "application/json" -Body $pairBody
    if (-not $pair.token) { throw "Pairing did not return a device token." }
    New-Item -ItemType Directory -Force -Path $tokenDir | Out-Null
    $secureToken = ConvertTo-SecureString $pair.token -AsPlainText -Force
    $secureToken | ConvertFrom-SecureString | Set-Content -Path $tokenFile -Encoding UTF8
    $pair.token = $null
    Write-Host "Model-only device paired. Token is stored only as a per-user DPAPI-encrypted file at $tokenFile."
  } finally {
    $pairingCode = $null
    if ($codeFile -and (Test-Path $codeFile)) { Remove-Item $codeFile -Force -ErrorAction SilentlyContinue }
  }
}

$storedSecure = (Get-Content $tokenFile -Raw).Trim() | ConvertTo-SecureString
$workerToken = ConvertFrom-SecureText $storedSecure
if (-not $workerToken) { throw "Stored device token could not be read. Run with -Repair to pair again." }

$env:FLEET_AI_WORKER_TOKEN = $workerToken
$env:FLEET_AI_WORKER_ID = $WorkerId
$env:FLEET_AI_WORKER_SCOPE = "model-only"
$env:FLEET_AI_WORKER_CAPABILITIES = "text-generation,content-brief,consulting,structured-output"
$env:FLEET_AI_WORKER_LEASE_MS = "300000"
$env:FLEET_AI_WORKER_POLL_MS = "5000"
$env:FLEET_AI_WORKER_VERBOSE = "1"
$env:MP_FLEET_SERVER_URL = $ServerUrl
$env:MP_MODEL_ENDPOINT = "http://127.0.0.1:11434/api/generate"
$env:MP_MODEL_NAME = $modelName
$env:MP_MODEL_TIMEOUT_MS = "180000"
Remove-Item Env:MP_MODEL_FALLBACK_NAME -ErrorAction SilentlyContinue
Remove-Item Env:MP_PRIVATE_PILOT -ErrorAction SilentlyContinue

Write-Host "Starting exact $modelName model-only Fleet worker. Outbound HTTPS only; no retrieval capability; no public inference port."
$workerArgs = @($workerScript)
if ($Once) { $workerArgs += "--once" }
& $nodeExe @workerArgs
$exitCode = $LASTEXITCODE
$workerToken = $null
$env:FLEET_AI_WORKER_TOKEN = $null
exit $exitCode
