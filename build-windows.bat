@echo off
setlocal
cd /d "%~dp0"
py -3 -m pip install -r requirements-desktop.txt || exit /b 1
if not exist network-bin mkdir network-bin
if not exist network-bin\cloudflared.exe powershell -NoProfile -Command "Invoke-WebRequest -Uri 'https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-windows-amd64.exe' -OutFile 'network-bin/cloudflared.exe'" || exit /b 1
network-bin\cloudflared.exe --version || exit /b 1
py -3 -m PyInstaller --noconfirm --clean --onefile --windowed --name PentagonIsland --paths . --collect-all uvicorn --collect-all webview --collect-all fastapi --collect-all starlette --collect-all jinja2 --add-data "network-bin;network-bin" --add-data "templates;templates" --add-data "static;static" desktop\launcher.py || exit /b 1
echo Built dist\PentagonIsland.exe
