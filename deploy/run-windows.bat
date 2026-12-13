@echo off
setlocal
cd /d "%~dp0.."

if not exist ".venv\Scripts\python.exe" (
  echo Creating Python virtual environment...
  python -m venv .venv
  .venv\Scripts\pip.exe install -r requirements.txt
)

if not exist "frontend\dist\index.html" (
  echo Building frontend UI...
  pushd frontend
  call npm install --no-audit --no-fund
  call npm run build
  popd
)

if not exist ".env" (
  copy ".env.example" ".env" >nul
)

echo Starting Stock Manager on http://localhost:5000 ...
.venv\Scripts\python.exe wsgi.py
