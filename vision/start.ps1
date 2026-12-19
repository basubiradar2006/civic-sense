$ErrorActionPreference = "Stop"
Push-Location -LiteralPath $PSScriptRoot
try {
$local = Join-Path $PSScriptRoot "../.local-data/yolo"
$env:YOLO_CONFIG_DIR = $local
$env:PYTHONPATH = Join-Path $local "packages"
$python = if (Test-Path ".venv/Scripts/python.exe") { ".venv/Scripts/python.exe" } else { "python" }
& $python weights.py
if ($LASTEXITCODE -ne 0) { throw "Weight verification failed" }
& $python -m uvicorn server:app --host 127.0.0.1 --port 8091 --limit-concurrency 8 --no-access-log
if ($LASTEXITCODE -ne 0) { throw "Vision server exited unexpectedly" }
} finally { Pop-Location }
