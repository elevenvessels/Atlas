param(
    [string]$Binary = "$PSScriptRoot\..\target\x86_64-pc-windows-msvc\release\atlas-local.exe",
    [string]$Work = "$PSScriptRoot\..\target\packaging",
    [string]$Output = "$PSScriptRoot\..\output"
)
$ErrorActionPreference = 'Stop'
$root = (Resolve-Path "$PSScriptRoot\..").Path
$Binary = (Resolve-Path -LiteralPath $Binary).Path
$version = (Get-Content "$root\tauri.conf.json" -Raw | ConvertFrom-Json).version
if ($version -notmatch '^(\d+)\.(\d+)\.(\d+)-alpha\.(\d+)$') { throw 'Set the MSI upgrade version for this release.' }
$msiVersion = "$($Matches[1]).$($Matches[2]).$([int]$Matches[3]*1000+[int]$Matches[4]*10+1)"
$Work = (New-Item -ItemType Directory -Force -Path $Work).FullName
$Output = (New-Item -ItemType Directory -Force -Path $Output).FullName
$zip = "$Work\wix.zip"
if (!(Test-Path -LiteralPath $zip)) {
    Invoke-WebRequest 'https://api.nuget.org/v3-flatcontainer/wix/3.14.1/wix.3.14.1.nupkg' -OutFile $zip
}
if ((Get-FileHash $zip).Hash -ne '15D50463C73DCE31FBEA5440AC33AF47E92D54D4188166D207E9E39577B8FE0F') { throw 'Unexpected WiX package hash.' }
Expand-Archive -LiteralPath $zip -DestinationPath "$Work\wix" -Force
$tools = "$Work\wix\tools"
Add-Type -AssemblyName System.Drawing
$logo = [Drawing.Image]::FromFile("$root\icons\atlas.png")
function Write-AtlasArtwork([string]$Name,[int]$Height,[int]$X,[int]$Y,[int]$Size) {
    $bmp = [Drawing.Bitmap]::new(493,$Height,[Drawing.Imaging.PixelFormat]::Format24bppRgb)
    $g = [Drawing.Graphics]::FromImage($bmp)
    $g.Clear([Drawing.Color]::White)
    $g.InterpolationMode = [Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
    $ink = [Drawing.SolidBrush]::new([Drawing.Color]::FromArgb(30,29,32))
    if ($Height -gt 100) {
        $g.FillRectangle($ink,0,0,156,$Height)
        $font = [Drawing.Font]::new('Segoe UI',14,[Drawing.FontStyle]::Bold)
        $g.DrawString('A T L A S',$font,[Drawing.Brushes]::White,32,158)
        $font.Dispose()
    } else { $g.FillRectangle($ink,428,0,65,$Height) }
    $g.DrawImage($logo,$X,$Y,$Size,$Size)
    $bmp.Save("$Work\$Name.bmp",[Drawing.Imaging.ImageFormat]::Bmp)
    $ink.Dispose()
    $g.Dispose()
    $bmp.Dispose()
}
Write-AtlasArtwork Banner 58 441 10 38
Write-AtlasArtwork Dialog 312 39 66 78
$logo.Dispose()
$license = (Get-Content "$root\LICENSE" -Raw).Trim() -replace '\r?\n','\par '
$rtf = '{\rtf1\ansi\deff0{\fonttbl{\f0 Segoe UI;}}\f0\fs20\b Atlas ' + $version + '\b0\par\par This alpha installs for your account. Your projects and backups stay on this computer when you uninstall Atlas. Back up your work before updating.\par\par ' + $license + '}'
Set-Content "$Work\License.rtf" $rtf -Encoding Ascii
$msi = "$Output\Atlas-$version-x64.msi"
& "$tools\candle.exe" -nologo -arch x64 "-dRoot=$root" "-dBinary=$Binary" "-dWork=$Work" "-dMsiVersion=$msiVersion" "-dVersion=$version" -out "$Work\Atlas.wixobj" "$PSScriptRoot\Atlas.wxs"
if ($LASTEXITCODE) {throw 'WiX compile failed.'}
& "$tools\light.exe" -nologo -spdb -ext "$tools\WixUIExtension.dll" -cultures:ru-ru -out $msi "$Work\Atlas.wixobj"
if ($LASTEXITCODE) {throw 'MSI linking or validation failed.'}
Get-FileHash $msi
