$ErrorActionPreference = 'Stop'
$repo = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location $repo
$deps = Join-Path $repo 'build-human-test-data'
New-Item -ItemType Directory -Force -Path $deps | Out-Null
$installer = Join-Path $deps 'MicrosoftEdgeWebView2RuntimeInstallerX64.exe'
if (-not (Test-Path -LiteralPath $installer)) {
    Invoke-WebRequest -Uri 'https://go.microsoft.com/fwlink/p/?LinkId=2124701' -OutFile $installer
}
$signature = Get-AuthenticodeSignature -LiteralPath $installer
if ($signature.Status -ne 'Valid' -or $signature.SignerCertificate.Subject -notmatch 'Microsoft Corporation') {
    throw 'The downloaded WebView2 installer did not pass Microsoft signature validation.'
}
$marker = Join-Path $deps 'win10-lowram.flag'
Set-Content -LiteralPath $marker -Value 'Rechopedia Windows 10 Low RAM bundle' -Encoding ascii
$dist = Join-Path $repo 'release-legacy-win10'
$work = Join-Path $repo 'build\Rechopedia-Windows10'
pyinstaller --clean --noconfirm --distpath $dist --workpath $work Rechopedia-Windows10-LowRAM.spec
if ($LASTEXITCODE -ne 0) { throw "PyInstaller failed with exit code $LASTEXITCODE" }

