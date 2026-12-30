param(
  [string]$Container = "openreview-postgres",
  [string]$DbUser = "openreview",
  [string]$DbName = "openreview",
  [string]$OutputDir = "d:\pp\infra\backups"
)

New-Item -ItemType Directory -Force $OutputDir | Out-Null
$timestamp = Get-Date -Format "yyyyMMdd-HHmmss"
$tmpPath = "/tmp/openreview-$timestamp.dump"
$outFile = Join-Path $OutputDir "openreview-$timestamp.dump"

docker exec $Container pg_dump -U $DbUser -d $DbName -Fc -f $tmpPath
if ($LASTEXITCODE -ne 0) {
  Write-Error "pg_dump failed with exit code $LASTEXITCODE"
  exit $LASTEXITCODE
}

docker cp "${Container}:${tmpPath}" $outFile
if ($LASTEXITCODE -ne 0) {
  Write-Error "docker cp failed with exit code $LASTEXITCODE"
  exit $LASTEXITCODE
}

docker exec $Container rm -f $tmpPath | Out-Null
$sizeBytes = (Get-Item $outFile).Length
Write-Output "[backup] Created binary-safe dump $outFile ($sizeBytes bytes)"
