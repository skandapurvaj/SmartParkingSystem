# System Architecture, Algorithms & Complexity Analysis

## 1. System Architecture Diagram

```mermaid
flowchart TB
    UI["Frontend GUI\nHTML5 · CSS3 · JavaScript · Chart.js (Offline)"]
    API["C++17 REST API Server\ncpp-httplib (127.0.0.1:8080)"]
    PM["ParkingManager (Mutex-Synchronized Orchestrator)"]

    subgraph DS["Custom C++17 Data Structures"]
        HT["HashTable\n(Separate Chaining)\nO(1) avg Search/Insert/Delete"]
        LL["SinglyLinkedList\n(Node* Pointers, Rule of 5)"]
        FQ["4× WaitingQueue\n(FIFO, front_/rear_)\nO(1) Enqueue/Dequeue"]
        PQ["4× PriorityQueue\n(Binary Min-Heap)\nO(log n) Insert/ExtractMin"]
        HS["HeapSort\nO(n log n) In-Place"]
    end

    subgraph SVC["Services & Sub-Managers"]
        RM["ReservationManager\nExpiry & Eligibility"]
        BS["BillingSystem\nINR Ceiling-Hour Receipts"]
        AM["AnalyticsManager\nReal Data + Sliding Window"]
        FM["FileManager\nAtomic JSON Persistence"]
    end

    DB[("JSON Storage\nconfig.json · parking_state.json · history.json")]

    UI <-->|HTTP / JSON| API
    API --> PM
    PM --> HT
    HT --> LL
    PM --> FQ
    PM --> PQ
    PM --> HS
    PM --> RM
    PM --> BS
    PM --> AM
    PM --> FM
    FM <--> DB
```

---

## 2. Smart Parking Allocation Flowchart

```mermaid
flowchart TD
    A["Vehicle Arrives\n(reg, type, priority, eligibility, resRef)"] --> B["Normalize & Validate\nRegistration Number"]
    B -->|Invalid| ERR1["Return HTTP 400"]
    B -->|Valid| C["HashTable.search(reg)"]
    C -->|Found| ERR2["Reject Duplicate (HTTP 409)"]
    C -->|Not Found| D["Verify Priority, Eligibility\n& Optional Reservation"]
    D --> E{"Active Matching\nReservation Slot?"}
    E -->|Yes| F["Claim Reserved Slot\nMark Reservation USED"]
    E -->|No| G["Scan s Slots for Nearest\nAvailable Compatible Slot"]
    G --> H{"Compatible Slot\nFound?"}
    H -->|Yes| I["Assign Slot · status = PARKED\nSet entryTime = now"]
    F --> I
    I --> J["HashTable.insert(vehicle)\nLog Trace & Persist JSON"]
    H -->|No| K["HashTable.insert(vehicle, WAITING)"]
    K --> L{"Priority == REGULAR?"}
    L -->|Yes| M["Category WaitingQueue.enqueue()\nO(1) FIFO"]
    L -->|No| N["Category PriorityQueue.insert()\nO(log n) Min-Heap Sift-Up"]
    M --> O["Return Queue Position (HTTP 202)"]
    N --> O
```

---

## 3. Core Algorithms & Pseudocode

### A. Polynomial Rolling Hash (`HashTable::hashFunction`)
```text
function hashFunction(rawKey, bucketCount):
    key ← normalizeAlphanumericUppercase(rawKey)
    hash ← 0
    base ← 31
    for each char ch in key:
        val ← (digit ? ch-'0'+1 : letter ? ch-'A'+11 : byte(ch)+1)
        hash ← hash * base + val
    return hash mod bucketCount
```

### B. Binary Min-Heap Sift-Up (`MinHeap::siftUp`)
```text
function siftUp(i):
    while i > 0:
        p ← floor((i - 1) / 2)
        if compare(data[i], data[p]):   // lower priority, or lower seq if tied
            swap(data[i], data[p])
            i ← p
        else:
            break
```

