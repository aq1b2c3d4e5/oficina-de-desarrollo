@echo off
cd /d "%~dp0"
start "" http://localhost:4321
node oficina-3d\server.js
