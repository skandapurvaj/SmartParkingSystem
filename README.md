# Park-Smart 2.0 — Smart Parking Slot Allocation System

**Live v1 Demo (Render):** https://smartparkingsystem-gma6.onrender.com/  
**Active Upgrade Branch:** `feature/parksmart-v2`

A full-stack, production-style **Smart Parking Management System** upgraded from the original B.Tech CSE (AI & ML) **Advanced Data Structures** project. Preserves 100% of the custom **C++17** data structures and live ADS Visualizer while adding:

- **Public Landing Page (`/`)** with live **Three.js 3D lot preview** & anonymous availability/pricing
- **Secure Authentication (`/login`, `/register`)** powered by **Argon2id** (vendored official `phc-winner-argon2`), HttpOnly + SameSite cookies, CSRF tokens, session expiration, and login rate limiting
- **Role-Based Access Control (RBAC)** separating **Customer Portal (`/user/*`)** and **Admin Console (`/admin/*`)**
- **Interactive 3D Parking Map (Three.js)** with procedural cars/bikes/EVs/charging stations, OrbitControls, Top/Perspective/Reset/Fullscreen, privacy-filtered customer view, and automatic 2D WebGL fallback
- **Digital Reservations, Check-In & Live Queue Tracking** backed by custom C++ FIFO queues & Binary Min-Heap priority queues
- **Simulated Checkout & Payment System** (`DEMO_UPI`, `DEMO_CARD`, `DEMO_CASH`) with server-calculated INR totals, failure/cancel retries, idempotency guards, and atomic slot release + auto-reallocation
- **QR-Verified Digital Receipts** encoding opaque verifiable references (`/api/receipts/verify/{qrRef}`)
- **Admin Extensions**: User Management & Eligibility Verification, Payment Transactions (filter + CSV export), Security Audit Log, and Staff Exit Override (reason required)

---

## Mandatory Custom C++17 Data Structures (Preserved)

| Module | Structure | File | Complexity |
|---|---|---|---|
| **Module 1** | Custom Hash Table (Separate Chaining) | `backend/data_structures/HashTable.h` | O(1) avg / O(n) worst |
| **Module 2** | Custom Singly Linked List | `backend/data_structures/LinkedList.h` | O(1) tail insert / O(n) search & delete |
| **Module 5** | Custom FIFO Waiting Queue | `backend/data_structures/WaitingQueue.h` | O(1) enqueue/dequeue/peek / O(n) cancel |
| **Module 9** | Custom Binary Min-Heap | `backend/data_structures/MinHeap.h` | O(log n) insert/extract / O(n) buildHeap |
| **Module 10** | Custom Priority Queue | `backend/data_structures/PriorityQueue.h` | Priority `1..4` + FIFO `arrivalSequence` |
| **Module 10** | Custom Heap Sort | `backend/data_structures/HeapSort.h` | O(n log n) time, O(1) aux space |
| **Lab Mod 1** | Fixed-Size Sliding Window | `backend/managers/AnalyticsManager.h` | O(24) peak-hour window detection |

Zero STL containers (`std::unordered_map`, `std::queue`, `std::priority_queue`) replace the mandatory structures.

---

## Application Routes

### Public
- `/` — Landing page (anonymous live availability + interactive 3D preview)
- `/login` — Sign in
- `/register` — Customer registration (always creates `USER` role)
- `GET /api/public/availability`, `GET /api/public/pricing`, `GET /api/receipts/verify/{qrRef}`

### Customer Portal (`USER` / `ADMIN`)
- `/user/dashboard`, `/user/parking`, `/user/map`, `/user/vehicles`, `/user/reservations`, `/user/active`, `/user/history`, `/user/receipts`, `/user/profile`

### Admin Console (`ADMIN` only — 401/403 enforced server-side)
- `/admin/dashboard` (plus Entry, Exit, 2D/3D Map, FIFO Queue, Priority Queue, Search, Reservations, History/HeapSort, Analytics, **DS Visualizer**, **Users & Verify**, **Payments**, **Audit Log**)

