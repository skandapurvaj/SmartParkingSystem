# Advanced Data Structures Viva Questions & Answers (30 Q&A)

**Project:** Smart Parking Slot Allocation System (C++17)

---

### 1. Why did you use a Hash Table for vehicle records instead of an array or linked list?
An array or linked list takes O(n) time to search for a vehicle by registration number. Our custom Hash Table achieves **O(1) average-case** lookup, insertion, and deletion by hashing the normalized registration number directly to a bucket index.

### 2. How do you handle hash collisions in your implementation?
Using **separate chaining** with our own custom `SinglyLinkedList<Vehicle>` at each bucket. When two keys hash to the same index, the new vehicle node is appended to that bucket's linked list.

### 3. Why do you normalize vehicle registration numbers before hashing?
Inputs like `ka-01 ab 1234`, `KA01AB1234`, and `ka01ab1234` represent the same vehicle. Normalizing removes spaces/hyphens and converts to uppercase so duplicate detection and searching remain consistent.

### 4. What is the load factor of a hash table and why does it matter?
Load factor $\alpha = n / m$ (number of stored vehicles divided by number of buckets). Higher $\alpha$ increases collision probability and average chain length, shifting search time from O(1) toward O(n).

### 5. Explain the worst-case time complexity of your Hash Table.
If all `n` registration numbers collide into a single bucket, that bucket's linked list has length `n`, so search/insert/delete degrades to **O(n)** linear traversal.

### 6. Why did you choose a prime number (17 for 50 slots, 7 for 6 slots) for the bucket count?
A prime modulus reduces clustering patterns produced by regular alphanumeric sequences (like `KA01AA0001`, `KA01AA0002`, ...) and distributes keys more uniformly across buckets.

### 7. Did you use `std::unordered_map`, `std::queue`, or `std::priority_queue`?
**No.** All mandatory data structures (`HashTable`, `SinglyLinkedList`, `WaitingQueue`, `MinHeap`, `PriorityQueue`, and `HeapSort`) are implemented from scratch in C++17. Only supporting utilities like `std::vector` and `std::string` are used.

### 8. Explain how your polynomial rolling hash works.
For each normalized character, we map digits (`0–9` → `1–10`) and letters (`A–Z` → `11–36`), then update `hash = hash * 31 + charVal`. Finally, we take `hash % bucketCount`.

### 9. How do you manage dynamic memory safely in `SinglyLinkedList` and `WaitingQueue`?
We implement the **Rule of Five** (destructor, deep copy constructor, copy assignment, move constructor, move assignment). The destructor iterates through every node and calls `delete`, preventing memory leaks and dangling pointers.

### 10. Why do you maintain both `head_` and `tail_` pointers in `SinglyLinkedList`?
Keeping a `tail_` pointer makes `insertAtEnd()` execute in **O(1)** time instead of traversing the entire list in O(n) every time a collision node is appended.

### 11. What happens during `cancelVehicle()` in the FIFO Queue if the cancelled node is at the front or rear?
- If it is the **front** node: `front_` advances to `curr->next`.
- If it is the **rear** node: `rear_` moves back to `prev`.
- If it was the **only** node: both `front_` and `rear_` become `nullptr`.

### 12. Why are separate FIFO queues and priority heaps maintained per slot category?
To prevent **head-of-line blocking** and enforce physical compatibility. For example, a waiting Bike must never block a waiting Standard Car when a Car slot opens, and an Emergency Car must never take an Accessible or EV Charging slot.

### 13. State the zero-based array index formulas for a Binary Min-Heap.
For a node at index `i`:
- Parent: `(i - 1) / 2`
- Left child: `2 * i + 1`
- Right child: `2 * i + 2`

### 14. What two invariants must a Binary Min-Heap always satisfy?
1. **Structural (Complete Binary Tree) Property:** All levels are filled except possibly the last, which is filled left-to-right (guaranteed by contiguous array storage).
2. **Heap Ordering Property:** Every parent is less than or equal to both of its children under the comparator.

