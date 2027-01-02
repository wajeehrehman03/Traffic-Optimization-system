<#
.SYNOPSIS
  Runs the TOS inference worker on this machine against the deployed API (S6-5, local deployment).

.DESCRIPTION
  Starts `python -m tos_worker.service`: the detection pipeline (restarted automatically after an error) plus a
  status page on http://localhost:<Port>/. The worker token is read from a file outside the repository and is
  never printed. Any value can also be preset as an environment variable before calling the script.

.EXAMPLE
  .\worker\scripts\run-local.ps1 -Python C:\path\to\venv\Scripts\python.exe -Source C:\media\demo.mp4 -Model C:\models\yoloe-11s-seg_openvino_model
#>
param(
  [string]$Python = $(if ($env:TOS_PYTHON) { $env:TOS_PYTHON } else { Join-Path $PSScriptRoot "..\.venv\Scripts\python.exe" }),
  [string]$Source = $env:WORKER_SOURCE,
  [string]$Model = $env:YOLOE_MODEL,
  [string]$CameraConfig = $(Join-Path $PSScriptRoot "..\config\CAM-001-N.json"),
  [string]$Sumo = $(Join-Path $PSScriptRoot "..\..\sim\junction\junction.sumocfg"),
  [string]$CorridorSumo = $(Join-Path $PSScriptRoot "..\..\sim\corridor\corridor.sumocfg"),
  [string]$ApiBaseUrl = $(if ($env:API_BASE_URL) { $env:API_BASE_URL } else { "https://vci5btcqyvw7idvegkqpuk7jza0kcndy.lambda-url.ap-southeast-2.on.aws/api" }),
  [string]$TokenFile = $(Join-Path $env:USERPROFILE "tos-secrets\worker_token.txt"),
  [string]$Device = $(if ($env:YOLOE_DEVICE) { $env:YOLOE_DEVICE } else { "intel:gpu" }),
  [string]$WorkerId = $(if ($env:WORKER_ID) { $env:WORKER_ID } else { "laptop-1" }),
  [int]$Port = 7860,
  [switch]$NoSumo,
  [switch]$Corridor,
  [switch]$DryRun
)
$ErrorActionPreference = "Stop"

function Require([bool]$ok, [string]$message) { if (-not $ok) { Write-Error $message; exit 1 } }

Require (Test-Path $Python) "Python not found: $Python (use -Python or set TOS_PYTHON)"
Require ([bool]$Source -and (Test-Path $Source)) "Video source not found: '$Source' (use -Source or set WORKER_SOURCE)"
Require ([bool]$Model -and (Test-Path $Model)) "OpenVINO model folder not found: '$Model' (use -Model or set YOLOE_MODEL)"
Require (Test-Path $CameraConfig) "Camera config not found: $CameraConfig"
Require ($NoSumo -or (Test-Path $Sumo)) "SUMO config not found: $Sumo (or pass -NoSumo)"
Require (-not $Corridor -or (Test-Path $CorridorSumo)) "SUMO corridor config not found: $CorridorSumo"
if (-not $env:WORKER_TOKEN) {
  Require (Test-Path $TokenFile) "Worker token file not found: $TokenFile (or set WORKER_TOKEN)"
}

$settings = [ordered]@{
  API_BASE_URL = $ApiBaseUrl; WORKER_ID = $WorkerId; WORKER_SOURCE = (Resolve-Path $Source).Path
  WORKER_CAMERA_CONFIG = (Resolve-Path $CameraConfig).Path; WORKER_SUMO = $(if ($NoSumo -or $Corridor) { "" } else { (Resolve-Path $Sumo).Path })
  WORKER_SUMO_CORRIDOR = $(if ($Corridor) { (Resolve-Path $CorridorSumo).Path } else { "" })
  YOLOE_MODEL = (Resolve-Path $Model).Path; YOLOE_DEVICE = $Device; YOLOE_IMGSZ = "480"; SAMPLE_FPS = "5"
  UPLINK_INTERVAL_S = "5"; SNAPSHOT_INTERVAL_S = "60"; STATE_HEARTBEAT_S = "30"; PORT = "$Port"; PYTHONUNBUFFERED = "1"
}
foreach ($k in $settings.Keys) {
  $preset = [Environment]::GetEnvironmentVariable($k)
  if (-not $preset -or $k -in @("WORKER_SOURCE", "WORKER_CAMERA_CONFIG", "WORKER_SUMO", "WORKER_SUMO_CORRIDOR", "YOLOE_MODEL", "PORT", "API_BASE_URL", "YOLOE_DEVICE", "WORKER_ID")) {
    Set-Item "env:$k" $settings[$k]
  }
}

Write-Host "TOS worker configuration (token not shown):"
$settings.Keys | ForEach-Object { Write-Host ("  {0,-22} {1}" -f $_, [Environment]::GetEnvironmentVariable($_)) }
Write-Host ("  {0,-22} {1}" -f "WORKER_TOKEN", $(if ($env:WORKER_TOKEN) { "(from environment)" } else { "(from $TokenFile)" }))
if ($DryRun) { Write-Host "Dry run: not starting."; exit 0 }

if (-not $env:WORKER_TOKEN) { $env:WORKER_TOKEN = (Get-Content -Raw $TokenFile).Trim() }
Write-Host "Starting... status page: http://localhost:$Port/  (Ctrl+C to stop)"
Push-Location (Join-Path $PSScriptRoot "..")
try { & $Python -m tos_worker.service } finally { Pop-Location }
