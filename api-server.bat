@echo off
title Loop Play - API Server
set "PATH=C:\Program Files\nodejs;%PATH%"
cd /d "%~dp0"
echo Iniciando API na porta 3001...
node server\index.js
echo.
echo ERRO: O servidor parou. Veja a mensagem acima.
pause
