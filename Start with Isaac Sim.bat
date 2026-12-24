@echo off
cd /d "%~dp0"
set PY=python
where py >nul 2>nul && set PY=py -3
%PY% -m pip install --quiet websockets numpy
start "Floorlight Studio" %PY% serve.py --zed
%PY% bridge\zed_bridge.py --stream 127.0.0.1:30000
pause
