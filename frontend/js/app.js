/* Main SPA Controller — Smart Parking Slot Allocation System
 * Communicates with the C++17 REST API for all state and data structures.
 */
(() => {
  let currentPage = "dashboard";
  let currentSlotsData = null;
  let lastAnalyticsData = null;
  let confirmCallback = null;

  const PAGE_TITLES = {
    dashboard: "Dashboard",
    entry: "Vehicle Entry",
    exit: "Vehicle Exit",
    map: "Interactive Parking Map",
    queue: "FIFO Waiting Queue",
    priority: "Priority Queue (Min-Heap)",
    search: "Vehicle Search",
    reservations: "Reservations",
    history: "Parking History",
    analytics: "Analytics",
    visualizer: "Data Structure Visualizer",
  };

  function esc(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function formatDuration(sec) {
    sec = Math.max(0, Math.floor(sec || 0));
    const h = Math.floor(sec / 3600);
    const m = Math.floor((sec % 3600) / 60);
    const s = sec % 60;
    if (h > 0) return `${h}h ${m}m`;
    if (m > 0) return `${m}m ${s}s`;
    return `${s}s`;
  }

  function catIcon(cat) {
    if (cat === "BIKE") return "🏍";
    if (cat === "EV_CHARGING" || cat === "EV") return "⚡";
    if (cat === "ACCESSIBLE_CAR") return "♿";
    return "🚗";
  }

  function catShortTag(cat) {
    if (cat === "BIKE") return "BIKE";
    if (cat === "EV_CHARGING") return "EV";
    if (cat === "ACCESSIBLE_CAR") return "ACC";
    return "STD";
  }

  function priorityBadge(pVal, label) {
    const cls = pVal === 1 ? "badge-red" : pVal === 2 ? "badge-purple" : pVal === 3 ? "badge-amber" : "badge-cyan";
    return `<span class="badge ${cls}">P${pVal} · ${esc(label)}</span>`;
  }

  /* ---------- Toasts & Modals ---------- */
  function showToast(message, type = "info") {
    const container = document.getElementById("toastContainer");
    const toast = document.createElement("div");
    toast.className = `toast ${type}`;
    toast.innerHTML = `<div style="flex:1;">${esc(message)}</div>`;
    container.appendChild(toast);
    setTimeout(() => {
      toast.style.opacity = "0";
      toast.style.transition = "opacity 0.25s";
      setTimeout(() => toast.remove(), 260);
    }, 3800);
  }

  window.openModal = (id) => document.getElementById(id).classList.add("open");
  window.closeModal = (id) => document.getElementById(id).classList.remove("open");

  function confirmAction(title, bodyHtml, onOk) {
    document.getElementById("confirmModalTitle").textContent = title;
    document.getElementById("confirmModalBody").innerHTML = bodyHtml;
    confirmCallback = onOk;
    openModal("confirmModal");
  }

  function showReceiptModal(receipt) {
    if (!receipt) return;
    document.getElementById("receiptModalBody").innerHTML = `
      <div class="receipt-sheet">
        <div style="text-align:center;margin-bottom:12px;">
          <h3 style="margin:0;">Smart Parking Plaza</h3>
          <div style="font-size:12px;color:var(--text-muted);" class="mono">${esc(receipt.receiptId)}</div>
        </div>
        <div class="receipt-row"><span>Registration</span><strong class="mono">${esc(receipt.registrationNumber)}</strong></div>
        <div class="receipt-row"><span>Vehicle Type</span><span>${esc(receipt.vehicleType)}</span></div>
        <div class="receipt-row"><span>Slot Assigned</span><strong class="mono">${esc(receipt.slotId)} (${esc(receipt.slotCategory)})</strong></div>
        <div class="receipt-row"><span>Priority</span><span>${esc(receipt.priorityCategory)}</span></div>
        <div class="receipt-row"><span>Entry Time</span><span class="mono">${esc(receipt.entryTime)}</span></div>
        <div class="receipt-row"><span>Exit Time</span><span class="mono">${esc(receipt.exitTime)}</span></div>
        <div class="receipt-row"><span>Parked Duration</span><strong>${esc(receipt.parkedDurationFormatted)}</strong></div>
        <div class="receipt-row"><span>Wait Time (Free)</span><span>${formatDuration(receipt.waitDurationSeconds)}</span></div>
        <div class="receipt-row"><span>Billed Hours</span><span>${receipt.billedHours} hr × ${esc(receipt.symbol || "₹")}${receipt.hourlyRate}/hr</span></div>
        <div class="receipt-row total"><span>Total Amount</span><span>${esc(receipt.symbol || "₹")}${Number(receipt.totalCharges).toFixed(2)}</span></div>
        <p style="font-size:11px;color:var(--text-muted);text-align:center;margin:10px 0 0;">${esc(receipt.note)}</p>
      </div>
    `;
    openModal("receiptModal");
  }

  function setOnline(online) {
    const dot = document.getElementById("serverStatusDot");
    const txt = document.getElementById("serverStatusText");
    dot.className = "status-dot" + (online ? "" : " offline");
    txt.textContent = online ? "Connected to C++ API" : "Backend Offline";
  }

  /* ---------- Navigation ---------- */
  window.navigateTo = async (page) => {
    currentPage = page;
    document.querySelectorAll(".nav-item").forEach((b) => b.classList.toggle("active", b.dataset.page === page));
    document.querySelectorAll(".page-view").forEach((v) => v.classList.toggle("active", v.id === `page-${page}`));
    document.getElementById("pageTitle").textContent = PAGE_TITLES[page] || "Smart Parking";
    document.getElementById("sidebar").classList.remove("mobile-open");
    await refreshCurrentPage();
  };

  async function refreshCurrentPage() {
    try {
      const dash = await API.getDashboard();
      setOnline(true);
      updateGlobalShell(dash);

      switch (currentPage) {
        case "dashboard": renderDashboard(dash); break;
        case "exit": await loadExitQuickChips(); break;
        case "map": await loadParkingMap(); break;
        case "queue": await loadFifoQueues(); break;
        case "priority": await loadPriorityQueues(); break;
        case "reservations": await loadReservations(); break;
        case "history": await loadHistory(); break;
        case "analytics": await loadAnalytics(); break;
        case "visualizer": await loadVisualizer(); break;
      }
    } catch (err) {
      setOnline(false);
      showToast(err.message, "error");
    }
  }

  function updateGlobalShell(dash) {
    document.getElementById("lotSubtitle").textContent = `${dash.lotName} · ${dash.occupiedSlots}/${dash.totalSlots} occupied`;
    document.getElementById("configSwitchSelect").value = dash.activeConfig || "default50";
    document.getElementById("navWaitingBadge").textContent = dash.waitingRegular || 0;
    document.getElementById("navPriorityBadge").textContent = dash.waitingPriority || 0;

    // Update billing rates table if available
    const rates = dash.billing?.ratesPerHour;
    if (rates) {
      const sym = dash.billing?.symbol || "₹";
      document.getElementById("billingRatesBody").innerHTML = `
        <tr><td>Standard Car</td><td class="mono">${esc(sym)}${rates.CAR ?? 30} / hr</td><td>Ceiling (min 1 hr)</td></tr>
        <tr><td>Bike / Two-Wheeler</td><td class="mono">${esc(sym)}${rates.BIKE ?? 10} / hr</td><td>Ceiling (min 1 hr)</td></tr>
        <tr><td>Electric Vehicle (EV)</td><td class="mono">${esc(sym)}${rates.EV ?? 40} / hr</td><td>Ceiling (min 1 hr)</td></tr>
        <tr><td>Accessible Car</td><td class="mono">${esc(sym)}${rates.ACCESSIBLE_CAR ?? 30} / hr</td><td>Ceiling (min 1 hr)</td></tr>
      `;
    }
  }

  /* ---------- Dashboard ---------- */
  async function renderDashboard(dash) {
    const warn = document.getElementById("loadWarningBanner");
    if (dash.loadWarning) {
      warn.style.display = "block";
      warn.textContent = dash.loadWarning;
    } else {
      warn.style.display = "none";
    }

    document.getElementById("kpiTotal").textContent = dash.totalSlots;
    document.getElementById("kpiAvailable").textContent = dash.availableSlots;
    document.getElementById("kpiOccupied").textContent = dash.occupiedSlots;
    document.getElementById("kpiReserved").textContent = dash.reservedSlots;
    document.getElementById("kpiWaiting").textContent = dash.waitingRegular;
    document.getElementById("kpiPriority").textContent = dash.waitingPriority;
    const occPct = Number(dash.occupancyPercent || 0);
    document.getElementById("kpiOccupancyPct").textContent = `${occPct.toFixed(1)}%`;
    document.getElementById("kpiOccPctMeta").textContent = `${occPct.toFixed(1)}% of capacity`;
    document.getElementById("kpiRevenue").textContent = `₹${Number(dash.dailyRevenue || 0).toFixed(0)}`;
    document.getElementById("kpiDeparturesMeta").textContent = `${dash.todayDepartures || 0} completed today`;
    document.getElementById("dashLoadFactorBadge").textContent =
      `Hash Load Factor: ${Number(dash.hashTableMetrics?.loadFactor || 0).toFixed(2)}`;

    const fill = document.getElementById("dashProgressFill");
    fill.style.width = `${Math.min(100, occPct)}%`;
    fill.classList.toggle("high", occPct >= 85);
    document.getElementById("dashProgressLabel").textContent = `${dash.occupiedSlots} / ${dash.totalSlots} slots occupied`;

    // Category summary cards from live slots
    const slotsRes = await API.getSlots();
    const cats = {};
    for (const s of slotsRes.slots || []) {
      if (!cats[s.category]) cats[s.category] = { label: s.categoryLabel, total: 0, occ: 0, res: 0, avail: 0 };
      cats[s.category].total++;
      if (s.occupied) cats[s.category].occ++;
      else if (s.reserved) cats[s.category].res++;
      else cats[s.category].avail++;
    }
    document.getElementById("dashCategoryGrid").innerHTML = Object.entries(cats).map(([k, v]) => `
      <div style="padding:12px 14px;border-radius:11px;background:var(--bg-subtle);border:1px solid var(--border);">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;">
          <strong style="font-size:13px;">${catIcon(k)} ${esc(v.label)}</strong>
          <span class="badge ${v.avail === 0 ? "badge-red" : "badge-green"}">${v.avail} free</span>
        </div>
        <div style="font-size:12px;color:var(--text-muted);">${v.occ} occupied · ${v.res} reserved · ${v.total} total</div>
      </div>
    `).join("");

    // Recent activity feed
    const actEl = document.getElementById("recentActivityList");
    const events = dash.recentActivity || [];
    if (!events.length) {
      actEl.innerHTML = `<div class="empty-state"><div class="empty-state-icon">📋</div><h4>No activity yet</h4><p>Park a vehicle or click Load Demo to get started.</p></div>`;
    } else {
      const iconMap = {
        ENTRY: ["↗", "var(--success-soft)", "var(--success)"],
        EXIT: ["↙", "var(--danger-soft)", "var(--danger)"],
        AUTO_ALLOCATE: ["★", "var(--purple-soft)", "var(--purple)"],
        WAIT: ["⏳", "var(--warning-soft)", "var(--warning)"],
        CANCEL: ["✕", "var(--bg-elevated)", "var(--text-muted)"],
        RESERVATION: ["📅", "var(--primary-soft)", "var(--primary)"],
        EXPIRE: ["⌛", "var(--warning-soft)", "var(--warning)"],
        SYSTEM: ["⚙", "var(--cyan-soft)", "var(--cyan)"],
      };
      actEl.innerHTML = events.map((e) => {
        const [ic, bg, fg] = iconMap[e.type] || ["•", "var(--bg-elevated)", "var(--text)"];
        return `
          <div class="activity-item">
            <div class="activity-dot" style="background:${bg};color:${fg};">${ic}</div>
            <div class="activity-body">
              <div class="activity-msg">${esc(e.message)}</div>
              <div class="activity-time">${esc(e.timestampFormatted || "")}</div>
            </div>
          </div>
        `;
      }).join("");
    }
  }

  /* ---------- Vehicle Exit Quick Chips ---------- */
  async function loadExitQuickChips() {
    const slotsData = await API.getSlots();
    const parked = (slotsData.slots || []).filter((s) => s.occupied && s.assignedVehicle);
    const chips = document.getElementById("exitQuickChips");
    if (!parked.length) {
      chips.innerHTML = `<span style="font-size:12px;color:var(--text-muted);">No vehicles currently parked.</span>`;
      return;
    }
    chips.innerHTML = parked.slice(0, 18).map((s) =>
      `<button type="button" class="chip" data-reg="${esc(s.assignedVehicle)}">${esc(s.id)}: ${esc(s.assignedVehicle)}</button>`
    ).join("");
    chips.querySelectorAll(".chip").forEach((ch) => {
      ch.addEventListener("click", () => {
        document.getElementById("exitReg").value = ch.dataset.reg;
      });
    });
  }

  /* ---------- Interactive Parking Map ---------- */
  async function loadParkingMap() {
    currentSlotsData = await API.getSlots();
    renderParkingMap();
  }

  function renderParkingMap() {
    if (!currentSlotsData) return;
    const catFilter = document.getElementById("mapCategoryFilter").value;
    const stFilter = document.getElementById("mapStatusFilter").value;
    const container = document.getElementById("parkingMapContainer");
    const isDemo6 = currentSlotsData.activeConfig === "demo6";

    // Group slots by zone
    const zones = {};
    for (const s of currentSlotsData.slots || []) {
      if (!zones[s.zone]) zones[s.zone] = [];
      zones[s.zone].push(s);
    }

    const zoneKeys = Object.keys(zones).sort();
    let html = `
      <div class="lot-gate">
        <span>⬇ Entrance Gate</span>
        <span>${esc(currentSlotsData.lotName)}</span>
        <span>Exit Gate ⬆</span>
      </div>
    `;

    zoneKeys.forEach((z, zIdx) => {
      const slots = zones[z];
      const occCount = slots.filter((s) => s.occupied).length;
      html += `
        <div class="zone-header">
          <span>Zone ${esc(z)} — ${esc(slots[0].categoryLabel)}</span>
          <span class="badge ${occCount === slots.length ? "badge-red" : "badge-green"}">${occCount}/${slots.length} occupied</span>
        </div>
        <div class="slots-grid ${isDemo6 ? "demo6" : ""}">
          ${slots.map((s) => {
            const matchCat = catFilter === "ALL" || s.category === catFilter;
            const matchSt = stFilter === "ALL" || s.status === stFilter;
            const dim = (!matchCat || !matchSt) ? "dimmed" : "";
            const label = s.occupied ? s.assignedVehicle : (s.reserved ? `RSV: ${s.reservedForVehicle}` : "FREE");
            return `
              <button type="button" class="slot-tile ${s.status} ${dim}" data-slot-id="${esc(s.id)}">
                <div class="slot-top">
                  <span>${esc(s.id)}</span>
                  <span class="slot-cat-tag">${catShortTag(s.category)}</span>
                </div>
                <div class="slot-center-icon">${catIcon(s.category)}</div>
                <div class="slot-plate">${esc(label)}</div>
                <div class="slot-dist">${s.distanceFromEntrance}m</div>
              </button>
            `;
          }).join("")}
        </div>
      `;
      if (zIdx < zoneKeys.length - 1) {
        html += `<div class="drive-aisle">← ← ← Drive Aisle → → →</div>`;
      }
    });

    container.innerHTML = html;
    container.querySelectorAll(".slot-tile").forEach((btn) => {
      btn.addEventListener("click", () => openSlotInspector(btn.dataset.slotId));
    });
  }

  function openSlotInspector(slotId) {
    const slot = (currentSlotsData?.slots || []).find((s) => s.id === slotId);
    if (!slot) return;

    document.getElementById("slotModalTitle").textContent = `Slot ${slot.id} — ${slot.categoryLabel}`;
    let bodyHtml = `
      <div class="receipt-sheet">
        <div class="receipt-row"><span>Slot ID</span><strong class="mono">${esc(slot.id)}</strong></div>
        <div class="receipt-row"><span>Category</span><span>${catIcon(slot.category)} ${esc(slot.categoryLabel)}</span></div>
        <div class="receipt-row"><span>Status</span><span class="badge ${slot.status === "AVAILABLE" ? "badge-green" : slot.status === "OCCUPIED" ? "badge-red" : "badge-amber"}">${esc(slot.status)}</span></div>
        <div class="receipt-row"><span>Distance from Entrance</span><strong>${slot.distanceFromEntrance} meters</strong></div>
        <div class="receipt-row"><span>Zone</span><span>Zone ${esc(slot.zone)}</span></div>
    `;

    let footerHtml = `<button class="btn btn-outline" onclick="closeModal('slotModal')">Close</button>`;

    if (slot.occupied && slot.vehicle) {
      const v = slot.vehicle;
      bodyHtml += `
        <div class="receipt-row"><span>Assigned Vehicle</span><strong class="mono">${esc(v.registrationNumber)}</strong></div>
        <div class="receipt-row"><span>Priority</span>${priorityBadge(v.priorityValue, v.priorityLabel)}</div>
        <div class="receipt-row"><span>Entry Time</span><span class="mono">${esc(v.entryTimeFormatted)}</span></div>
        <div class="receipt-row"><span>Arrival Sequence</span><span class="mono">#${v.arrivalSequence}</span></div>
      `;
      footerHtml = `
        <button class="btn btn-outline" onclick="closeModal('slotModal')">Close</button>
        <button class="btn btn-danger" id="modalExitSlotBtn">Exit ${esc(v.registrationNumber)} & Auto-Allocate</button>
      `;
    } else if (slot.reserved) {
      bodyHtml += `
        <div class="receipt-row"><span>Reservation Ref</span><strong class="mono">${esc(slot.reservationId)}</strong></div>
        <div class="receipt-row"><span>Reserved For</span><strong class="mono">${esc(slot.reservedForVehicle)}</strong></div>
      `;
    }

    bodyHtml += `</div>`;
    document.getElementById("slotModalBody").innerHTML = bodyHtml;
    document.getElementById("slotModalFooter").innerHTML = footerHtml;
    openModal("slotModal");

    const exitBtn = document.getElementById("modalExitSlotBtn");
    if (exitBtn) {
      exitBtn.addEventListener("click", async () => {
        closeModal("slotModal");
        await performExit(slot.assignedVehicle, true);
      });
    }
  }

  /* ---------- FIFO Queues ---------- */
  async function loadFifoQueues() {
    const data = await API.getQueue();
    document.getElementById("fifoTotalBadge").textContent = `${data.totalWaiting} Waiting`;
    const container = document.getElementById("fifoQueueContainer");

    const activeQueues = (data.queues || []).filter((q) => q.size > 0);
    if (!activeQueues.length) {
      container.innerHTML = `<div class="empty-state"><div class="empty-state-icon">✅</div><h4>All FIFO Waiting Queues Are Empty</h4><p>Regular vehicles will appear here automatically when a parking category reaches full capacity.</p></div>`;
      return;
    }

    container.innerHTML = activeQueues.map((q) => `
      <div class="mb-18">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
          <h4 style="margin:0;">${catIcon(q.category)} ${esc(q.category)} Queue</h4>
          <span class="badge badge-cyan">FRONT: ${esc(q.frontReg)} · REAR: ${esc(q.rearReg)}</span>
        </div>
        <div class="table-wrap">
          <table>
            <thead><tr><th>Pos</th><th>Registration</th><th>Markers</th><th>Arrival Time</th><th>Waiting</th><th>Seq</th><th>Action</th></tr></thead>
            <tbody>
              ${q.nodes.map((n) => `
                <tr>
                  <td class="mono"><strong>#${n.position}</strong></td>
                  <td class="mono"><strong>${esc(n.registrationNumber)}</strong></td>
                  <td>
                    ${n.isFront ? `<span class="badge badge-green">FRONT</span>` : ""}
                    ${n.isRear ? `<span class="badge badge-purple">REAR</span>` : ""}
                    ${!n.isFront && !n.isRear ? `<span class="badge badge-muted">MIDDLE</span>` : ""}
                  </td>
                  <td class="mono">${esc(n.arrivalTimeFormatted)}</td>
                  <td>${formatDuration(n.waitingSeconds)}</td>
                  <td class="mono">#${n.arrivalSequence}</td>
                  <td><button class="btn btn-soft-danger btn-sm" data-cancel-fifo="${esc(n.registrationNumber)}">Cancel</button></td>
                </tr>
              `).join("")}
            </tbody>
          </table>
        </div>
      </div>
    `).join("");

    container.querySelectorAll("[data-cancel-fifo]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const reg = btn.dataset.cancelFifo;
        confirmAction("Cancel Waiting Vehicle", `Remove <strong>${esc(reg)}</strong> from the FIFO waiting queue?`, async () => {
          try {
            const res = await API.cancelQueue(reg);
            showToast(res.message, "success");
            await refreshCurrentPage();
          } catch (e) { showToast(e.message, "error"); }
        });
      });
    });
  }

  /* ---------- Priority Queues ---------- */
  async function loadPriorityQueues() {
    const data = await API.getPriorityQueue();
    document.getElementById("pqTotalBadge").textContent = `${data.totalWaiting} Priority Waiting`;
    const validBadge = document.getElementById("pqValidBadge");
    validBadge.className = `badge ${data.allHeapsValid ? "badge-green" : "badge-red"}`;
    validBadge.textContent = data.allHeapsValid ? "✓ Heap Property Valid" : "✕ Heap Invalid";

    const container = document.getElementById("priorityQueueContainer");
    const active = (data.priorityQueues || []).filter((p) => p.size > 0);
    if (!active.length) {
      container.innerHTML = `<div class="empty-state"><div class="empty-state-icon">★</div><h4>All Priority Min-Heaps Are Empty</h4><p>Emergency, accessible, or reservation-priority vehicles appear here when their category is full.</p></div>`;
      return;
    }

    container.innerHTML = active.map((pq) => `
      <div class="mb-18" style="padding:14px;border:1px solid var(--border);border-radius:12px;background:var(--bg-subtle);">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;flex-wrap:wrap;gap:8px;">
          <h4 style="margin:0;">${catIcon(pq.category)} ${esc(pq.category)} Priority Heap</h4>
          <span class="badge badge-red">Heap Root: ${esc(pq.root?.registrationNumber || "-")} (P${pq.root?.priorityValue})</span>
        </div>

        <div class="grid-2">
          <div>
            <div style="font-size:12px;font-weight:700;color:var(--text-muted);margin-bottom:6px;">LOGICAL EXTRACTION ORDER (Allocation Sequence)</div>
            <div class="table-wrap" style="background:var(--bg-elevated);">
              <table>
                <thead><tr><th>Order</th><th>Vehicle</th><th>Priority</th><th>Seq</th><th>Action</th></tr></thead>
                <tbody>
                  ${pq.logicalExtractionOrder.map((n) => `
                    <tr>
                      <td class="mono"><strong>#${n.extractionOrder}</strong></td>
                      <td class="mono"><strong>${esc(n.registrationNumber)}</strong></td>
                      <td>${priorityBadge(n.priorityValue, n.priorityLabel)}</td>
                      <td class="mono">#${n.arrivalSequence}</td>
                      <td><button class="btn btn-soft-danger btn-sm" data-cancel-pq="${esc(n.registrationNumber)}">Cancel</button></td>
                    </tr>
                  `).join("")}
                </tbody>
              </table>
            </div>
          </div>

          <div>
            <div style="font-size:12px;font-weight:700;color:var(--text-muted);margin-bottom:6px;">ACTUAL HEAP ARRAY ORDER (Zero-Based Backing Array)</div>
            <div class="table-wrap" style="background:var(--bg-elevated);">
              <table>
                <thead><tr><th>Index</th><th>Vehicle</th><th>Priority</th><th>Parent / Children</th></tr></thead>
                <tbody>
                  ${pq.heapArrayOrder.map((n) => `
                    <tr>
                      <td class="mono"><strong>[${n.index}]</strong> ${n.isRoot ? `<span class="badge badge-red">ROOT</span>` : ""}</td>
                      <td class="mono">${esc(n.registrationNumber)}</td>
                      <td class="mono">P${n.priorityValue} · #${n.arrivalSequence}</td>
                      <td class="mono" style="font-size:11.5px;">P:${n.parentIndex ?? "-"} | L:${n.leftChildIndex ?? "-"} R:${n.rightChildIndex ?? "-"}</td>
                    </tr>
                  `).join("")}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>
    `).join("");

    container.querySelectorAll("[data-cancel-pq]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const reg = btn.dataset.cancelPq;
        confirmAction("Cancel Priority Vehicle", `Remove <strong>${esc(reg)}</strong> from the priority min-heap?`, async () => {
          try {
            const res = await API.cancelPriorityQueue(reg);
            showToast(res.message, "success");
            await refreshCurrentPage();
          } catch (e) { showToast(e.message, "error"); }
        });
      });
    });
  }

  /* ---------- Reservations ---------- */
  async function loadReservations() {
    const data = await API.getReservations();
    document.getElementById("resActiveBadge").textContent = `${data.activeCount} Active`;
    const body = document.getElementById("reservationsBody");
    const items = data.reservations || [];
    if (!items.length) {
      body.innerHTML = `<tr><td colspan="7" style="text-align:center;color:var(--text-muted);padding:26px;">No reservations yet.</td></tr>`;
      return;
    }
    body.innerHTML = items.map((r) => {
      const badgeCls = r.status === "ACTIVE" ? "badge-green" : r.status === "USED" ? "badge-blue" : r.status === "EXPIRED" ? "badge-amber" : "badge-muted";
      return `
        <tr>
          <td class="mono"><strong>${esc(r.id)}</strong></td>
          <td class="mono">${esc(r.registrationNumber)}</td>
          <td class="mono">${esc(r.slotId)}</td>
          <td>${esc(r.slotCategory)}</td>
          <td class="mono" style="font-size:11.5px;">${esc(r.expiresAtFormatted)}</td>
          <td><span class="badge ${badgeCls}">${esc(r.status)}</span></td>
          <td>${r.status === "ACTIVE" ? `<button class="btn btn-soft-danger btn-sm" data-cancel-res="${esc(r.id)}">Cancel</button>` : "-"}</td>
        </tr>
      `;
    }).join("");

    body.querySelectorAll("[data-cancel-res]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const id = btn.dataset.cancelRes;
        confirmAction("Cancel Reservation", `Cancel active reservation <strong>${esc(id)}</strong> and release its slot?`, async () => {
          try {
            const res = await API.cancelReservation(id);
            showToast(res.message, "success");
            await refreshCurrentPage();
          } catch (e) { showToast(e.message, "error"); }
        });
      });
    });
  }

  /* ---------- History (Custom Heap Sort) ---------- */
  async function loadHistory() {
    const data = await API.getHistory({
      search: document.getElementById("historySearch").value.trim(),
      type: document.getElementById("historyType").value,
      date: document.getElementById("historyDate").value,
      sortBy: document.getElementById("historySortBy").value,
      order: document.getElementById("historyOrder").value,
    });
    const st = data.sortTrace || {};
    document.getElementById("heapSortStatsBadge").textContent =
      `Heap Sort: ${st.comparisons || 0} comps, ${st.swaps || 0} swaps (${Number(st.executionMicroseconds || 0).toFixed(1)} µs)`;

    const body = document.getElementById("historyBody");
    const recs = data.records || [];
    if (!recs.length) {
      body.innerHTML = `<tr><td colspan="10" style="text-align:center;color:var(--text-muted);padding:26px;">No completed parking records match the filter.</td></tr>`;
      return;
    }
    body.innerHTML = recs.map((r) => `
      <tr>
        <td class="mono">${esc(r.recordId)}</td>
        <td class="mono"><strong>${esc(r.registrationNumber)}</strong></td>
        <td>${esc(r.vehicleType)}</td>
        <td class="mono">${esc(r.slotId)}</td>
        <td class="mono" style="font-size:11.5px;">${esc(r.entryTimeFormatted)}</td>
        <td class="mono" style="font-size:11.5px;">${esc(r.exitTimeFormatted)}</td>
        <td>${formatDuration(r.durationSeconds)}</td>
        <td>${formatDuration(r.waitSeconds)}</td>
        <td class="mono"><strong>₹${Number(r.totalCharges).toFixed(0)}</strong></td>
        <td><button class="btn btn-outline btn-sm" data-receipt="${esc(r.recordId)}">Receipt</button></td>
      </tr>
    `).join("");

    body.querySelectorAll("[data-receipt]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        try {
          const res = await API.getReceipt(btn.dataset.receipt);
          showReceiptModal(res.receipt);
        } catch (e) { showToast(e.message, "error"); }
      });
    });
  }

  /* ---------- Analytics ---------- */
  async function loadAnalytics() {
    const data = await API.getAnalytics();
    lastAnalyticsData = data;
    const s = data.summary || {};
    document.getElementById("anRevenue").textContent = `₹${Number(s.totalRevenue || 0).toFixed(0)}`;
    document.getElementById("anAvgDur").textContent = `${Number(s.averageDurationMinutes || 0).toFixed(0)} min`;
    document.getElementById("anAvgWait").textContent = formatDuration(s.averageWaitingSeconds || 0);
    const pw = data.slidingWindowPeak || {};
    document.getElementById("anPeakWindow").textContent = pw.label || "--";
    document.getElementById("anPeakMeta").textContent = `${pw.totalArrivals || 0} arrivals in ${pw.windowHours || 3}h window`;
    ParkingCharts.renderAll(data);
  }

  /* ---------- Data Structure Visualizer ---------- */
  async function loadVisualizer() {
    const [hash, queue, heap, ops] = await Promise.all([
      API.getHashVisualizer(),
      API.getQueueVisualizer(),
      API.getHeapVisualizer(),
      API.getOperations(),
    ]);
    DSVisualizer.renderHashTable(hash);
    DSVisualizer.renderQueueVisualizer(queue);
    DSVisualizer.renderHeapVisualizer(heap, ops);
    DSVisualizer.renderComplexity(ops);
  }

  /* ---------- Perform Exit Helper ---------- */
  async function performExit(reg, openReceipt = false) {
    try {
      const res = await API.vehicleExit(reg);
      const alloc = res.autoAllocatedVehicle;
      const msg = alloc
        ? `${reg} exited ${res.releasedSlot}. Auto-allocated to ${alloc.registrationNumber} (${alloc.priorityLabel})!`
        : `${reg} exited ${res.releasedSlot}. Bill: ₹${res.record.totalCharges}.`;
      showToast(msg, "success");

      document.getElementById("exitResult").innerHTML = `
        <div class="result-banner success">
          <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;">
            <strong>✓ Exit Completed — Slot ${esc(res.releasedSlot)} Released</strong>
            <button class="btn btn-primary btn-sm" id="viewLastReceiptBtn">View Printable Receipt</button>
          </div>
          <div style="margin-top:8px;font-size:13px;">
            Parked duration: <strong>${esc(res.receipt.parkedDurationFormatted)}</strong> ·
            Billed: <strong>${res.record.billedHours} hr × ₹${res.record.hourlyRate} = ₹${res.record.totalCharges}</strong>
          </div>
          ${alloc ? `<div style="margin-top:8px;padding:8px 10px;border-radius:8px;background:var(--purple-soft);color:var(--purple);font-weight:700;font-size:12.5px;">
            ★ Automatic Reallocation: ${esc(alloc.registrationNumber)} (${esc(alloc.priorityLabel)}, seq #${alloc.arrivalSequence}) moved immediately into slot ${esc(res.releasedSlot)}!
          </div>` : `<div style="margin-top:6px;font-size:12px;color:var(--text-muted);">No compatible waiting vehicle in queue. Slot is now available.</div>`}
        </div>
      `;
      document.getElementById("viewLastReceiptBtn").addEventListener("click", () => showReceiptModal(res.receipt));
      if (openReceipt) showReceiptModal(res.receipt);
      document.getElementById("exitReg").value = "";
      await refreshCurrentPage();
    } catch (err) {
      showToast(err.message, "error");
      document.getElementById("exitResult").innerHTML = `<div class="result-banner danger"><strong>✕ Exit Failed:</strong> ${esc(err.message)}</div>`;
    }
  }

  /* ---------- Wire Events ---------- */
  document.addEventListener("DOMContentLoaded", () => {
    // Theme restore
    const savedTheme = localStorage.getItem("sps_theme") || "light";
    document.documentElement.setAttribute("data-theme", savedTheme);

    document.getElementById("themeToggleBtn").addEventListener("click", () => {
      const next = document.documentElement.getAttribute("data-theme") === "dark" ? "light" : "dark";
      document.documentElement.setAttribute("data-theme", next);
      localStorage.setItem("sps_theme", next);
      if (currentPage === "analytics" && lastAnalyticsData) ParkingCharts.renderAll(lastAnalyticsData);
      if (currentPage === "visualizer") loadVisualizer();
    });

    document.getElementById("sidebarToggleBtn").addEventListener("click", () => {
      const sb = document.getElementById("sidebar");
      if (window.innerWidth <= 860) sb.classList.toggle("mobile-open");
      else sb.classList.toggle("collapsed");
    });

    document.querySelectorAll(".nav-item").forEach((btn) => {
      btn.addEventListener("click", () => navigateTo(btn.dataset.page));
    });

    document.getElementById("refreshBtn").addEventListener("click", () => refreshCurrentPage());

    document.getElementById("confirmModalOkBtn").addEventListener("click", async () => {
      closeModal("confirmModal");
      if (confirmCallback) {
        const fn = confirmCallback;
        confirmCallback = null;
        await fn();
      }
    });

    // Config switcher (50-slot <-> 6-slot viva demo)
    document.getElementById("configSwitchSelect").addEventListener("change", async (e) => {
      const target = e.target.value;
      confirmAction(
        "Switch Parking Configuration",
        `Switch to <strong>${target === "demo6" ? "6-Slot Viva Demo" : "50-Slot Production"}</strong>? Active parked and waiting state will be reset for this configuration.`,
        async () => {
          try {
            const res = await API.switchConfig(target);
            showToast(res.message, "success");
            await refreshCurrentPage();
          } catch (err) { showToast(err.message, "error"); }
        }
      );
      await refreshCurrentPage();
    });

    document.getElementById("populateDemoBtn").addEventListener("click", async () => {
      try {
        const res = await API.populateDemo();
        showToast(res.message, "success");
        await refreshCurrentPage();
      } catch (err) { showToast(err.message, "error"); }
    });

    document.getElementById("resetLotBtn").addEventListener("click", () => {
      confirmAction("Reset Parking Lot", "Clear all parked vehicles, waiting queues, priority heaps, and reservations?", async () => {
        try {
          const res = await API.resetLot();
          showToast(res.message, "warning");
          await refreshCurrentPage();
        } catch (err) { showToast(err.message, "error"); }
      });
    });

    // Entry form auto-helper toggles
    document.getElementById("entryType").addEventListener("change", (e) => {
      if (e.target.value === "ACCESSIBLE_CAR") {
        document.getElementById("entryAccessible").checked = true;
        document.getElementById("entryPriority").value = "ACCESSIBLE";
      }
    });
    document.getElementById("entryPriority").addEventListener("change", (e) => {
      if (e.target.value === "EMERGENCY") document.getElementById("entryEmergencyVerified").checked = true;
      if (e.target.value === "ACCESSIBLE") {
        document.getElementById("entryType").value = "ACCESSIBLE_CAR";
        document.getElementById("entryAccessible").checked = true;
      }
    });

    document.getElementById("entryForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      const payload = {
        registrationNumber: document.getElementById("entryReg").value.trim(),
        vehicleType: document.getElementById("entryType").value,
        priorityCategory: document.getElementById("entryPriority").value,
        reservationRef: document.getElementById("entryResRef").value.trim(),
        accessibleEligible: document.getElementById("entryAccessible").checked,
        emergencyVerified: document.getElementById("entryEmergencyVerified").checked,
        ownerNote: document.getElementById("entryNote").value.trim(),
      };
      try {
        const res = await API.vehicleEntry(payload);
        const parked = res.outcome === "PARKED";
        showToast(res.message, parked ? "success" : "warning");
        document.getElementById("entryResult").innerHTML = `
          <div class="result-banner ${parked ? "success" : "warning"}">
            <strong>${parked ? "✓ Parking Slot Allocated" : "⏳ Added to Waiting Structure"}</strong>
            <div style="margin-top:6px;font-size:13.5px;">
              Vehicle <strong class="mono">${esc(res.vehicle.registrationNumber)}</strong> — ${esc(res.message)}
            </div>
            ${parked ? `<div style="margin-top:6px;font-size:12px;">Slot: <strong class="mono">${esc(res.slot.id)}</strong> (${esc(res.slot.categoryLabel)}, ${res.slot.distanceFromEntrance}m from entrance)</div>`
                     : `<div style="margin-top:6px;font-size:12px;">Structure: <strong>${esc(res.queueType)}</strong> · Position: <strong>#${res.queuePosition}</strong> · Arrival Seq: <strong>#${res.vehicle.arrivalSequence}</strong></div>`}
          </div>
        `;
        document.getElementById("entryForm").reset();
        await refreshCurrentPage();
      } catch (err) {
        showToast(err.message, "error");
        document.getElementById("entryResult").innerHTML = `<div class="result-banner danger"><strong>✕ Entry Rejected:</strong> ${esc(err.message)}</div>`;
      }
    });

    // Exit form
    document.getElementById("exitForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      await performExit(document.getElementById("exitReg").value.trim(), false);
    });

    // Parking map filters
    document.getElementById("mapCategoryFilter").addEventListener("change", renderParkingMap);
    document.getElementById("mapStatusFilter").addEventListener("change", renderParkingMap);

    // Search form (custom HashTable)
    document.getElementById("searchForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      const q = document.getElementById("searchInput").value.trim();
      const out = document.getElementById("searchResult");
      try {
        const res = await API.searchVehicle(q);
        const v = res.vehicle;
        const tr = res.trace || {};
        out.innerHTML = `
          <div class="result-banner success">
            <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;">
              <strong class="mono" style="font-size:16px;">${esc(v.registrationNumber)}</strong>
              <span class="badge ${v.status === "PARKED" ? "badge-green" : "badge-amber"}">${esc(v.status)}</span>
            </div>
            <div class="grid-2" style="margin-top:12px;font-size:13px;">
              <div>Vehicle Type: <strong>${esc(v.vehicleType)}</strong></div>
              <div>Priority: ${priorityBadge(v.priorityValue, v.priorityLabel)}</div>
              <div>Location: <strong class="mono">${v.status === "PARKED" ? `Slot ${esc(v.parkingSlotId)}` : `${esc(v.queueType)} #${v.queuePosition}`}</strong></div>
              <div>Arrival Seq: <strong class="mono">#${v.arrivalSequence}</strong></div>
              <div>Arrival Time: <span class="mono">${esc(v.arrivalTimeFormatted)}</span></div>
              ${v.estimatedCharges ? `<div>Estimated Bill: <strong>₹${v.estimatedCharges}</strong></div>` : ""}
            </div>
            <div class="trace-box" style="margin-top:12px;">
              <div style="font-weight:700;color:var(--primary);margin-bottom:4px;">Hash Table Lookup Trace — ${esc(tr.summary)} (${Number(tr.executionMicroseconds || 0).toFixed(1)} µs)</div>
              ${(tr.steps || []).map((s) => `<div class="trace-step active">• [${esc(s.action)}] ${esc(s.description)}</div>`).join("")}
            </div>
          </div>
        `;
      } catch (err) {
        out.innerHTML = `<div class="result-banner danger"><strong>Not Found:</strong> ${esc(err.message)}</div>`;
      }
    });

    // Reservation form
    document.getElementById("reservationForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      try {
        const res = await API.createReservation({
          registrationNumber: document.getElementById("resReg").value.trim(),
          vehicleType: document.getElementById("resType").value,
          durationMinutes: parseInt(document.getElementById("resDuration").value, 10) || 30,
          slotId: document.getElementById("resSlotId").value.trim().toUpperCase(),
          accessibleEligible: document.getElementById("resAccessible").checked,
        });
        showToast(res.message, "success");
        document.getElementById("reservationForm").reset();
        document.getElementById("resDuration").value = "30";
        await refreshCurrentPage();
      } catch (err) { showToast(err.message, "error"); }
    });

    // History filters & HeapSort trigger
    document.getElementById("historyApplyBtn").addEventListener("click", loadHistory);
    document.getElementById("historySortBy").addEventListener("change", loadHistory);
    document.getElementById("historyOrder").addEventListener("change", loadHistory);
    document.getElementById("historyType").addEventListener("change", loadHistory);

    // Visualizer tabs
    document.querySelectorAll("[data-vtab]").forEach((btn) => {
      btn.addEventListener("click", () => {
        document.querySelectorAll("[data-vtab]").forEach((b) => b.classList.remove("active"));
        document.querySelectorAll(".tab-panel").forEach((p) => p.classList.remove("active"));
        btn.classList.add("active");
        document.getElementById(`vtab-${btn.dataset.vtab}`).classList.add("active");
      });
    });

    // Visualizer hash search trace
    document.getElementById("vizHashSearchForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      const q = document.getElementById("vizHashSearchInput").value.trim();
      const data = await API.getHashVisualizer(q);
      DSVisualizer.renderHashTable(data, data.searchTrace);
    });

    document.getElementById("vizHeapCategory").addEventListener("change", (e) => {
      DSVisualizer.renderHeapForCategory(e.target.value);
    });
    document.getElementById("tracePrevBtn").addEventListener("click", () => DSVisualizer.stepTrace(-1));
    document.getElementById("traceNextBtn").addEventListener("click", () => DSVisualizer.stepTrace(1));
    document.getElementById("tracePlayBtn").addEventListener("click", () => DSVisualizer.playTrace());

    // Initial load + gentle periodic refresh on dashboard
    navigateTo("dashboard");
    setInterval(() => {
      if (currentPage === "dashboard" || currentPage === "map") {
        refreshCurrentPage();
      }
    }, 15000);
  });
})();
