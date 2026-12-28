@echo off
rem Gera o Eizou sozinho e portatil (um .exe so, sem instalar) em dist-bancada\
rem 28/12. Precisa ter rodado "npm install" uma vez (ja rodou, se o Du-Du abre pelo codigo).
cd /d "%~dp0"
echo Gerando o Eizou portatil... (demora uns minutos na primeira vez)
call npm run dist:bancada
if errorlevel 1 (
  echo.
  echo Deu erro. Copie as ultimas linhas acima e mande para o Claude.
  pause
  exit /b 1
)
explorer "%~dp0dist-bancada"
echo Pronto: o arquivo "Eizou ... portatil.exe" esta na pasta que abriu.
pause
