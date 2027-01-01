@echo off
setlocal
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0tools\stop.ps1" -AppDir "%~dp0"
if errorlevel 1 pause
