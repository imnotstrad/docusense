@echo off
REM Offline demo mode: canned replies, no API key needed.
cd /d "%~dp0"
python server.py --mock
if errorlevel 1 pause
