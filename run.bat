@echo off
title Ambilaja Server
cd /d "%~dp0"

if not exist ".venv\Scripts\python.exe" (
    echo [ERROR] Folder .venv tidak ditemukan di %~dp0
    pause
    exit /b 1
)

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
