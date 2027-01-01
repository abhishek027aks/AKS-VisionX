param(
    [string]$Version = '1.0.0'
)

$ErrorActionPreference = 'Stop'
$Version = $Version.TrimStart('v')
if ($Version -notmatch '^\d+(\.\d+){1,3}$') {
    throw 'Version must be numeric, for example 1.0.0.'
}

$repoRoot = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$frontend = Join-Path $repoRoot 'frontend'
$desktop = Join-Path $repoRoot 'desktop'
$installerDir = $PSScriptRoot
$requirementsPage = Join-Path $installerDir 'SystemRequirements.rtf'
$wizardBuild = Join-Path $installerDir 'build'
$stage = Join-Path $installerDir 'build\stage'
$backendStage = Join-Path $stage 'backend'
$outputDir = Join-Path $installerDir 'build\output'

$npm = Get-Command npm.cmd -ErrorAction SilentlyContinue
if (-not $npm) {
    throw 'Node.js 20 or newer is required to build the installer.'
}

$compilerCandidates = @(
    (Get-Command ISCC.exe -ErrorAction SilentlyContinue).Source,
    "${env:ProgramFiles(x86)}\Inno Setup 6\ISCC.exe",
    "$env:ProgramFiles\Inno Setup 6\ISCC.exe"
)
$compiler = $compilerCandidates |
    Where-Object { $_ -and (Test-Path $_) } |
    Select-Object -First 1
if (-not $compiler) {
    throw 'Inno Setup 6 is required. Install Inno Setup 6 and retry.'
}
if (-not (Test-Path -LiteralPath $requirementsPage)) {
    throw 'The Windows system-requirements wizard page is missing.'
}
if (-not (Test-Path -LiteralPath (Join-Path $repoRoot 'frontend\src\assets\aks-visionx-logo.png'))) {
    throw 'The AKS VisionX logo source is missing.'
}

Push-Location $frontend
try {
    & $npm.Source ci
    if ($LASTEXITCODE -ne 0) { throw 'npm ci failed.' }
}
finally {
    Pop-Location
}

Push-Location $desktop
try {
    & $npm.Source ci
    if ($LASTEXITCODE -ne 0) { throw 'Desktop app npm ci failed.' }
    & $npm.Source run build:icon
    if ($LASTEXITCODE -ne 0) { throw 'Could not generate AKS VisionX logo assets.' }
    Pop-Location
    Push-Location $frontend
    & $npm.Source run build
    if ($LASTEXITCODE -ne 0) { throw 'The frontend production build failed.' }
    Pop-Location
    Push-Location $desktop
    & $npm.Source run package:win
    if ($LASTEXITCODE -ne 0) { throw 'Could not package the AKS VisionX desktop app.' }
}
finally {
    Pop-Location
}

if (Test-Path $stage) { Remove-Item $stage -Recurse -Force }
New-Item -ItemType Directory -Force -Path $backendStage, $outputDir | Out-Null

