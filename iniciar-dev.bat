@echo off
chcp 65001 >nul
title Eletronica Digital OS - Servidor (3001)
cd /d "%~dp0"

where node >nul 2>nul
if not errorlevel 1 goto check_npm
if not exist "C:\Program Files\nodejs\node.exe" goto no_node
set "PATH=C:\Program Files\nodejs;%PATH%"

:check_npm
where npm >nul 2>nul
if not errorlevel 1 goto check_dotnet
if not exist "C:\Program Files\nodejs\npm.cmd" goto no_npm
set "PATH=C:\Program Files\nodejs;%PATH%"

:check_dotnet
where dotnet >nul 2>nul
if not errorlevel 1 goto check_deps
if not exist "C:\Program Files\dotnet\dotnet.exe" goto no_dotnet
set "PATH=C:\Program Files\dotnet;%PATH%"

:check_deps
if exist "node_modules" goto run_dev
echo Instalando dependencias com npm install...
call npm.cmd install
if errorlevel 1 goto err_install

:run_dev
echo Compilando frontend e iniciando servidor C# + SQL Server em http://localhost:3001 ...
call npm.cmd run dev
if errorlevel 1 (
    echo.
    echo [AVISO] O servidor terminou com erro.
)
pause
exit /b 0

:no_node
echo [ERRO] Node.js nao encontrado. Instale o Node.js LTS em https://nodejs.org/
pause
exit /b 1

:no_npm
echo [ERRO] npm nao encontrado. Reinstale o Node.js LTS.
pause
exit /b 1

:no_dotnet
echo [ERRO] .NET SDK nao encontrado. Instale o .NET SDK em https://dotnet.microsoft.com/
pause
exit /b 1

:err_install
echo [ERRO] Falha ao instalar dependencias.
pause
exit /b 1
