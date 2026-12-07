@echo off
chcp 65001 >nul
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0aplicar-cursores.ps1" -Restaurar
echo.
pause
