@echo off
title Install Node.js for the Halyard Freight Quote Desk
echo Installing Node.js LTS with winget (Windows Package Manager).
echo If Windows asks for permission to make changes, click Yes.
echo.
winget install --id OpenJS.NodeJS.LTS --exact --source winget --accept-package-agreements --accept-source-agreements
echo.
echo Done. You can close this window and double-click "Start Quote Desk".
pause
