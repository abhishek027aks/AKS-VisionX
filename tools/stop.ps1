param(
    [Parameter(Mandatory = $true)]
    [string]$AppDir
)

$ErrorActionPreference = 'Stop'
$AppDir = (Resolve-Path $AppDir).Path
$pythonPath = [System.IO.Path]::GetFullPath(
    (Join-Path $AppDir '.venv-ai\Scripts\python.exe')
)
$pidFile = Join-Path $env:LOCALAPPDATA 'AKS VisionX\data\server.pid'

if (-not (Test-Path $pidFile)) {
    Write-Output 'AKS VisionX is not running.'
    exit 0
}

$processId = 0
if (-not [int]::TryParse((Get-Content $pidFile -Raw), [ref]$processId)) {
    Remove-Item $pidFile -Force
    throw 'The saved server process ID is invalid.'
}

$process = Get-CimInstance Win32_Process -Filter "ProcessId = $processId"
if (
    $process -and
    [System.StringComparer]::OrdinalIgnoreCase.Equals(
        $process.ExecutablePath,
        $pythonPath
    ) -and
    $process.CommandLine -like '*manage.py*runserver*' -and
    $process.CommandLine -like '*--noreload*' -and
    $process.CommandLine -match '127\.0\.0\.1:(\d{4,5})' -and
    (
        [int]$Matches[1] -eq 5173 -or
        ([int]$Matches[1] -ge 8000 -and [int]$Matches[1] -le 8099)
    )
) {
    Stop-Process -Id $processId
}

Remove-Item $pidFile -Force -ErrorAction SilentlyContinue
Write-Output 'AKS VisionX stopped.'
