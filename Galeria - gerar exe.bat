@echo off
rem Gera o .exe da Galeria do Du-Du sozinha (pasta dist-galeria).
cd /d "%~dp0"
call npm run dist:galeria
if exist dist-galeria explorer dist-galeria
pause