### C. Binary Min-Heap Sift-Down (`MinHeap::siftDown`)
```text
function siftDown(i, n):
    loop:
        l ← 2*i + 1
        r ← 2*i + 2
        smallest ← i
        if l < n and compare(data[l], data[smallest]): smallest ← l
        if r < n and compare(data[r], data[smallest]): smallest ← r
        if smallest ≠ i:
            swap(data[i], data[smallest])
            i ← smallest
        else:
            break
```

### D. Bottom-Up Heap Construction (`MinHeap::buildHeap`) — O(n)
```text
function buildHeap(items):
    data ← items
    for i from floor(len(data)/2) - 1 down to 0:
        siftDown(i, len(data))
```

### E. Vehicle Exit & Automatic Reallocation
```text
function vehicleExit(rawReg):
    reg ← normalize(rawReg)
    v ← hashTable.search(reg)
    if v == null: return 404
    if v.status ≠ PARKED: return 400
    duration ← exitTime - v.entryTime     // waiting time excluded
    billedHours ← ceil(duration / 3600)   // minimum 1 hour
    charges ← billedHours * hourlyRate(v.type)
    history.append(record)
    hashTable.remove(reg)
    slot.release()
    cat ← slot.category
    if not priorityQueues[cat].isEmpty():
        nextV ← priorityQueues[cat].extractMin()
    else if not waitingQueues[cat].isEmpty():
        nextV ← waitingQueues[cat].dequeue()
    if nextV exists and isCompatible(nextV, slot.category):
        assign(nextV, slot, entryTime=exitTime)
        hashTable.update(nextV)
    persistStateAtomic()
```

### F. Fixed-Size Sliding Window Peak Hours (`AnalyticsManager`)
```text
function peakWindow(hourlyArrivals[24], W):
    windowSum ← sum(hourlyArrivals[0..W-1])
    bestSum ← windowSum; bestStart ← 0
    for i from W to 23:
        windowSum ← windowSum + hourlyArrivals[i] - hourlyArrivals[i - W]
        if windowSum > bestSum:
            bestSum ← windowSum
            bestStart ← i - W + 1
    return (bestStart, bestStart + W, bestSum)
```

---

## 4. Time & Space Complexity Summary

| Data Structure | Operation | Best / Avg Time | Worst Time | Space |
|---|---|---|---|---|
| **Hash Table** (Separate Chaining) | Insert / Search / Delete / Update | **O(1)** | **O(n)** | O(n + m) |
| **Singly Linked List** | Insert at End (tail ptr) | **O(1)** | **O(1)** | O(n) |
| **Singly Linked List** | Search / Delete / Traverse | **O(n)** | **O(n)** | O(n) |
| **FIFO Waiting Queue** | `enqueue()` / `dequeue()` / `peek()` / `isEmpty()` / `size()` | **O(1)** | **O(1)** | O(n) |
| **FIFO Waiting Queue** | `cancelVehicle()` | **O(n)** | **O(n)** | O(n) |
| **Binary Min-Heap / Priority Queue** | `insert()` (sift-up) | **O(log n)** | **O(log n)** | O(n) |
| **Binary Min-Heap / Priority Queue** | `extractMin()` (sift-down) | **O(log n)** | **O(log n)** | O(n) |
| **Binary Min-Heap / Priority Queue** | `peek()` | **O(1)** | **O(1)** | O(n) |
| **Binary Min-Heap / Priority Queue** | `buildHeap()` (bottom-up) | **O(n)** | **O(n)** | O(n) |
| **Binary Min-Heap / Priority Queue** | `cancelVehicle()` (linear scan + sift) | **O(n)** | **O(n)** | O(n) |
| **Heap Sort** | Sort `k` history records | **O(k log k)** | **O(k log k)** | O(1) aux |
| **Slot Allocation Scan** | Nearest compatible free slot (`s` slots) | **O(s)** | **O(s)** | O(s) |
| **Sliding Window Peak** | Peak continuous `W`-hour window (24 hrs) | **O(24) = O(1)** | **O(24) = O(1)** | O(1) |

*Note:* End-to-end vehicle entry combines duplicate hash lookup `O(1)` avg, slot compatibility scan `O(s)`, hash insertion `O(1)` avg, and optional queue enqueue `O(1)` or min-heap insertion `O(log n)`.
