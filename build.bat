@echo off
setlocal
cd /d "%~dp0"
echo.
echo  NOTHING EXPLORER - build
echo  ------------------------

where cargo >nul 2>nul
if errorlevel 1 (
  echo  [x] Rust is missing. Install it from https://rustup.rs and re-run this file.
  pause & exit /b 1
)
where npm >nul 2>nul
if errorlevel 1 (
  echo  [x] Node.js is missing. Install the LTS version from https://nodejs.org and re-run this file.
  pause & exit /b 1
)

echo  [1/2] Installing the Tauri CLI...
call npm install || (pause & exit /b 1)

echo  [2/2] Building (the first build takes a few minutes)...
call npx tauri build || (
  echo.
  echo  [x] Build failed. If the error mentions "link.exe" or MSVC, install
  echo      Visual Studio Build Tools with "Desktop development with C++".
  pause & exit /b 1
)

echo.
echo  Done.
echo  App:       src-tauri\target\release\nothing-explorer.exe
echo  Installer: src-tauri\target\release\bundle\nsis\
explorer "src-tauri\target\release"
pause
