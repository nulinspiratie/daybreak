@echo off
cd /d "%~dp0"
if /i not "%~1"=="--no-browser" start "" http://127.0.0.1:47815
bun run start
