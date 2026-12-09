# Fabrique le zip des tampons à publier à côté de l'exe : il contient un dossier « assets »
# (une catégorie par sous-dossier) à dézipper dans le même dossier que VWF-Fantasy-Map.exe.
# Usage : npm run pack:stamps   →   release/VWF-Fantasy-Map-assets.zip
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$source = Join-Path $root 'assets/tampons'
$out = Join-Path $root 'release'
$staging = Join-Path $out 'staging'
$zip = Join-Path $out 'VWF-Fantasy-Map-assets.zip'

if (Test-Path $staging) { Remove-Item -Recurse -Force $staging }
New-Item -ItemType Directory -Force (Join-Path $staging 'assets') | Out-Null
# Les tampons intégrés à l'exe (voir src/assets/builtinAssets.app.ts) ne sont pas répétés dans le zip.
$bundled = @('Habillage', 'Montagnes', 'Collines', 'Forêts', 'Villages', 'Cités et châteaux', 'Remparts', 'Ponts')
Get-ChildItem -Directory $source | Where-Object { $bundled -notcontains $_.Name } |
  ForEach-Object { Copy-Item -Recurse $_.FullName (Join-Path $staging 'assets') }
if (Test-Path $zip) { Remove-Item -Force $zip }
Compress-Archive -Path (Join-Path $staging 'assets') -DestinationPath $zip
Remove-Item -Recurse -Force $staging
$size = [math]::Round((Get-Item $zip).Length / 1MB, 1)
Write-Host "Zip des tampons : $zip ($size Mo)"
