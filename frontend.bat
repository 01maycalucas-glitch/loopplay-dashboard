@echo off
title Loop Play - Frontend
set "PATH=C:\Program Files\nodejs;%PATH%"
cd /d "%~dp0"
echo Iniciando Frontend na porta 8080...
node_modules\.bin\vite --port 8080
echo.
echo ERRO: O frontend parou. Veja a mensagem acima.
pause
