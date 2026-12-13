@echo off
cd /d "%~dp0"
docker compose --env-file .env.docker exec pos node --import tsx scripts/maintenance.ts backup
pause
