param(
  [Parameter(Mandatory = $true)][string]$DumpFile,
  [string]$Container = "openreview-postgres",
  [string]$DbUser = "openreview",
  [string]$TargetDb = "openreview_restore_test"
)

if (-not (Test-Path $DumpFile)) {
  Write-Error "Dump file not found: $DumpFile"
  exit 1
}

$tmpPath = "/tmp/restore-input.dump"
docker cp $DumpFile "${Container}:${tmpPath}"
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

docker exec $Container psql -U $DbUser -d postgres -c "DROP DATABASE IF EXISTS $TargetDb;"
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
docker exec $Container psql -U $DbUser -d postgres -c "CREATE DATABASE $TargetDb;"
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

docker exec $Container pg_restore -U $DbUser -d $TargetDb --no-owner --no-acl $tmpPath
$restoreCode = $LASTEXITCODE
docker exec $Container rm -f $tmpPath | Out-Null
if ($restoreCode -ne 0) {
  Write-Warning "pg_restore returned non-zero exit code ($restoreCode) — inspect warnings above."
}
Write-Output "[restore] Restored $DumpFile into $TargetDb."
