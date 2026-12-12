param([Parameter(Mandatory)][string]$BackupDirectory)
$ErrorActionPreference = 'Stop'
$backupRoot = (Resolve-Path -LiteralPath $BackupDirectory).Path
$archive = Join-Path $backupRoot ('gfh-main-pre-phase10-' + [DateTime]::UtcNow.ToString('yyyyMMddTHHmmssZ') + '.dump')
if (Test-Path -LiteralPath $archive) { throw 'Archive already exists' }
$repoRoot = Split-Path -Parent $PSScriptRoot
$targetCheck = Join-Path $repoRoot 'datasets/phase10/main-target.sql'
& psql -X -w -d 'service=gfh_main' -f $targetCheck
if ($LASTEXITCODE -ne 0) { throw 'Main target verification failed' }
& pg_dump --no-password --dbname='service=gfh_main' --format=custom --file=$archive
if ($LASTEXITCODE -ne 0) { throw 'Incomplete archive. Stop the release.' }
& pg_restore --list $archive | Out-File -Encoding utf8 -FilePath ($archive + '.toc')
if ($LASTEXITCODE -ne 0) { throw 'Archive directory verification failed' }
& pg_restore --exit-on-error --file=NUL $archive
if ($LASTEXITCODE -ne 0) { throw 'Archive payload verification failed' }
(Get-FileHash -LiteralPath $archive -Algorithm SHA256).Hash | Set-Content -LiteralPath ($archive + '.sha256')
Write-Output "Verified archive $archive"

