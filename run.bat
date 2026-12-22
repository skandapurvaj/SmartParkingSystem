@echo off
setlocal
cd /d "%~dp0"

echo ========================================================
echo   Park-Smart 2.0 — Build and Run (C++17 + Argon2id)
echo ========================================================

if not exist build mkdir build

set GPP=g++
set GCC=gcc
where g++ >nul 2>nul
if errorlevel 1 (
    if exist "C:\msys64\ucrt64\bin\g++.exe" (
        set "PATH=C:\msys64\ucrt64\bin;%PATH%"
        set "GPP=C:\msys64\ucrt64\bin\g++.exe"
        set "GCC=C:\msys64\ucrt64\bin\gcc.exe"
    ) else (
        echo [ERROR] g++ compiler not found in PATH or C:\msys64\ucrt64\bin
        pause
        exit /b 1
    )
)

echo [1/3] Compiling vendored Argon2id C library...
"%GCC%" -O2 -Ithird_party/argon2 -c third_party/argon2/argon2.c -o build/argon2.o
"%GCC%" -O2 -Ithird_party/argon2 -c third_party/argon2/core.c -o build/core.o
"%GCC%" -O2 -Ithird_party/argon2 -c third_party/argon2/encoding.c -o build/encoding.o
"%GCC%" -O2 -Ithird_party/argon2 -c third_party/argon2/ref.c -o build/ref.o
"%GCC%" -O2 -Ithird_party/argon2 -c third_party/argon2/thread.c -o build/thread.o
"%GCC%" -O2 -Ithird_party/argon2 -c third_party/argon2/blake2/blake2b.c -o build/blake2b.o
if errorlevel 1 ( echo [ERROR] Argon2id compile failed. & pause & exit /b 1 )

echo [2/3] Compiling Park-Smart 2.0 REST API server...
"%GPP%" -std=c++17 -O2 -Wall -Wextra -DWIN32_LEAN_AND_MEAN -D_WIN32_WINNT=0x0A00 -Ithird_party -Ithird_party/argon2 -Ibackend backend/main.cpp build/argon2.o build/core.o build/encoding.o build/ref.o build/thread.o build/blake2b.o -lws2_32 -lbcrypt -o build/smart_parking_server.exe
if errorlevel 1 ( echo [ERROR] Server compile failed. & pause & exit /b 1 )

echo [3/3] Starting Park-Smart 2.0 on http://127.0.0.1:8080 ...
start "" http://127.0.0.1:8080
build\smart_parking_server.exe --port 8080 --data-dir data --frontend-dir frontend
