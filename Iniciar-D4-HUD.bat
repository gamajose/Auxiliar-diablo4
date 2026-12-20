@echo off
cd /d "%~dp0"

rem Fecha o HUD que ja estiver aberto (so o Electron desta pasta)
powershell -NoProfile -Command "$exe = (Resolve-Path 'node_modules\electron\dist\electron.exe').Path; Get-Process electron -ErrorAction SilentlyContinue | Where-Object { $_.Path -eq $exe } | Stop-Process -Force"

rem Abre o HUD sem deixar janela de terminal
start "" "node_modules\electron\dist\electron.exe" .
