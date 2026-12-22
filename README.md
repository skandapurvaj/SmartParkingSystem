# Smart Parking Slot Allocation System (C++17 + ADS)

A complete, full-stack academic **Advanced Data Structures (ADS)** project built in **C++17** with a custom REST API backend (`cpp-httplib`), JSON persistence (`nlohmann/json`), offline **Chart.js** analytics, and a modern responsive web UI + **live Data Structure Visualizer**.

> **Academic Integrity Guarantee:** Zero STL containers are used as replacements for mandatory data structures. `HashTable`, `SinglyLinkedList`, `WaitingQueue`, `MinHeap`, `PriorityQueue`, and `HeapSort` are all custom C++17 implementations. JavaScript handles only rendering, charts, and REST API calls.

---

## Core Data Structures Implemented (C++17)

| Module | Data Structure | File | Key Features |
|---|---|---|---|
| **Module 1** | Custom Hash Table (Separate Chaining) | `backend/data_structures/HashTable.h` | Polynomial rolling hash (`base=31`), alphanumeric normalization, duplicate detection, collision chaining via custom `SinglyLinkedList`, load factor & comparison traces |
| **Module 2** | Custom Singly Linked List | `backend/data_structures/LinkedList.h` | Explicit `Node*` pointers, Rule-of-5 deep copy/move/destructor, `insertAtEnd`, `deleteByPredicate`, `search`, `traverse`, zero memory leaks |
| **Module 5** | Custom FIFO Waiting Queue | `backend/data_structures/WaitingQueue.h` | Linked-list-based with `front_` & `rear_` pointers, O(1) `enqueue`/`dequeue`/`peek`/`size`, O(n) `cancelVehicle`, separate queues per slot category |
| **Module 9** | Custom Binary Min-Heap | `backend/data_structures/MinHeap.h` | Zero-based indexing (`(i-1)/2`, `2i+1`, `2i+2`), `siftUp`, `siftDown`, `heapify`, bottom-up O(n) `buildHeap`, `extractMin`, `removeSelected`, `validateHeapProperty` |
| **Module 10** | Custom Priority Queue | `backend/data_structures/PriorityQueue.h` | Backed by `MinHeap`; priority `1=Emergency < 2=Accessible < 3=Reservation < 4=Regular`, FIFO tie-breaker via `arrivalSequence`, strict slot compatibility |
| **Module 10** | Custom Heap Sort | `backend/data_structures/HeapSort.h` | In-place O(n log n) sorting of completed parking records by `duration`, `charges`, or `entryTime` (asc/desc) with comparison & swap tracing |
| **Lab Mod 1** | Fixed-Size Sliding Window | `backend/managers/AnalyticsManager.h` | Identifies busiest continuous N-hour arrival window across 24 hours from real records |

---

## Project Structure

```
SmartParkingSystem/
├── backend/
│   ├── main.cpp
│   ├── models/
│   │   ├── Types.h
│   │   ├── Vehicle.h
│   │   ├── ParkingSlot.h
│   │   └── OperationTrace.h
│   ├── data_structures/
│   │   ├── LinkedList.h
│   │   ├── HashTable.h
│   │   ├── WaitingQueue.h
│   │   ├── MinHeap.h
│   │   ├── PriorityQueue.h
│   │   └── HeapSort.h
│   ├── services/
│   │   ├── BillingSystem.h
│   │   └── FileManager.h
│   ├── managers/
│   │   ├── ReservationManager.h
│   │   ├── AnalyticsManager.h
│   │   └── ParkingManager.h
│   └── routes/
│       └── ApiRoutes.h
├── frontend/
│   ├── index.html
│   ├── css/styles.css
│   ├── js/{api.js, charts.js, visualizer.js, app.js}
│   └── assets/chart.umd.min.js
├── third_party/{httplib.h, json.hpp}
├── data/
│   ├── config.json          # 50-slot default (30 car, 10 bike, 5 EV, 5 accessible)
│   ├── config_demo6.json    # 6-slot viva full-queue demonstration config
│   ├── parking_state.json   # Auto-generated persistent state
│   └── history.json         # Auto-generated completed parking sessions
├── tests/test_main.cpp      # 13 automated unit & integration tests
├── docs/
│   ├── ARCHITECTURE_AND_ALGORITHMS.md
│   └── VIVA_QA.md
├── CMakeLists.txt
├── run.bat
└── README.md
```

---

## Windows 11 Build & Run Instructions (VS Code)

### Option 1: One-Click Script
Double-click `run.bat` (or run `.\run.bat` in VS Code terminal). It compiles the server & tests with MSYS2 UCRT64 `g++`, launches the REST API on `http://127.0.0.1:8080`, and opens your browser.

### Option 2: Manual `g++` (MSYS2 UCRT64)
Open PowerShell in `SmartParkingSystem/`:

```powershell
$env:PATH = "C:\msys64\ucrt64\bin;$env:PATH"

# 1. Build and run automated unit & integration tests
g++ -std=c++17 -O2 -Wall -Wextra -Ithird_party -Ibackend tests\test_main.cpp -o build\smart_parking_tests.exe
.\build\smart_parking_tests.exe

# 2. Build the C++17 REST API server
g++ -std=c++17 -O2 -Wall -Wextra -DWIN32_LEAN_AND_MEAN -D_WIN32_WINNT=0x0A00 -Ithird_party -Ibackend backend\main.cpp -lws2_32 -o build\smart_parking_server.exe

# 3. Run the server (serves both API and frontend on http://127.0.0.1:8080)
.\build\smart_parking_server.exe --port 8080 --data-dir data --frontend-dir frontend
```

