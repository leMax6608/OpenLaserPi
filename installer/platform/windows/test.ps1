$ErrorActionPreference = 'Stop'
$destination = Join-Path $env:RUNNER_TEMP 'olp-install'
$installer = (Get-ChildItem 'artifacts/OpenLaserPi-Setup-*-windows-*-unsigned.exe' -File).FullName
if (!$installer) { throw 'Missing installer' }
$install = Start-Process -FilePath $installer -ArgumentList @('/VERYSILENT', '/SUPPRESSMSGBOXES', '/NORESTART', "/DIR=`"$destination`"") -PassThru -Wait
if ($install.ExitCode -ne 0) { throw "Installer returned $($install.ExitCode)" }
$application = Join-Path $destination 'OpenLaserPi Setup.exe'
$test = Start-Process -FilePath $application -ArgumentList '--self-test' -Wait -PassThru
if ($test.ExitCode -ne 0) { throw "Installed self-test returned $($test.ExitCode)" }
$remove = Start-Process -FilePath (Join-Path $destination 'unins000.exe') -ArgumentList @('/VERYSILENT', '/SUPPRESSMSGBOXES', '/NORESTART') -Wait -PassThru
if ($remove.ExitCode -ne 0 -or (Test-Path $application)) { throw 'Removal failed' }
