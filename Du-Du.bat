@echo off
cd /d "C:\Lembretes Postit\dudu-v2"
rem 28/12: enquanto existir .estavel\USAR, abre a ultima versao publicada (copia em .estavel)
if exist ".estavel\USAR" (
  start "" "node_modules\electron\dist\electron.exe" ".estavel"
) else (
  start "" "node_modules\electron\dist\electron.exe" .
)
exit
