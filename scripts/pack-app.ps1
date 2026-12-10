# Fabrique le zip de l'application a publier dans les Releases :
#   VWF Fantasy Map\
#     VWF-Fantasy-Map.exe, LISEZMOI.txt
#     assets\   (vide : les tampons de l'utilisateur ; le pack de tampons s'y dezippe)
#     pont-IA\  (pont MCP pret a l'emploi, avec ses dependances)
# Usage : npm run pack:app -- -Version v0.4.0   (apres npx tauri build --no-bundle)
param([string]$Version = 'dev')
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$out = Join-Path $root 'release'
$staging = Join-Path $out 'staging-app'
$app = Join-Path $staging 'VWF Fantasy Map'
$zip = Join-Path $out "VWF-Fantasy-Map-$Version-Windows.zip"

if (Test-Path $staging) { Remove-Item -Recurse -Force $staging }
New-Item -ItemType Directory -Force (Join-Path $app 'assets'), (Join-Path $app 'pont-IA') | Out-Null

Copy-Item (Join-Path $root 'src-tauri/target/release/VWF-Fantasy-Map.exe') $app
Copy-Item (Join-Path $root 'scripts/app-release/LISEZMOI.txt') $app
Copy-Item (Join-Path $root 'scripts/app-release/assets-LISEZMOI.txt') (Join-Path $app 'assets/LISEZMOI.txt')

$bridge = Join-Path $app 'pont-IA'
Copy-Item (Join-Path $root 'bridge/mcp-server.mjs'), (Join-Path $root 'scripts/bridge-release/package.json'), (Join-Path $root 'scripts/bridge-release/LISEZMOI.txt') $bridge
Push-Location $bridge
try { npm install --omit=dev --no-audit --no-fund; if ($LASTEXITCODE) { throw "npm install a echoue" } }
finally { Pop-Location }

if (Test-Path $zip) { Remove-Item -Force $zip }
Compress-Archive -Path $app -DestinationPath $zip
Remove-Item -Recurse -Force $staging
$size = [math]::Round((Get-Item $zip).Length / 1MB, 1)
Write-Host "Zip de l'application : $zip ($size Mo)"