$robocopy = Join-Path $env:SystemRoot 'System32\robocopy.exe'
& $robocopy (Join-Path $repoRoot 'backend') $backendStage /E `
    /XD '__pycache__' 'node_modules' 'staticfiles' `
    /XF '*.pyc' '*.sqlite3' '*.sqlite3-*' '*.bak*' '*.before*' '*.backup*' '.env' `
    /NFL /NDL /NJH /NJS /NC /NS /NP
if ($LASTEXITCODE -ge 8) { throw 'Could not stage backend files.' }

$dashboardStatic = Join-Path $backendStage 'static\dashboard'
$dashboardTemplate = Join-Path $backendStage 'templates\dashboard'
New-Item -ItemType Directory -Force -Path $dashboardStatic, $dashboardTemplate | Out-Null
Copy-Item (Join-Path $frontend 'dist\assets') $dashboardStatic -Recurse -Force
Copy-Item (Join-Path $frontend 'dist\index.html') (Join-Path $dashboardTemplate 'index.html') -Force
Copy-Item (Join-Path $frontend 'dist\aks-visionx-icon.png') (Join-Path $dashboardStatic 'aks-visionx-icon.png') -Force

New-Item -ItemType Directory -Force -Path (Join-Path $stage 'tools') | Out-Null
Copy-Item (Join-Path $repoRoot 'tools\*') (Join-Path $stage 'tools') -Recurse -Force
Copy-Item (Join-Path $repoRoot 'docs\WINDOWS_INSTALLATION.md') (Join-Path $stage 'README-INSTALL.md') -Force
$desktopBuild = Join-Path $desktop 'build\AKS VisionX-win32-x64'
if (-not (Test-Path (Join-Path $desktopBuild 'AKS VisionX.exe'))) {
    throw 'The packaged AKS VisionX desktop executable is missing.'
}
Copy-Item $desktopBuild (Join-Path $stage 'desktop') -Recurse -Force

$sensitiveFiles = Get-ChildItem -LiteralPath $stage -File -Recurse |
    Where-Object {
        $_.Name -match '^\.env$|^client_secret_.*\.json$|^credentials\.json$|^service-account.*\.json$'
    }
if ($sensitiveFiles) {
    throw "Refusing to package sensitive configuration: $($sensitiveFiles.Name -join ', ')"
}

Add-Type -AssemblyName System.Drawing
$wizardIcon = Join-Path $desktop 'assets\aks-visionx.png'
if (-not (Test-Path -LiteralPath $wizardIcon)) {
    throw 'The generated AKS VisionX wizard icon is missing.'
}

$wizardImage = [System.Drawing.Bitmap]::new(164, 314, [System.Drawing.Imaging.PixelFormat]::Format24bppRgb)
$graphics = [System.Drawing.Graphics]::FromImage($wizardImage)
$sourceImage = [System.Drawing.Image]::FromFile($wizardIcon)
try {
    $graphics.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::HighQuality
    $graphics.Clear([System.Drawing.Color]::FromArgb(6, 19, 41))
    $graphics.DrawImage($sourceImage, [System.Drawing.Rectangle]::new(24, 42, 116, 116))
    $font = [System.Drawing.Font]::new('Segoe UI', 17, [System.Drawing.FontStyle]::Bold)
    $format = [System.Drawing.StringFormat]::new()
    $format.Alignment = [System.Drawing.StringAlignment]::Center
    $graphics.DrawString("AKS`nVisionX", $font, [System.Drawing.Brushes]::White, [System.Drawing.RectangleF]::new(4, 174, 156, 66), $format)
    $font.Dispose()
    $format.Dispose()
    $wizardImage.Save((Join-Path $wizardBuild 'wizard-image.bmp'), [System.Drawing.Imaging.ImageFormat]::Bmp)
}
finally {
    $sourceImage.Dispose()
    $graphics.Dispose()
    $wizardImage.Dispose()
}

$smallImage = [System.Drawing.Bitmap]::new(55, 55, [System.Drawing.Imaging.PixelFormat]::Format24bppRgb)
$graphics = [System.Drawing.Graphics]::FromImage($smallImage)
$sourceImage = [System.Drawing.Image]::FromFile($wizardIcon)
try {
    $graphics.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::HighQuality
    $graphics.Clear([System.Drawing.Color]::FromArgb(6, 19, 41))
    $graphics.DrawImage($sourceImage, [System.Drawing.Rectangle]::new(4, 4, 47, 47))
    $smallImage.Save((Join-Path $wizardBuild 'wizard-small.bmp'), [System.Drawing.Imaging.ImageFormat]::Bmp)
}
finally {
    $sourceImage.Dispose()
    $graphics.Dispose()
    $smallImage.Dispose()
}

Push-Location $installerDir
try {
    & $compiler "/DAppVersion=$Version" 'AKSVisionX.iss'
    if ($LASTEXITCODE -ne 0) { throw 'Inno Setup failed to compile the installer.' }
}
finally {
    Pop-Location
}

Write-Output "Installer created in $outputDir"
