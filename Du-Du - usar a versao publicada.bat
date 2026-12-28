@echo off
rem Usa a ultima versao publicada do Du-Du (copia em .estavel) ate voltar pela outra .bat ou pelas Configuracoes.
cd /d "C:\Lembretes Postit\dudu-v2"
if not exist ".estavel\package.json" (
  echo Ainda nao existe a copia da versao publicada.
  echo Abra o Du-Du e use Configuracoes ^> Sistema ^> Voltar para a versao publicada ^> Guardar agora.
  pause
  exit /b
)
echo Enquanto este arquivo existir, o Du-Du.bat abre a versao publicada.> ".estavel\USAR"
taskkill /f /im electron.exe >nul 2>&1
timeout /t 2 /nobreak >nul
start "" "node_modules\electron\dist\electron.exe" ".estavel"
exit