---

## Environment Variables & Admin Provisioning

Copy `.env.example` to `.env` locally (never commit `.env` or secrets):

```env
PORT=8080
DATA_DIR=data
FORCE_SECURE_COOKIE=0
ADMIN_NAME=Park-Smart Admin
ADMIN_EMAIL=admin@parksmart.local
ADMIN_PASSWORD=ChangeThisStrongPassword123
```

> **Local dev default:** If `ADMIN_PASSWORD` is unset on a fresh local database with no admin user yet, a default local admin (`admin@parksmart.local` / `Admin@12345`) is provisioned and logged in `audit_log.json`. **Always override `ADMIN_EMAIL` and `ADMIN_PASSWORD` in Render environment variables.**

---

## Windows 11 Build & Run (VS Code)

Double-click `run.bat`, or run in PowerShell:

```powershell
cd "C:\Users\SHIVA KESHAV\.gemini\antigravity\scratch\SmartParkingSystem"
$env:PATH = "C:\msys64\ucrt64\bin;$env:PATH"

# Compile vendored Argon2id C library
gcc -O2 -Ithird_party/argon2 -c third_party/argon2/argon2.c third_party/argon2/core.c third_party/argon2/encoding.c third_party/argon2/ref.c third_party/argon2/thread.c third_party/argon2/blake2/blake2b.c
Move-Item *.o build\

# Compile & run all 19 automated tests
g++ -std=c++17 -O2 -Wall -Wextra -DWIN32_LEAN_AND_MEAN -D_WIN32_WINNT=0x0A00 -Ithird_party -Ithird_party/argon2 -Ibackend tests\test_main.cpp build\argon2.o build\core.o build\encoding.o build\ref.o build\thread.o build\blake2b.o -lbcrypt -o build\smart_parking_tests.exe
.\build\smart_parking_tests.exe

# Compile & run server
g++ -std=c++17 -O2 -Wall -Wextra -DWIN32_LEAN_AND_MEAN -D_WIN32_WINNT=0x0A00 -Ithird_party -Ithird_party/argon2 -Ibackend backend\main.cpp build\argon2.o build\core.o build\encoding.o build\ref.o build\thread.o build\blake2b.o -lws2_32 -lbcrypt -o build\smart_parking_server.exe
.\build\smart_parking_server.exe --port 8080 --data-dir data --frontend-dir frontend
```

Or build with CMake:
```powershell
cmake -B build -DCMAKE_BUILD_TYPE=Release
cmake --build build --config Release
ctest --test-dir build --output-on-failure
```

---

## Persistence & Render Deployment Plan

- **Local:** Atomic `.tmp` JSON writes in `data/` (`config.json`, `parking_state.json`, `history.json`, `users.json`, `sessions.json`, `payments.json`, `quotes.json`, `receipts.json`, `audit_log.json`).
- **Render Paid Plan (Recommended for durable cloud data):** Attach a **Persistent Disk** mounted at `/app/data` (see commented `disk:` block in `render.yaml`).
- **Render Free Tier:** Works cleanly with zero crashes; filesystem is ephemeral so runtime state resets on redeploy/restart and re-seeds fresh demo data automatically.
- **Deploy workflow:** Keep `main` untouched until `feature/parksmart-v2` passes all tests and you approve merging & pushing. Set `ADMIN_EMAIL`, `ADMIN_PASSWORD`, and `FORCE_SECURE_COOKIE=1` in Render dashboard.
- **Rollback:** In Render, select the previous successful `main` deploy and click **Rollback**, or `git checkout main && git push`.

---

## Additional Documentation
- [docs/ARCHITECTURE_AND_ALGORITHMS.md](docs/ARCHITECTURE_AND_ALGORITHMS.md)
- [docs/VIVA_QA.md](docs/VIVA_QA.md)
