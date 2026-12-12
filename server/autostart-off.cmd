@echo off
rem TeXTogether: stop starting the compiler by itself. Double-click this file once.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0autostart.ps1" -Off
pause
