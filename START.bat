@echo off
setlocal
title AKS VisionX

if not exist "%~dp0.venv-ai\Scripts\python.exe" (
    echo AKS VisionX is not installed yet. Run the AKS VisionX installer first.
    pause
    exit /b 1
)

powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0tools\start.ps1" -AppDir "%~dp0"
if errorlevel 1 (
    echo AKS VisionX could not start. Check the log files under %%LOCALAPPDATA%%\AKS VisionX\logs.
    pause
)
