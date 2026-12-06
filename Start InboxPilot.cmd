@echo off
title InboxPilot
setlocal
cd /d "%~dp0"
if exist "runtime\node.exe" (
  "runtime\node.exe" "src\server.mjs" --open
) else (
  where node >nul 2>nul
  if errorlevel 1 (
    echo Node.js is missing. Use the Windows portable download or install Node.js 22 or newer from https://nodejs.org.
    pause
    exit /b 1
  )
  node "src\server.mjs" --open
)
if errorlevel 1 pause
