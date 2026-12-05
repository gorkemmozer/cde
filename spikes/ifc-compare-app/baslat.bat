@echo off
rem IFC karsilastirma deneme uygulamasi (Windows): ilk calistirmada sanal ortam kurar, sonra sunucuyu acar.
cd /d "%~dp0"
if not exist .venv (
  py -3 -m venv .venv || python -m venv .venv || (echo Python 3.11+ bulunamadi & pause & exit /b 1)
  .venv\Scripts\python -m pip install --upgrade pip
  .venv\Scripts\python -m pip install -r requirements.txt || (pause & exit /b 1)
)
.venv\Scripts\python server.py
pause
