@echo off
title CardVault Local Server
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0serve.ps1"
if %ERRORLEVEL% NEQ 0 (
  echo.
  pause
)
