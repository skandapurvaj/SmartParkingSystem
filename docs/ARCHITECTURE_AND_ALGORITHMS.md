# Park-Smart 2.0 — System Architecture, Workflows, Algorithms & Complexity

## 1. Full-Stack System Architecture

```mermaid
flowchart TB
    subgraph Client["Frontend (Offline-Bundled, Zero Build Step)"]
        LP["Public Landing Page (/)\nLive Anonymous Stats + 3D Preview"]
        AUTHUI["Auth UI (/login, /register)\nArgon2id + HttpOnly Cookie + CSRF"]
        USERUI["Customer Portal (/user/*)\n3D Map · Reserve · Queue · Checkout · QR"]
        ADMINUI["Admin Console (/admin/*)\nUsers · Payments · Audit · ADS Visualizer"]
    end

    API["C++17 REST API Server (cpp-httplib)\nStrict RBAC Middleware · Rate Limiter · CSRF"]

    subgraph Managers["Orchestration & Security Layer"]
        AM_AUTH["AuthManager\nArgon2id · Sessions · AuditLog"]
        PM["ParkingManager (std::mutex)\nAllocation · Reallocation · Privacy Filter"]
        PAY["PaymentManager\nServer Quotes · Idempotency · QR Receipts"]
        RES["ReservationManager\nExpiry Sweep · Eligibility"]
        AN["AnalyticsManager\nReal Data · Sliding Window"]
    end

    subgraph ADS["Mandatory Custom C++17 Data Structures"]
        HT["HashTable\n(Separate Chaining)"]
        LL["SinglyLinkedList\n(Node*, Rule of 5)"]
        FQ["4× WaitingQueue\n(FIFO, front_/rear_)"]
        PQ["4× PriorityQueue\n(Binary Min-Heap)"]
        HS["HeapSort\nO(n log n) In-Place"]
    end

    DB[("Atomic JSON Storage (DATA_DIR)\nconfig · parking_state · history · users\nsessions · payments · quotes · receipts · audit_log")]

    LP <-->|Public API| API
    AUTHUI <-->|Cookie + JSON| API
    USERUI <-->|User API + CSRF| API
    ADMINUI <-->|Admin API + CSRF| API
    API --> AM_AUTH
    API --> PM
    API --> PAY
    PM --> RES
    PM --> AN
    PM --> HT
    HT --> LL
    PM --> FQ
    PM --> PQ
    PM --> HS
    AM_AUTH <--> DB
    PM <--> DB
    PAY <--> DB
```

---

## 2. User Journey Workflow (Reserve → Park → Pay → QR Receipt)

```mermaid
flowchart TD
    A["Landing Page (/)"] --> B["Register / Login"]
    B -->|role = USER| C["User Dashboard (/user/dashboard)"]
    C --> D["Add Vehicle (My Vehicles)"]
    D --> E["Find Parking / 3D Map"]
    E --> F{"Compatible Slot Free?"}
    F -->|Yes| G["Reserve Slot (optional)\nOR Check In Immediately"]
    F -->|No| H["Join Custom FIFO Queue\nor Priority Min-Heap"]
    H --> I["Auto-Allocated When Slot Frees"]
    G --> J["Active Parking Session"]
    I --> J
    J --> K["Request Checkout Quote\n(Server Calculates INR Bill)"]
    K --> L["Simulated Payment\n(Demo UPI / Card / Cash)"]
    L -->|FAILED / CANCELLED| M["Slot Stays Active — Retry Allowed"]
    M --> L
    L -->|SUCCESS| N["Complete Exit + Release Slot\n+ Auto-Allocate Next Waiting"]
    N --> O["Digital Receipt + Opaque QR Code\n(/api/receipts/verify/PSQR-...)"]
```

---

## 3. Admin & Security Workflow

```mermaid
flowchart TD
    A["Admin Login (/login)"] -->|ADMIN_EMAIL / ADMIN_PASSWORD| B["Argon2id Verify + Session Cookie + CSRF"]
    B --> C["Admin Console (/admin/dashboard)"]
    C --> D["Users & Verify\n(Accessible / Emergency Permits)"]
    C --> E["Live 2D/3D Map\n(Full Plate Visibility)"]
    C --> F["Payments + CSV\n+ QR Verification Box"]
    C --> G["Staff Exit Override\n(Mandatory Reason → Audit Log)"]
    C --> H["Security Audit Log"]
    C --> I["ADS Visualizer\n(Hash · List · Queue · Heap · Sort · Sliding Window)"]
```

