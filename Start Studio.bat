@echo off
cd /d "%~dp0"
where py >nul 2>nul && (py -3 serve.py) || (python serve.py)
if errorlevel 1 echo Python 3 is needed. Get it from python.org, then run this again.
pause
