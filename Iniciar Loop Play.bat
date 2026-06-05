@echo off
title Loop Play
set "PATH=C:\Program Files\nodejs;%PATH%"
cd /d "%~dp0"

REM Encerra portas antigas
for /f "tokens=5" %%a in ('netstat -ano 2^>nul ^| findstr ":3001 :8080"') do taskkill /F /PID %%a >nul 2>&1

REM Abre API numa janela separada (fica aberta para ver erros)
start "Loop Play - API" cmd /k ""%~dp0api-server.bat""

REM Aguarda API subir
ping -n 6 127.0.0.1 >nul

REM Abre Frontend numa janela separada
start "Loop Play - Frontend" cmd /k ""%~dp0frontend.bat""

REM Aguarda Vite compilar
ping -n 14 127.0.0.1 >nul

REM Abre navegador
start http://localhost:8080
