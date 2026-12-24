@echo off
title Ambilaja Server
cd /d "%~dp0"

if exist ".venv\Scripts\python.exe" goto :start_server

echo ==========================================
echo   Setup pertama kali - menyiapkan Ambilaja
echo ==========================================

set "PY_CMD="
py -3 --version >nul 2>&1
if not errorlevel 1 set "PY_CMD=py -3"

if not defined PY_CMD (
    python --version >nul 2>&1
    if not errorlevel 1 set "PY_CMD=python"
)

if not defined PY_CMD (
    if exist "%LOCALAPPDATA%\Python\bin\python.exe" set PY_CMD="%LOCALAPPDATA%\Python\bin\python.exe"
)

if not defined PY_CMD (
    echo [ERROR] Python tidak ditemukan.
    echo Silakan install Python 3.10+ dari https://www.python.org/downloads/
    echo Pastikan centang "Add Python to PATH" saat instalasi.
    pause
    exit /b 1
)

echo Membuat virtual environment (.venv)...
%PY_CMD% -m venv .venv
if errorlevel 1 (
    echo [ERROR] Gagal membuat virtual environment.
    pause
    exit /b 1
)

echo Menginstal dependensi (hanya sekali di awal)...
".venv\Scripts\python.exe" -m pip install -r requirements.txt
if errorlevel 1 (
    echo [ERROR] Gagal menginstal dependensi. Periksa koneksi internet Anda.
    pause
    exit /b 1
)

echo Setup selesai!
echo.

:start_server
echo ==========================================
echo   Ambilaja - server berjalan
echo   Buka: http://127.0.0.1:8000
echo   Tutup jendela ini untuk mematikan server
echo ==========================================

rem Buka browser setelah server siap (tunggu 4 detik di background)
start "" /b cmd /c "timeout /t 4 /nobreak >nul & start http://127.0.0.1:8000"

".venv\Scripts\python.exe" -m uvicorn app:app --host 127.0.0.1 --port 8000

echo.
echo Server berhenti. Jika ada error, lihat pesan di atas.
pause
