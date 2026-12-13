@echo off
cd /d "%~dp0"
where docker >nul || (echo Install Docker Desktop and start it first. & pause & exit /b 1)
if not exist .env.docker powershell -NoProfile -Command "$vals='DB_PASSWORD','SETUP_KEY','STORE_ID','SYNC_TOKEN'; foreach($key in $vals){$v=[guid]::NewGuid().ToString(); if($key -ne 'STORE_ID'){$v=$v.Replace('-','')+[guid]::NewGuid().ToString('N')}; Add-Content -Encoding ascii .env.docker ($key+'='+$v)}"
if not exist backups mkdir backups
docker compose --env-file .env.docker up -d --build || (pause & exit /b 1)
echo Use this setup key only on first registration.
findstr /b SETUP_KEY .env.docker
echo Open http://127.0.0.1:3000 after the database starts.
pause
