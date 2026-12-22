# Park-Smart 2.0 — Project Demonstration & Viva Guide

Use this 5-minute walkthrough to impress evaluators by demonstrating both the **production user experience** and the **live C++17 Advanced Data Structures**.

---

## Part 1: Public Landing Page & Anonymous Privacy (30 sec)
1. Open `/` (`http://127.0.0.1:8080/` or live Render URL).
2. Point out the **Three.js interactive 3D lot preview** (rotate/zoom live!).
3. Point out **Live Parking Availability**: real slot counts from C++ `/api/public/availability`, with **zero vehicle registration numbers leaked**.

## Part 2: Customer Portal, Reservation, 3D Map & Simulated Payment (2 min)
1. Click **Register** (`/register`) and create a customer account (note: always receives `USER` role; password hashed with **Argon2id**).
2. Sign in → automatically redirects to `/user/dashboard`.
3. Go to **My Vehicles** → add `KA05EV1234` (or `KA01DEMO01`). Show **Edit** & **Remove**, and note Accessible/Emergency flags require admin verification.
4. Go to **Find Parking** → see only compatible free bays → click **Check In / Park Now** (or **Reserve** first, then **Check In** from *My Reservations*).
5. Open **3D Parking Map** → show your slot highlighted in **Electric Blue**, other occupied bays in **Red** (plates hidden for privacy!), try **Top View**, **Perspective**, **Reset**, and **Fullscreen**.
6. Open **Active Parking** → click **Request Exit & Pay**:
   - Click **Simulate Failure** first → show toast error and prove the slot **stays occupied**!
   - Retry and click **Confirm & Pay** → show the **Digital Receipt + QR Code**!
   - Copy the `PSQR-...` reference from under the QR code.

## Part 3: Admin Console, Security Audit & QR Verification (1 min)
1. Sign out and log in as Admin (`admin@parksmart.local` / your configured `ADMIN_PASSWORD`).
2. Open **Users & Verify** → show no password hashes exposed; click **Verify** on a vehicle to grant Accessible/Emergency permit via modal.
3. Open **Payments** → paste the copied `PSQR-...` reference into **Verify Digital Receipt QR Reference** → **✓ Verified Authentic Receipt**!
4. Show **Audit Log** tracking logins, failed payment, successful payment, and any **Staff-Authorized Exit Override** (with mandatory reason).

## Part 4: 6-Slot Viva Demo & Live DS Visualizer (1.5 min)
1. In the Admin top bar, switch config dropdown to **6-Slot Viva Demo** → click **⚡ Load Demo**.
   - Parks 6 cars (`P01`–`P06`), adds 2 regular cars to **FIFO Queue**, and 1 emergency car (`KA99EM0009`) to **Priority Min-Heap**.
2. Open **Parking Map** → toggle **Switch to 3D Map** (or use 2D Map) → click `P01` → **Exit & Auto-Allocate**.
   - **`KA99EM0009` (Emergency, P1)** immediately takes `P01` *ahead of* the FIFO queue!
3. Open **DS Visualizer**:
   - **Hash Table:** Trace lookup of a parked plate to animate bucket index + chain traversal.
   - **FIFO Queue:** Show explicit `FRONT` / `REAR` pointers and `next → NULL`.
   - **Binary Min-Heap:** Show backing array strip, SVG Complete Binary Tree, and **Play Steps** trace replay.
   - **Complexity Analyzer:** Contrast syllabus asymptotic bounds against live measured microseconds.