### 15. How are equal-priority vehicles ordered in your Priority Queue?
Using a composite comparator: compare `priorityValue` first (`1` Emergency < `2` Accessible < `3` Reservation < `4` Regular). If tied, compare the monotonic `arrivalSequence` number so equal-priority vehicles are served in strict **FIFO** order.

### 16. What is the difference between the heap's array order and logical extraction order?
The heap array only guarantees that the *minimum* element is at index `0` and each parent ≤ children — it is **not** fully sorted. The logical extraction order is obtained by repeatedly calling `extractMin()`, which yields elements in exact priority + FIFO order.

### 17. Why is bottom-up `buildHeap()` O(n) instead of O(n log n)?
Most nodes are near the bottom of the tree and travel very short distances during `siftDown`. Half the nodes are leaves (height 0). Summing $\sum_{h=0}^{\log n} (n / 2^{h+1}) \cdot O(h)$ converges to **O(n)**, which we use when restoring priority queues from JSON on restart.

### 18. Explain how removing an arbitrary vehicle (`cancelVehicle`) from the Min-Heap works.
We linearly search the heap array in **O(n)** to locate index `idx`, replace it with the last element, pop the back, and then restore the heap invariant by calling `siftUp(idx)` if it is smaller than its parent, or `siftDown(idx)` otherwise (**O(log n)**).

### 19. How does `validateHeapProperty()` verify correctness?
It loops over every index `i` from `0` to `n-1`, checks that if `left < n` then `!(comp(data[left], data[i]))`, and if `right < n` then `!(comp(data[right], data[i]))`.

### 20. Can an Emergency standard car occupy an Accessible parking slot if standard slots are full?
**No.** Our `isCompatibleSlot()` check strictly enforces physical category compatibility and accessible eligibility. Emergency priority only elevates the vehicle inside the `STANDARD_CAR` priority queue.

### 21. Why did you implement Heap Sort on completed parking records?
To demonstrate another syllabus application of heaps (Module 10). Heap Sort provides guaranteed **O(n log n)** worst-case performance and **O(1)** auxiliary space, allowing history sorting by duration, charges, or entry time.

### 22. How does your billing rule handle waiting time and partial hours?
Billing starts at `entryTime` (when assigned a physical slot), **not** `arrivalTime`. Waiting time in queues is free. Partial hours are rounded up with the ceiling formula `(durationSeconds + 3599) / 3600`, with a minimum of 1 hour.

### 23. How do you ensure data structures remain synchronized when a vehicle exits?
All mutations in `ParkingManager` are guarded by a `std::mutex`. On exit: (1) bill & append history, (2) remove from `HashTable`, (3) free `ParkingSlot`, (4) check category `PriorityQueue` then `WaitingQueue`, (5) assign slot & update `HashTable`, (6) atomically write JSON.

### 24. How does your JSON persistence avoid corrupting saved files during a crash?
`FileManager::saveJsonAtomic()` writes serialized JSON to `<file>.tmp`, flushes and closes it, backs up the old file to `.bak`, and renames `.tmp` into place. On load, corrupted JSON throws a clear warning instead of being silently overwritten.

### 25. How do expired reservations get released?
`ReservationManager::releaseExpiredReservations()` runs before entries, exits, reads, and state restoration. Any `ACTIVE` reservation with `now >= expiresAt` becomes `EXPIRED`, clears its slot flags, and triggers auto-allocation for waiting vehicles in that category.

### 26. What is the Fixed-Size Sliding Window implemented in `AnalyticsManager`?
From Lab Module 1, it maintains a running sum of hourly arrivals over a continuous `W`-hour window across 24 hours. Sliding forward adds the entering hour and subtracts the leaving hour in **O(1)** per step (O(24) total) to detect peak hours.