### Option 3: CMake (if installed)
```powershell
cmake -B build -DCMAKE_BUILD_TYPE=Release
cmake --build build --config Release
ctest --test-dir build --output-on-failure
.\build\smart_parking_server.exe --port 8080 --data-dir data --frontend-dir frontend
```

---

## Deploying the Full App

The C++ server serves both the frontend and REST API, so GitHub Pages alone cannot host the full application. To deploy it on Render:

1. Push the `Dockerfile` at the repository root to GitHub.
2. In Render, create a **Web Service** and connect this repository. Select **Docker** as the runtime.
3. Deploy the service. Render provides a public HTTPS URL when the deployment succeeds.
4. The deployed app is available at [Smart Parking Slot Allocation System](https://smartparkingsystem-gma6.onrender.com/).

The container listens on Render's `PORT` and binds to `0.0.0.0`. File-based parking history and state are stored in the container; configure persistent storage on the hosting provider if that data must survive restarts or redeployments.

## Live 6-Slot Viva Demonstration Walkthrough

1. Open `http://127.0.0.1:8080`.
2. In the top bar, switch the dropdown from **50-Slot Production** to **6-Slot Viva Demo**.
3. Click **⚡ Load Demo** — this parks 6 regular cars (`P01`–`P06`), adds 2 regular cars to the FIFO Queue (`KA02BA0007`, `KA02BB0008`), and inserts 1 emergency car into the Binary Min-Heap (`KA99EM0009`).
4. Open **Parking Map** and click any occupied slot (e.g. `P01`) → click **Exit & Auto-Allocate**.
   - **Observe:** `KA99EM0009` (Emergency, Priority 1) automatically takes `P01` *ahead* of the FIFO queue!
5. Exit another slot → `KA02BA0007` takes it before `KA02BB0008` (strict FIFO order).
6. Open **DS Visualizer** to show your lecturer:
   - **Hash Table:** Bucket array, collisions, linked-list chains, and animated key search trace.
   - **FIFO Queue:** `FRONT` / `REAR` pointers and `node → next → NULL`.
   - **Binary Min-Heap:** Raw array representation, SVG Complete Binary Tree, and Step-by-Step Sift-Up / Sift-Down trace replay.
   - **Complexity Analyzer:** Asymptotic complexity vs. live measured counts and microseconds.

---

## REST API Endpoints

| Method | Endpoint | Purpose |
|---|---|---|
| `GET` | `/api/dashboard` | Real-time KPIs, occupancy, revenue, recent activity |
| `GET` | `/api/slots` | All parking slots with occupancy & assigned vehicle details |
| `POST` | `/api/vehicles/entry` | Validate, hash-check duplicates, allocate nearest slot or queue |
| `POST` | `/api/vehicles/exit` | Calculate INR bill, generate receipt, auto-allocate freed slot |
| `GET` | `/api/vehicles/search?registration=` | Custom `HashTable` search with traversal trace |
| `GET` | `/api/queue` | All category FIFO waiting queues |
| `DELETE` | `/api/queue/{registration}` | Cancel vehicle from FIFO queue (O(n)) |
| `GET` | `/api/priority-queue` | All category min-heap priority queues (array + logical order) |
| `DELETE` | `/api/priority-queue/{registration}` | Cancel vehicle from priority queue (O(n)) |
| `GET` | `/api/reservations` | List reservations (auto-sweeps expired ones) |
| `POST` | `/api/reservations` | Create validated reservation |
| `DELETE` | `/api/reservations/{id}` | Cancel active reservation and release slot |
| `GET` | `/api/history` | Filtered records sorted via custom C++ `HeapSort` |
| `GET` | `/api/history/export` | Download history as CSV |
| `GET` | `/api/receipt/{recordId}` | Retrieve printable receipt JSON |
| `GET` | `/api/analytics` | Real analytics + sliding window peak |
| `GET` | `/api/structures/hash-table` | Live buckets, chains, load factor & optional `?search=` trace |
| `GET` | `/api/structures/queue` | Live linked-list queue snapshot |
| `GET` | `/api/structures/heap` | Live min-heap array & tree metadata |
| `GET` | `/api/structures/operations` | Complexity table & recent operation traces |
| `POST` | `/api/demo/switch-config` | Switch between `default50` and `demo6` |
| `POST` | `/api/demo/populate` | Load realistic demonstration dataset |
| `POST` | `/api/demo/reset` | Clear active state |

---

## Billing Rules (INR)

- **Standard Car:** ₹30 / hr
- **Bike / Two-Wheeler:** ₹10 / hr
- **Electric Vehicle (EV):** ₹40 / hr
- **Accessible Car:** ₹30 / hr
- **Rounding Rule:** Ceiling to the next full hour (`(durationSeconds + 3599) / 3600`), minimum 1 hour charge.
- **Fairness:** Waiting time in FIFO/Priority queues is **excluded** from billing; charges accrue strictly while parked in a slot.
