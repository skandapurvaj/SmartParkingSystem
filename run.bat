@echo off
setlocal
cd /d "%~dp0"

echo ========================================================
echo   Smart Parking Slot Allocation System - Build and Run
echo ========================================================

if not exist build mkdir build

set GPP=g++
where g++ >nul 2>nul
if errorlevel 1 (
    if exist "C:\msys64\ucrt64\bin\g++.exe" (
        set "PATH=C:\msys64\ucrt64\bin;%PATH%"
        set "GPP=C:\msys64\ucrt64\bin\g++.exe"
    ) else (
        echo [ERROR] g++ compiler not found in PATH or C:\msys64\ucrt64\bin
        echo Please install MSYS2 UCRT64 toolchain or add g++ to PATH.
        pause
        exit /b 1
    )
)

echo [1/3] Compiling Smart Parking REST API server (C++17)...
"%GPP%" -std=c++17 -O2 -Wall -Wextra -DWIN32_LEAN_AND_MEAN -D_WIN32_WINNT=0x0A00 -Ithird_party -Ibackend backend\main.cpp -lws2_32 -o build\smart_parking_server.exe
if errorlevel 1 (
    echo [ERROR] Server compilation failed.
    pause
    exit /b 1
)

echo [2/3] Compiling automated test suite...
"%GPP%" -std=c++17 -O2 -Wall -Wextra -Ithird_party -Ibackend tests\test_main.cpp -o build\smart_parking_tests.exe
if errorlevel 1 (
    echo [ERROR] Test compilation failed.
    pause
    exit /b 1
)

echo [3/3] Starting server on http://127.0.0.1:8080 ...
start "" http://127.0.0.1:8080
build\smart_parking_server.exe --port 8080 --data-dir data --frontend-dir frontend
