@echo off
title Halyard Freight Quote Desk
cd /d "%~dp0"
set "NODE=node"
where node >nul 2>nul
if errorlevel 1 (
  if exist "%ProgramFiles%\nodejs\node.exe" (
    set "NODE=%ProgramFiles%\nodejs\node.exe"
  ) else (
    echo Node.js is not installed on this computer.
    echo Double-click "Install Node.js" in this folder, then run this file again.
    pause
    exit /b 1
  )
)
start "" "http://localhost:3000"
"%NODE%" server.js
pause
