@echo off
rem Volta para a versao nova do Du-Du (a desta pasta, com as mudancas em andamento).
cd /d "C:\Lembretes Postit\dudu-v2"
if exist ".estavel\USAR" del ".estavel\USAR"
taskkill /f /im electron.exe >nul 2>&1
timeout /t 2 /nobreak >nul
start "" "node_modules\electron\dist\electron.exe" .
exit
