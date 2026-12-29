# Park-Smart — Smart Parking Slot Allocation System

**Live Demo (Render):** https://smartparkingsystem-gma6.onrender.com/  
**GitHub Repository:** https://github.com/skandapurvaj/SmartParkingSystem

A full-stack **Smart Parking Management System** built in **C++17** with custom **Advanced Data Structures** and a modern light-theme web experience.

## Key Features
- **Public Landing Page (`/`)**: Minimal light-theme website with photorealistic automotive hero, live anonymous parking availability, interactive parking map preview, and transparent INR rates.
- **Authentication & RBAC (`/login`, `/register`)**: Split-screen auth pages backed by **Argon2id** password hashing (vendored official `phc-winner-argon2`), `HttpOnly` + `SameSite=Lax` cookies, CSRF protection, per-email login rate limiting, session expiry, and strict `USER` / `ADMIN` role enforcement.
- **Customer Portal (`/user/dashboard`)**: Streamlined 5-item navigation (**Home**, **Find Parking**, **My Parking**, **Activity**, **Profile**), context-aware Home dashboard, unified Find Parking flow with 2D/3D/List map and nearest compatible recommendation, reservations with countdowns, live queue tracking, simulated checkout (`DEMO_UPI`, `DEMO_CARD`, `DEMO_CASH`), and QR-verified digital receipts.
- **Admin Console (`/admin/dashboard`)**: Collapsible sidebar navigation, clickable KPIs, real operational alerts, **Live Vehicles** view with live duration/estimate ticks, searchable Vehicle Entry & backend-verified Exit preview, compact 2D SVG & interactive 3D parking maps, FIFO & Priority Queue views with collapsible technical pointers/heap arrays, Reservation filters & countdowns, Payments with clear Demo vs. Billed separation, Analytics with date-range filtering, User Management details drawer & eligibility verification, paginated Audit Logs, and isolated **System Settings** (50-slot / 6-slot viva demo switch, Load Demo, Reset).
- **Security Headers**: `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, and `Content-Security-Policy` applied to served HTML pages.

---

## Core Custom C++17 Data Structures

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
- `/` — Landing page (anonymous live availability & pricing)
- `/login` — Sign in
- `/register` — Customer registration (always creates `USER` role)
- `/dashboard` — Redirects to `/login`
- `GET /api/health`, `GET /api/public/availability`, `GET /api/public/pricing`, `GET /api/receipts/verify/{qrRef}`

### Customer Portal (`USER` / `ADMIN`)
- `/user/dashboard` (SPA tabs: Home, Find Parking, My Parking, Activity, Profile)
- `GET/PUT /api/user/profile`, `GET/POST/PUT/DELETE /api/user/vehicles`, `GET /api/user/slots`, `POST /api/user/parking/request`, `GET /api/user/parking/active`, `GET/DELETE /api/user/queue`, `GET/POST/DELETE /api/user/reservations`, `GET /api/user/history`, `POST /api/user/checkout`, `POST /api/user/payment`, `GET /api/user/receipts`

### Admin Console (`ADMIN` only — 401/403 enforced server-side)
- `/admin/dashboard` (Operations, Queue & Reservations, Reports, Administration)
- Key admin endpoints: `/api/dashboard`, `/api/slots`, `/api/vehicles/entry`, `/api/vehicles/exit`, `/api/vehicles/search`, `/api/admin/checkout-preview`, `/api/admin/users`, `/api/admin/vehicles/verify`, `/api/admin/payments`, `/api/admin/payments/export`, `/api/admin/audit`, `/api/admin/exit-override`, `/api/history`, `/api/history/export`, `/api/analytics`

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

> **Production security:** When `RENDER` or `PRODUCTION=1` is set, the server will **never** create a default fallback admin password. Always configure `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `ADMIN_NAME`, and `FORCE_SECURE_COOKIE=1` in your Render environment settings.

---

## Windows 11 Build & Run (VS Code)

Double-click `run.bat`, or run in PowerShell (with MSYS2 UCRT64 installed):

```powershell
cd "C:\Users\SHIVA KESHAV\.gemini\antigravity\scratch\SmartParkingSystem"
$env:PATH = "C:\msys64\ucrt64\bin;$env:PATH"

# Compile vendored Argon2id C library
gcc -O2 -Ithird_party/argon2 -c third_party/argon2/argon2.c third_party/argon2/core.c third_party/argon2/encoding.c third_party/argon2/ref.c third_party/argon2/thread.c third_party/argon2/blake2/blake2b.c
Move-Item *.o build\

# Compile & run all 20 automated tests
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

## Persistence & Render Deployment

- **Local:** Atomic `.tmp` JSON writes in `data/` (`config.json`, `parking_state.json`, `history.json`, `users.json`, `sessions.json`, `payments.json`, `quotes.json`, `receipts.json`, `audit_log.json`).
- **Render Paid Plan (durable storage):** Attach a **Persistent Disk** mounted at `/app/data` (see commented `disk:` block in `render.yaml`).
- **Render Free Tier:** Runs cleanly with ephemeral JSON files; state resets on redeploy/restart and re-seeds demo parking data automatically.

---

## Additional Documentation
- [docs/ARCHITECTURE_AND_ALGORITHMS.md](docs/ARCHITECTURE_AND_ALGORITHMS.md)
- [docs/DEMO_GUIDE.md](docs/DEMO_GUIDE.md)
- [docs/VIVA_QA.md](docs/VIVA_QA.md)
