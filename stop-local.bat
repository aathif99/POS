@echo off
cd /d "%~dp0"
echo Close the POS server with Ctrl+C first.
pause
node scripts\portable.mjs stop
pause