---

## 4. Core Algorithms & Pseudocode

### A. Polynomial Rolling Hash (`HashTable::hashFunction`)
```text
function hashFunction(rawKey, bucketCount):
    key ← normalizeAlphanumericUppercase(rawKey)
    hash ← 0; base ← 31
    for each ch in key:
        val ← (digit ? ch-'0'+1 : letter ? ch-'A'+11 : byte(ch)+1)
        hash ← hash * base + val
    return hash mod bucketCount
```

### B. Binary Min-Heap Sift-Up / Sift-Down (`MinHeap`)
```text
parent(i) = floor((i - 1) / 2), left(i) = 2i + 1, right(i) = 2i + 2

siftUp(i):
    while i > 0 and comp(data[i], data[parent(i)]):
        swap(data[i], data[parent(i)])
        i ← parent(i)

siftDown(i, n):
    while true:
        l ← 2i+1; r ← 2i+2; smallest ← i
        if l < n and comp(data[l], data[smallest]): smallest ← l
        if r < n and comp(data[r], data[smallest]): smallest ← r
        if smallest == i: break
        swap(data[i], data[smallest]); i ← smallest
```

### C. Argon2id Password Verification & Session Security
```text
hash   = argon2id_hash_encoded(t=2, m=19456 KiB, p=1, password, csprng_salt_16B)
verify = argon2id_verify(hash, candidate_password)
login:
    if rateLimited(email) or rateLimited(ip): return 429
    if !verify(storedHash, password): recordFailure(); audit(LOGIN_FAILED); return 401
    issue opaque 32B session token (HttpOnly; SameSite=Lax; Secure on HTTPS)
    issue separate 24B CSRF token checked via X-CSRF-Token on POST/PUT/DELETE
```

### D. Fixed-Size Sliding Window Peak Hours (`AnalyticsManager`)
```text
windowSum = sum(hourlyArrivals[0..W-1])
for i from W to 23:
    windowSum += hourlyArrivals[i] - hourlyArrivals[i - W]
    track maximum window
```

---

## 5. Time & Space Complexity Summary

| Data Structure / Feature | Operation | Average | Worst | Space |
|---|---|---|---|---|
| **Hash Table** (Separate Chaining) | Insert / Search / Delete | **O(1)** | **O(n)** | O(n + m) |
| **Singly Linked List** | Tail Insert / Search / Delete | **O(1) / O(n) / O(n)** | **O(1) / O(n) / O(n)** | O(n) |
| **FIFO Waiting Queue** | `enqueue` / `dequeue` / `peek` / `cancel` | **O(1) / O(1) / O(1) / O(n)** | **O(1) / O(1) / O(1) / O(n)** | O(n) |
| **Binary Min-Heap / Priority Queue** | `insert` / `extractMin` / `peek` / `buildHeap` / `cancel` | **O(log n) / O(log n) / O(1) / O(n) / O(n)** | Same | O(n) |
| **Heap Sort** | Sort completed records | **O(k log k)** | **O(k log k)** | O(1) aux |
| **Nearest Compatible Slot Scan** | Linear scan (`s` slots) | **O(s)** | **O(s)** | O(s) |
| **Sliding Window Peak** | 24-hour continuous window | **O(24) = O(1)** | **O(1)** | O(1) |
| **Argon2id Hashing** | Hash / Verify password | Intentionally memory-hard (19 MiB, t=2) | Same | 19 MiB |
| **QR Receipt Verification** | Lookup by opaque `qrRef` | O(log r) map lookup | O(log r) | O(r) |

---

## 6. Persistence & Migration Strategy
- All records use **atomic `.tmp` → backup → rename** writes (`FileManager::saveJsonAtomic`).
- Existing `parking_state.json` and `history.json` schemas are **100% backward compatible** with v1.
- New Park-Smart 2.0 files (`users.json`, `sessions.json`, `payments.json`, `quotes.json`, `receipts.json`, `audit_log.json`) initialize cleanly on first boot without overwriting existing parking records.
- On **Render**: mount a Persistent Disk at `/app/data` (paid plan) for durable storage; on free-tier ephemeral storage, the server cleanly re-seeds demo data on restart.
