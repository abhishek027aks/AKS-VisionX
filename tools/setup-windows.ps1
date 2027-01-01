param(
    [Parameter(Mandatory = $true)]
    [string]$AppDir
)

$ErrorActionPreference = 'Stop'
$AppDir = (Resolve-Path $AppDir).Path
$pythonEnv = Join-Path $AppDir '.venv-ai'
$python = Join-Path $pythonEnv 'Scripts\python.exe'
$backend = Join-Path $AppDir 'backend'
$dataDir = Join-Path $env:LOCALAPPDATA 'AKS VisionX\data'
$logDir = Join-Path $env:LOCALAPPDATA 'AKS VisionX\logs'
$envFile = Join-Path $backend '.env'
$envExample = Join-Path $backend '.env.example'
$runtimeLog = Join-Path $logDir 'install.log'
$setupComplete = Join-Path $AppDir '.setup-complete'
$googleClientId = ''
$transcriptStarted = $false
$utf8NoBom = New-Object System.Text.UTF8Encoding($false)

if (Test-Path -LiteralPath $envExample) {
    $googleClientIdLine = Select-String -LiteralPath $envExample -Pattern '^\s*GOOGLE_CLIENT_ID\s*=' |
        Select-Object -First 1
    if ($googleClientIdLine) {
        $googleClientId = ($googleClientIdLine.Line -split '=', 2)[1].Trim().Trim('"').Trim("'")
    }
}

New-Item -ItemType Directory -Force -Path $dataDir, $logDir | Out-Null
Remove-Item -LiteralPath $setupComplete -Force -ErrorAction SilentlyContinue

try {
    Start-Transcript -Path $runtimeLog -Append | Out-Null
    $transcriptStarted = $true

    $launcher = Get-Command py.exe -ErrorAction SilentlyContinue
    $python311 = $false
    if ($launcher) {
        & $launcher.Source -3.11 --version 2>$null | Out-Null
        $python311 = ($LASTEXITCODE -eq 0)
    }

    if (-not $python311) {
        $winget = Get-Command winget.exe -ErrorAction SilentlyContinue
        if (-not $winget) {
            throw 'Python 3.11 and winget are missing. Install Python 3.11 x64 or Windows App Installer, then rerun setup.'
        }
        & $winget.Source install --id Python.Python.3.11 --exact --scope user --accept-package-agreements --accept-source-agreements --disable-interactivity
        if ($LASTEXITCODE -ne 0) {
            throw 'Could not install Python 3.11 through winget.'
        }
        $launcher = Get-Command py.exe -ErrorAction SilentlyContinue
        if ($launcher) {
            & $launcher.Source -3.11 --version 2>$null | Out-Null
            $python311 = ($LASTEXITCODE -eq 0)
        }
        if (-not $python311) {
            $python311Path = Join-Path $env:LOCALAPPDATA 'Programs\Python\Python311\python.exe'
            if (-not (Test-Path $python311Path)) {
                throw 'Python was installed but could not be located. Sign out/in, then rerun setup.'
            }
            $pythonExe = $python311Path
        } else {
            $pythonExe = (& $launcher.Source -3.11 -c "import sys; print(sys.executable)").Trim()
        }
    } else {
        $pythonExe = (& $launcher.Source -3.11 -c "import sys; print(sys.executable)").Trim()
    }

    if (-not (Test-Path $python)) {
        & $pythonExe -m venv $pythonEnv
        if ($LASTEXITCODE -ne 0) {
            throw 'Could not create the AKS VisionX Python environment.'
        }
    }

    & $python -m pip install --upgrade pip
    if ($LASTEXITCODE -ne 0) {
        throw 'Could not update pip.'
    }
    & $python -m pip install -r (Join-Path $AppDir 'tools\requirements-windows.txt')
    if ($LASTEXITCODE -ne 0) {
        throw 'Python dependencies could not be installed. See the installation log.'
    }

    & $python -c "import django, cv2, torch, ultralytics, onvif, easyocr"
    if ($LASTEXITCODE -ne 0) {
        throw 'Required camera-service or ANPR packages are missing or could not be imported. See the installation log.'
    }

    if (-not (Test-Path $envFile)) {
        $secretKey = (& $python -c "from django.core.management.utils import get_random_secret_key; print(get_random_secret_key())").Trim()
        $encryptionKey = (& $python -c "from cryptography.fernet import Fernet; print(Fernet.generate_key().decode())").Trim()
        if (-not $secretKey -or -not $encryptionKey) {
            throw 'Could not generate local application keys.'
        }

        $dataPath = $dataDir.Replace('\', '/')
        $lines = @(
            "DJANGO_SECRET_KEY=$secretKey",
            'DJANGO_DEBUG=False',
            'DJANGO_ALLOWED_HOSTS=127.0.0.1,localhost',
            'DJANGO_TIME_ZONE=Asia/Kolkata',
            "GOOGLE_CLIENT_ID=$googleClientId",
            "VISIONX_CREDENTIAL_ENCRYPTION_KEY=$encryptionKey",
            "VISIONX_DATABASE_PATH=$dataPath/db.sqlite3",
            "VISIONX_MEDIA_ROOT=$dataPath/media"
        )
        [System.IO.File]::WriteAllLines($envFile, $lines, $utf8NoBom)
    }
    else {
        $envLines = [System.IO.File]::ReadAllLines($envFile)
        $googleSettingFound = $false
        for ($index = 0; $index -lt $envLines.Length; $index++) {
            if ($envLines[$index] -match '^\s*GOOGLE_CLIENT_ID\s*=(.*)$') {
                $googleSettingFound = $true
                $existingClientId = $Matches[1].Trim().Trim('"').Trim("'")
                if (-not $existingClientId -and $googleClientId) {
                    $envLines[$index] = "GOOGLE_CLIENT_ID=$googleClientId"
                    [System.IO.File]::WriteAllLines($envFile, $envLines, $utf8NoBom)
                }
                break
            }
        }
        if (-not $googleSettingFound) {
            [System.IO.File]::AppendAllText(
                $envFile,
                [Environment]::NewLine + "GOOGLE_CLIENT_ID=$googleClientId",
                $utf8NoBom
            )
        }
    }

    & $python (Join-Path $backend 'manage.py') migrate --noinput
    if ($LASTEXITCODE -ne 0) {
        throw 'Database migrations failed.'
    }

    & $python (Join-Path $backend 'manage.py') collectstatic --clear --noinput
    if ($LASTEXITCODE -ne 0) {
        throw 'Static files could not be prepared.'
    }

    $oldLocation = Get-Location
    try {
        Set-Location $backend
        $env:DJANGO_SETTINGS_MODULE = 'config.settings'
        $env:PYTHONPATH = $backend
        & $python (Join-Path $AppDir 'tools\create-first-admin.py')
        if ($LASTEXITCODE -ne 0) {
            throw 'Administrator setup failed.'
        }
    }
    finally {
        Set-Location $oldLocation
        Remove-Item Env:\DJANGO_SETTINGS_MODULE -ErrorAction SilentlyContinue
        Remove-Item Env:\PYTHONPATH -ErrorAction SilentlyContinue
    }

    New-Item -ItemType File -Path $setupComplete -Force | Out-Null
    Write-Output 'Setup completed. Start AKS VisionX from the Start Menu shortcut.'
}
finally {
    if ($transcriptStarted) {
        try {
            Stop-Transcript -ErrorAction Stop | Out-Null
        }
        catch {
            if ($_.Exception.Message -notmatch 'host is not currently transcribing') {
                throw
            }
        }
    }
}
