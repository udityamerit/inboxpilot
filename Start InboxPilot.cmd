@echo off
title InboxPilot
setlocal
cd /d "%~dp0"
rem Since 0.3.0 InboxPilot opens in its own window (InboxPilot.exe). This launcher stays for shortcuts made by older
rem versions; it opens the desktop app when there is one, and otherwise runs InboxPilot in the browser.
if exist "InboxPilot.exe" (
  start "" "InboxPilot.exe"
  exit /b 0
)
if exist "runtime\node.exe" (
  "runtime\node.exe" "src\server.mjs" --open
) else (
  where node >nul 2>nul
  if errorlevel 1 (
    echo Node.js is missing. Use the Windows download or install Node.js 24 or newer from https://nodejs.org.
    pause
    exit /b 1
  )
  node "src\server.mjs" --open
)
if errorlevel 1 pause
