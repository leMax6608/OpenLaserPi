$ErrorActionPreference = 'Stop'
if ($env:GITHUB_ACTIONS -ne 'true' -or $env:RUNNER_ENVIRONMENT -ne 'github-hosted') {
    throw 'This installation test requires a disposable hosted runner.'
}
$destination = Join-Path $env:RUNNER_TEMP 'olp-install'
if (Test-Path -LiteralPath $destination) { throw 'Unexpected installation directory' }
$packages = @(Get-ChildItem 'artifacts/OpenLaserPi-Setup-*-windows-*-unsigned.exe' -File)
if ($packages.Count -ne 1) { throw 'Expected a single Windows installer' }
$installer = $packages[0].FullName
$digest = (Get-FileHash -LiteralPath $installer -Algorithm SHA256).Hash.ToLowerInvariant()
$sidecar = (Get-Content -LiteralPath ($installer + '.sha256') -Raw).TrimEnd()
if ($sidecar -cne "$digest  $($packages[0].Name)") { throw 'Windows installer digest mismatch' }
$install = Start-Process -FilePath $installer -ArgumentList @('/VERYSILENT', '/SUPPRESSMSGBOXES', '/NORESTART', "/DIR=`"$destination`"") -PassThru -Wait
if ($install.ExitCode -ne 0) { throw "Installer returned $($install.ExitCode)" }
$application = Join-Path $destination 'OpenLaserPi Setup.exe'
try {
    uv run --locked --group setup python -I scripts/check_installed_setup.py $application
    if ($LASTEXITCODE -ne 0) { throw 'Installed Setup failed verification' }
} finally {
    $remove = Start-Process -FilePath (Join-Path $destination 'unins000.exe') -ArgumentList @('/VERYSILENT', '/SUPPRESSMSGBOXES', '/NORESTART') -Wait -PassThru
    if ($remove.ExitCode -ne 0 -or (Test-Path $application)) { throw 'Removal failed' }
}