### 27. What is the time complexity of the entire vehicle entry workflow?
Duplicate check in Hash Table (`O(1)` avg) + nearest compatible slot scan (`O(s)` where `s` is number of slots) + Hash Table insert (`O(1)` avg) + either FIFO enqueue (`O(1)`) or Min-Heap insert (`O(log n)`). Overall: **O(s + log n)** average, or **O(n + s)** if hash degrades to worst case.

### 28. Why separate the C++ backend and HTML/JS frontend via REST API?
It keeps all ADS logic in compiled, fast, type-safe C++17 while providing a modern, responsive, cross-platform browser GUI served locally from the same process (`http://127.0.0.1:8080`).

### 29. How does the Data Structure Visualizer prove the diagrams are real?
Every bucket chain, `FRONT`/`REAR` node pointer, heap array element, SVG tree edge, and sift-up/sift-down step comes directly from C++ `OperationTrace` snapshots returned by `/api/structures/*`.

### 30. What is the space complexity of each core structure?
- Hash Table: **O(n + m)** (n nodes + m bucket pointers)
- Singly Linked List: **O(n)**
- FIFO Queue: **O(n)**
- Binary Min-Heap / Priority Queue: **O(n)**
- Heap Sort: **O(1)** auxiliary space (in-place)

---

### Park-Smart 2.0 Security, 3D & Payments Viva Questions

### 31. Why did you choose Argon2id for password hashing instead of SHA-256 or MD5?
SHA-256/MD5 are fast general-purpose hashes vulnerable to GPU brute-force attacks. **Argon2id** (from the vendored official `phc-winner-argon2` reference C library) is memory-hard (19 MiB per hash), salted with OS CSPRNG randomness, and resistant to both GPU cracking and side-channel attacks.

### 32. How do you prevent users from registering as Administrators or accessing admin APIs?
Public `/api/auth/register` **hardcodes** `UserRole::USER` and ignores any client-supplied role. Every admin endpoint runs `requireAdmin()` server-side, verifying the HttpOnly session token and role—returning `401` (unauthenticated) or `403` (wrong role) and writing a `ROLE_DENIED` audit log entry.

### 33. How does CSRF protection work in Park-Smart 2.0?
Login issues a random `ps_session` **HttpOnly; SameSite=Lax** cookie *and* a separate `csrfToken` stored in browser `sessionStorage`. Every mutating cookie-authenticated request (`POST`/`PUT`/`DELETE`) must echo `X-CSRF-Token`, which the backend compares against the session's stored token.

### 34. How do you prevent brute-force login attacks?
`AuthManager` tracks failed login attempts by both normalized email and client IP address. After **5 failed attempts** within 5 minutes, subsequent attempts return **HTTP 429 Too Many Requests** until the lockout expires.

### 35. What happens if a simulated payment fails or is cancelled?
The quote stays active (`PENDING`), the vehicle remains **PARKED**, the slot is **not** released, and the failure/cancellation is recorded in `payments.json` and `audit_log.json`. The customer can safely retry checkout.

### 36. How do you prevent double payment or trusting tampered frontend prices?
Checkout quotes are computed strictly on the C++ backend (`PaymentManager::createQuote`). When payment is submitted, the backend uses the quote's authoritative `totalAmount` (ignoring any client price) and marks the quote `COMPLETED` on the first success so duplicate submissions return **HTTP 409**.

### 37. What data is encoded inside the receipt QR code?
Only an opaque random verification reference (`PSQR-...`) linked to `/api/receipts/verify/{qrRef}`. No passwords, emails, phone numbers, or payment credentials are encoded inside the QR code.

### 38. How does the Three.js 3D parking map stay synchronized with the C++ backend and respect privacy?
It polls `/api/user/slots` (for customers) or `/api/slots` (for admins) and renders meshes directly from the backend slot array. Customer API responses omit other drivers' registration numbers; if WebGL is unavailable, `ParkMap3D` automatically falls back to a clickable 2D grid.
