@echo off
REM Start DocuSense locally.
REM   run.bat          real analysis (needs GEMINI_API_KEY in .env)
REM   run.bat --mock   offline demo mode, no API key needed
cd /d "%~dp0"
python server.py %*
if errorlevel 1 pause
