@echo off
cd /d "%~dp0.."
if exist "Node\node.exe" (
  "Node\node.exe" "launcher\executer-avec-resume.js" %1
) else (
  node "launcher\executer-avec-resume.js" %1
)
