@echo off
rem TeXTogether: compile on this computer. Double-click this file and keep the window open.
cd /d "%~dp0"
where node >nul 2>nul || (echo Node.js is not installed. Get the LTS version from https://nodejs.org/ and run this again. & pause & exit /b 1)
if not exist node_modules (echo Installing, one time only... & call npm install --omit=dev --no-audit --no-fund || (pause & exit /b 1))
node server.js --local
pause
