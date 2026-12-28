$ErrorActionPreference = 'Stop'
$destination = Join-Path $env:RUNNER_TEMP 'inno'
$setup = Join-Path $env:RUNNER_TEMP 'innosetup-7.1.1-x64.exe'
$source = 'https://github.com/jrsoftware/issrc/releases/download/is-7_1_1/innosetup-7.1.1-x64.exe'
Invoke-WebRequest -Uri $source -OutFile $setup
$expected = '8a5a6711c3766a6e5fb74f280ba0e3551e719ce94538d901fdbd1f8f9920b3f0'
if ((Get-FileHash $setup -Algorithm SHA256).Hash -ne $expected) {
    throw 'Compiler checksum failed'
}
$install = Start-Process -FilePath $setup -ArgumentList @('/VERYSILENT', '/SUPPRESSMSGBOXES', '/NORESTART', '/CURRENTUSER', "/DIR=`"$destination`"") -PassThru -Wait
if ($install.ExitCode -ne 0) { throw 'Inno Setup compiler installation failed.' }
$compiler = Join-Path $destination 'ISCC.exe'
if (!(Test-Path $compiler)) { throw 'Missing compiler' }
"ISCC=$compiler" | Out-File $env:GITHUB_ENV -Append -Encoding utf8
