@echo off
cd /d "%~dp0"
title APOST

:: Node embarque si present, sinon celui de la machine.
:: Tout le reste (installation, verifications, affichage) est dans demarrage.js.
set "NODE_EXE=node"
if exist "%~dp0Node\node.exe" set "NODE_EXE=%~dp0Node\node.exe"
"%NODE_EXE%" -v >nul 2>&1
if errorlevel 1 (
  echo.
  echo   APOST a besoin de Node.js pour fonctionner.
  echo.
  echo   1. Telecharge la version LTS sur https://nodejs.org
  echo   2. Installe-la en laissant les choix par defaut
  echo   3. Double-clique a nouveau sur lancer-launcher.bat
  echo.
  pause
  exit /b 1
)

"%NODE_EXE%" "%~dp0launcher\demarrage.js"
:: Erreur : la fenetre reste ouverte pour etre lue. Remplace par une relance
:: (code negatif) ou ferme normalement : elle se ferme seule.
if errorlevel 1 pause
