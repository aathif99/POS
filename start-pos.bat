@echo off
cd /d "%~dp0"
docker compose --env-file .env.docker up -d --no-build --pull never || (pause & exit /b 1)
start "" http://127.0.0.1:3000
