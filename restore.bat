@echo off
cd /d "%~dp0"
set /p "file=Enter backup filename (shop-....dump) from backups folder: "
docker compose --env-file .env.docker stop pos || exit /b 1
docker compose --env-file .env.docker run --no-deps --rm -e RESTORE_FILE="%file%" pos node --import tsx scripts/maintenance.ts restore
if errorlevel 1 (echo Restore failed. POS remains stopped. Review database before restarting. & pause & exit /b 1)
call start-pos.bat
