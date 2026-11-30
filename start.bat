@echo off
chcp 65001 >nul
cd /d "%~dp0backend"
node -e "const [a,b]=process.versions.node.split('.').map(Number);if(a<22||(a===22&&b<13))process.exit(1);require('node:sqlite')" >nul 2>nul
if errorlevel 1 (
  echo Can Node.js 22.13 tro len co node:sqlite. Xem README.md.
  pause
  exit /b 1
)
if not exist "node_modules\express\package.json" (
  echo Dang cai thu vien tu package-lock.json...
  call npm ci --no-audit --no-fund
  if errorlevel 1 (
    echo Cai thu vien that bai. Kiem tra ket noi mang va chay lai.
    pause
    exit /b 1
  )
)
node src/server.js --open
pause
