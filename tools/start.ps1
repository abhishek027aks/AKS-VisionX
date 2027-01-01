param(
    [Parameter(Mandatory = $true)]
    [string]$AppDir
)

$ErrorActionPreference = 'Stop'
$AppDir = (Resolve-Path $AppDir).Path
$python = Join-Path $AppDir '.venv-ai\Scripts\python.exe'
$pythonPath = [System.IO.Path]::GetFullPath($python)
$backend = Join-Path $AppDir 'backend'
$dataDir = Join-Path $env:LOCALAPPDATA 'AKS VisionX\data'
$logDir = Join-Path $env:LOCALAPPDATA 'AKS VisionX\logs'
$pidFile = Join-Path $dataDir 'server.pid'
$stdout = Join-Path $logDir 'server.out.log'
$stderr = Join-Path $logDir 'server.err.log'
$firstPort = 8000
$lastPort = 8099
$googleSignInPort = 5173

function Get-VisionXServerPort([string]$CommandLine) {
    if ($CommandLine -match '127\.0\.0\.1:(\d{4,5})') {
        $port = [int]$Matches[1]
        if (
            $port -eq $googleSignInPort -or
            ($port -ge $firstPort -and $port -le $lastPort)
        ) {
            return $port
        }
    }

    return $null
}

function Test-VisionXServer([int]$Port) {
    try {
        $health = Invoke-RestMethod `
            -Uri "http://127.0.0.1:$Port/api/health/" `
            -TimeoutSec 2
        return $health.status -eq 'ok' -and
            $health.service -eq 'AKS VisionX API'
    }
    catch {
        return $false
    }
}

function Find-FreePort {
    $listener = $null
    try {
        $listener = [System.Net.Sockets.TcpListener]::new(
            [System.Net.IPAddress]::Parse('127.0.0.1'),
            $googleSignInPort
        )
        $listener.Start()
        return $googleSignInPort
    }
    catch [System.Net.Sockets.SocketException] {
        throw "Port $googleSignInPort is unavailable. Google sign-in requires http://localhost:$googleSignInPort. Close the app using this port and try again."
    }
    finally {
        if ($listener) {
            $listener.Stop()
        }
    }
}

if (-not (Test-Path $python)) {
    throw 'The Python environment is missing. Rerun the AKS VisionX installer.'
}

New-Item -ItemType Directory -Force -Path $dataDir, $logDir | Out-Null

if (Test-Path $pidFile) {
    $runningId = 0
    if ([int]::TryParse((Get-Content $pidFile -Raw), [ref]$runningId)) {
        $running = Get-CimInstance Win32_Process -Filter "ProcessId = $runningId"
        if (
            $running -and
            [System.StringComparer]::OrdinalIgnoreCase.Equals(
                $running.ExecutablePath,
                $pythonPath
            ) -and
            $running.CommandLine -like '*manage.py*runserver*' -and
            $running.CommandLine -like '*--noreload*'
        ) {
            $runningPort = Get-VisionXServerPort $running.CommandLine
            if ($runningPort -and (Test-VisionXServer $runningPort)) {
                if ($runningPort -eq $googleSignInPort) {
                    Start-Process "http://localhost:$runningPort/"
                    exit 0
                }

                Stop-Process -Id $runningId
                Wait-Process -Id $runningId -Timeout 10 -ErrorAction SilentlyContinue
            }
        }
    }
    Remove-Item $pidFile -Force
}

$port = Find-FreePort
$process = Start-Process `
    -FilePath $python `
    -ArgumentList @('manage.py', 'runserver', "127.0.0.1:$port", '--noreload') `
    -WorkingDirectory $backend `
    -WindowStyle Hidden `
    -RedirectStandardOutput $stdout `
    -RedirectStandardError $stderr `
    -PassThru

$process.Id | Set-Content -Path $pidFile -Encoding ascii
Start-Sleep -Seconds 3
$process.Refresh()

if ($process.HasExited) {
    Remove-Item $pidFile -Force -ErrorAction SilentlyContinue
    throw "Django exited during startup. Review $stderr."
}

$ready = $false
for ($attempt = 0; $attempt -lt 30; $attempt++) {
    if (Test-VisionXServer $port) {
        $ready = $true
        break
    }

    Start-Sleep -Seconds 1
    $process.Refresh()
    if ($process.HasExited) { break }
}

if (-not $ready) {
    $process.Refresh()
    if (-not $process.HasExited) {
        Stop-Process -Id $process.Id
    }
    Remove-Item $pidFile -Force -ErrorAction SilentlyContinue
    throw "Django did not become ready. Review $stderr."
}

Start-Process "http://localhost:$port/"
