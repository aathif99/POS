@echo off
cd /d "%~dp0"
if not exist dist\index.html (echo Build the app before starting. & pause & exit /b 1)
node scripts\portable.mjs || (pause & exit /b 1)
echo Visit http://127.0.0.1:3000 when POS ready appears. Leave this window open.
call npm.cmd start
pause
