/* Park-Smart Admin Console — Core SPA Controller
 * Selective enterprise enhancement preserving all C++17 REST APIs & DS Visualizer.
 */
(() => {
  let currentPage = "dashboard";
  let currentSlotsData = null;
  let currentDashboard = null;
  let currentReservationsData = null;
  let currentFifoData = null;
  let currentPriorityData = null;
  let lastAnalyticsBase = null;
  let lastHistoryAll = null;
  let confirmCallback = null;
  let lastUpdatedAt = null;
  let currentRates = { CAR: 30, BIKE: 10, EV: 40, ACCESSIBLE_CAR: 30 };
  let currentSymbol = "₹";

  // UI state
  let mapZoom = 1;
  let selectedMapSlotId = null;
  let resStatusFilter = "ALL";
  let analyticsRange = "all";
  let selectedExitReg = "";

  const PAGE_TITLES = {
    dashboard: "Dashboard",
    entry: "Vehicle Entry",
    exit: "Vehicle Exit",
    map: "Interactive Parking Map",
    queue: "Waiting Queue",
    priority: "Priority Queue",
    search: "Vehicle Search",
    reservations: "Reservations",
    history: "Parking History",
    analytics: "Analytics",
    visualizer: "Data Structure Visualizer",
  };

  /* ---------- Utilities ---------- */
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

  function formatCountdown(sec) {
    if (sec <= 0) return "Expired";
    const h = Math.floor(sec / 3600);
    const m = Math.floor((sec % 3600) / 60);
    const s = sec % 60;
    if (h > 0) return `${h}h ${String(m).padStart(2, "0")}m`;
    return `${m}m ${String(s).padStart(2, "0")}s`;
  }

  function rateForType(typeOrCat) {
    const t = String(typeOrCat || "CAR").toUpperCase();
    if (t === "BIKE") return Number(currentRates.BIKE ?? 10);
    if (t === "EV" || t === "EV_CHARGING") return Number(currentRates.EV ?? 40);
    if (t === "ACCESSIBLE_CAR") return Number(currentRates.ACCESSIBLE_CAR ?? 30);
    return Number(currentRates.CAR ?? 30);
  }

  function computeBillEstimate(entryEpochSec, typeOrCat) {
    const nowSec = Math.floor(Date.now() / 1000);
    const parkedSec = Math.max(0, nowSec - Number(entryEpochSec || nowSec));
    const billedHours = Math.max(1, Math.ceil(parkedSec / 3600));
    const rate = rateForType(typeOrCat);
    return { parkedSec, billedHours, rate, total: billedHours * rate };
  }

  function catShortTag(cat) {
    if (cat === "BIKE") return "BIKE";
    if (cat === "EV_CHARGING" || cat === "EV") return "EV";
    if (cat === "ACCESSIBLE_CAR") return "ACC";
    return "STD";
  }

  function catDisplayName(cat) {
    if (cat === "BIKE") return "Two-Wheeler";
    if (cat === "EV_CHARGING" || cat === "EV") return "Electric Vehicle";
    if (cat === "ACCESSIBLE_CAR") return "Accessible Car";
    return "Standard Car";
  }

  /* Clean top-view SVG vehicle graphics (zero emojis) */
  function topViewVehicleSvg(cat, status) {
    const body = status === "RESERVED" ? "#d97706" : (cat === "EV_CHARGING" ? "#0284c7" : cat === "ACCESSIBLE_CAR" ? "#7c3aed" : "#b91c1c");
    const roof = status === "RESERVED" ? "#fcd34d" : "#1e293b";
    if (cat === "BIKE") {
      return `<svg viewBox="0 0 28 48" aria-hidden="true">
        <rect x="11" y="3" width="6" height="10" rx="3" fill="#0f172a"/>
        <rect x="11" y="35" width="6" height="10" rx="3" fill="#0f172a"/>
        <rect x="9" y="13" width="10" height="22" rx="4" fill="${body}"/>
        <line x1="4" y1="15" x2="24" y2="15" stroke="#334155" stroke-width="2.5" stroke-linecap="round"/>
        <rect x="10" y="21" width="8" height="10" rx="3" fill="#0f172a" opacity="0.7"/>
      </svg>`;
    }
    return `<svg viewBox="0 0 36 60" aria-hidden="true">
      <rect x="3" y="9" width="4" height="11" rx="1.5" fill="#0f172a"/>
      <rect x="29" y="9" width="4" height="11" rx="1.5" fill="#0f172a"/>
      <rect x="3" y="40" width="4" height="11" rx="1.5" fill="#0f172a"/>
      <rect x="29" y="40" width="4" height="11" rx="1.5" fill="#0f172a"/>
      <rect x="6" y="4" width="24" height="52" rx="7" fill="${body}"/>
      <rect x="9" y="14" width="18" height="30" rx="4" fill="${roof}" opacity="0.88"/>
      <rect x="10" y="18" width="16" height="19" rx="2.5" fill="${body}" opacity="0.55"/>
      <rect x="9" y="5.5" width="5" height="2.2" rx="1" fill="#fef08a"/>
      <rect x="22" y="5.5" width="5" height="2.2" rx="1" fill="#fef08a"/>
    </svg>`;
  }

  function priorityBadge(pVal, label) {
    const cls = pVal === 1 ? "badge-red" : pVal === 2 ? "badge-purple" : pVal === 3 ? "badge-amber" : "badge-cyan";
    return `<span class="badge ${cls}">P${pVal} · ${esc(label)}</span>`;
  }

  function iconSvg(name) {
    const m = {
      warn: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>`,
      alert: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>`,
      clock: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="9"/><polyline points="12 7 12 12 15 15"/></svg>`,
      card: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="2" y="5" width="20" height="14" rx="2"/><line x1="2" y1="10" x2="22" y2="10"/></svg>`,
    };
    return m[name] || "";
  }

  /* ---------- Toasts, Modals & Slide-Over Drawer ---------- */
  function showToast(message, type = "info") {
    const container = document.getElementById("toastContainer");
    if (!container) return;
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

  window.openModal = (id) => document.getElementById(id)?.classList.add("open");
  window.closeModal = (id) => document.getElementById(id)?.classList.remove("open");

  function confirmAction(title, bodyHtml, onOk, okLabel = "Confirm", okBtnClass = "btn-danger") {
    document.getElementById("confirmModalTitle").textContent = title;
    document.getElementById("confirmModalBody").innerHTML = bodyHtml;
    const okBtn = document.getElementById("confirmModalOkBtn");
    okBtn.textContent = okLabel;
    okBtn.className = `btn ${okBtnClass}`;
    confirmCallback = onOk;
    openModal("confirmModal");
  }

  const AdminDrawer = {
    open(title, bodyHtml, footHtml = "") {
      document.getElementById("detailDrawerTitle").textContent = title;
      document.getElementById("detailDrawerBody").innerHTML = bodyHtml;
      document.getElementById("detailDrawerFoot").innerHTML = footHtml || `<button class="btn btn-outline" type="button" onclick="window.AdminDrawer.close()">Close</button>`;
      document.getElementById("detailDrawerBackdrop").classList.add("open");
      const d = document.getElementById("detailDrawer");
      d.classList.add("open");
      d.setAttribute("aria-hidden", "false");
    },
    close() {
      document.getElementById("detailDrawerBackdrop").classList.remove("open");
      const d = document.getElementById("detailDrawer");
      d.classList.remove("open");
      d.setAttribute("aria-hidden", "true");
    },
  };
  window.AdminDrawer = AdminDrawer;

  function showReceiptModal(receipt, titleText = "Parking Payment Receipt") {
    if (!receipt) return;
    const tEl = document.getElementById("receiptModalTitle");
    if (tEl) tEl.textContent = titleText;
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
        <p style="font-size:11px;color:var(--text-muted);text-align:center;margin:10px 0 0;">${esc(receipt.note || "Final billing calculated by Park-Smart backend.")}</p>
      </div>
    `;
    openModal("receiptModal");
  }

  function showActiveParkingTicket(slot) {
    if (!slot || !slot.vehicle) return;
    const v = slot.vehicle;
    const est = computeBillEstimate(v.entryTime, v.vehicleType);
    const tEl = document.getElementById("receiptModalTitle");
    if (tEl) tEl.textContent = `Parking Ticket — ${v.registrationNumber}`;
    document.getElementById("receiptModalBody").innerHTML = `
      <div class="receipt-sheet">
        <div style="text-align:center;margin-bottom:12px;">
          <h3 style="margin:0;">Smart Parking Plaza</h3>
          <div style="font-size:11.5px;color:var(--text-muted);">Active Entry Ticket · Not a Final Invoice</div>
        </div>
        <div class="receipt-row"><span>Registration</span><strong class="mono">${esc(v.registrationNumber)}</strong></div>
        <div class="receipt-row"><span>Vehicle Type</span><span>${esc(catDisplayName(slot.category))}</span></div>
        <div class="receipt-row"><span>Assigned Slot</span><strong class="mono">${esc(slot.id)} (Zone ${esc(slot.zone)})</strong></div>
        <div class="receipt-row"><span>Distance from Gate</span><span>${slot.distanceFromEntrance} m</span></div>
        <div class="receipt-row"><span>Entry Time</span><span class="mono">${esc(v.entryTimeFormatted)}</span></div>
        <div class="receipt-row"><span>Current Duration</span><strong>${formatDuration(est.parkedSec)}</strong></div>
        <div class="receipt-row"><span>Hourly Rate</span><span class="mono">${currentSymbol}${est.rate}/hr (ceiling, min 1 hr)</span></div>
        <div class="receipt-row total"><span>Est. Charges So Far</span><span>${currentSymbol}${est.total.toFixed(2)}</span></div>
        <p style="font-size:11px;color:var(--text-muted);text-align:center;margin:10px 0 0;">Final charges are calculated and verified by the backend upon exit.</p>
      </div>
    `;
    openModal("receiptModal");
  }

  function setOnline(online) {
    const dot = document.getElementById("serverStatusDot");
    const txt = document.getElementById("serverStatusText");
    const banner = document.getElementById("connBanner");
    const meta = document.getElementById("serverLastUpdated");
    if (dot) dot.className = "status-dot" + (online ? "" : " offline");
    if (txt) txt.textContent = online ? (window.__psAdminLabel || "Connected") : "Backend Offline";
    if (banner) banner.classList.toggle("show", !online);
    if (online) {
      lastUpdatedAt = new Date();
      if (meta) meta.textContent = `Last updated: ${lastUpdatedAt.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" })}`;
    }
  }

  /* ---------- Cross-Page Navigation Helpers ---------- */
  window.navigateTo = async (page) => {
    currentPage = page;
    document.querySelectorAll(".nav-item").forEach((b) => b.classList.toggle("active", b.dataset.page === page));
    document.querySelectorAll(".page-view").forEach((v) => v.classList.toggle("active", v.id === `page-${page}`));
    document.getElementById("pageTitle").textContent = PAGE_TITLES[page] || "Admin Console";
    document.getElementById("sidebar").classList.remove("mobile-open");
    AdminDrawer.close();
    await refreshCurrentPage();
  };

  window.adminJumpToMap = async (cat = "ALL", status = "ALL", highlightSlotId = null) => {
    document.getElementById("mapCategoryFilter").value = cat;
    document.getElementById("mapStatusFilter").value = status;
    selectedMapSlotId = highlightSlotId;
    if (highlightSlotId) document.getElementById("mapSearchVehicle").value = highlightSlotId;
    await window.navigateTo("map");
    if (highlightSlotId && currentSlotsData) {
      const slot = (currentSlotsData.slots || []).find((s) => s.id === highlightSlotId);
      if (slot) openSlotDrawer(slot);
    }
  };

  window.adminJumpToReservations = async (status = "ALL") => {
    resStatusFilter = status;
    document.querySelectorAll("#resFilterPills .pill-btn").forEach((b) => b.classList.toggle("active", b.dataset.resStatus === status));
    await window.navigateTo("reservations");
  };

  window.adminJumpToExitWith = async (reg) => {
    selectedExitReg = String(reg || "").toUpperCase();
    await window.navigateTo("exit");
    const inp = document.getElementById("exitSearchInput");
    if (inp) inp.value = selectedExitReg;
    document.getElementById("exitReg").value = selectedExitReg;
    renderExitPicker();
    renderExitPreview(selectedExitReg);
  };

  window.adminShowTicket = (slot) => showActiveParkingTicket(slot);
  window.adminOpenSlotDrawer = (slot) => openSlotDrawer(slot);
  window.adminRefreshCurrent = () => refreshCurrentPage();
  window.adminEscape = esc;
  window.adminFormatDuration = formatDuration;
  window.adminComputeBillEstimate = computeBillEstimate;
  window.adminConfirmAction = confirmAction;
  window.adminShowToast = showToast;
  window.adminGetRates = () => ({ rates: currentRates, symbol: currentSymbol });
  window.adminSetCurrentPage = (p) => { currentPage = p; };

  async function refreshCurrentPage() {
    try {
      const dash = await API.getDashboard();
      currentDashboard = dash;
      setOnline(true);
      updateGlobalShell(dash);

      switch (currentPage) {
        case "dashboard": await renderDashboard(dash); break;
        case "entry": await updateEntryCompatAvailability(); break;
        case "exit": await loadExitPicker(); break;
        case "map": await loadParkingMap(); break;
        case "queue": await loadFifoQueues(); break;
        case "priority": await loadPriorityQueues(); break;
        case "reservations": await loadReservations(); break;
        case "history": await loadHistory(); break;
        case "analytics": await loadAnalytics(); break;
        case "visualizer": await loadVisualizer(); break;
        case "live-vehicles": if (window.AdminExt?.loadLiveVehicles) await window.AdminExt.loadLiveVehicles(); break;
        case "users": if (window.AdminExt?.loadUsers) await window.AdminExt.loadUsers(); break;
        case "payments": if (window.AdminExt?.loadPayments) await window.AdminExt.loadPayments(); break;
        case "audit": if (window.AdminExt?.loadAudit) await window.AdminExt.loadAudit(); break;
      }
    } catch (err) {
      setOnline(false);
      showToast(err.message, "error");
    }
  }

  function updateGlobalShell(dash) {
    const isDemo6 = dash.activeConfig === "demo6";
    document.getElementById("lotSubtitle").textContent = `${dash.lotName} · ${dash.occupiedSlots}/${dash.totalSlots} occupied`;
    const cfgSel = document.getElementById("configSwitchSelect");
    if (cfgSel) cfgSel.value = dash.activeConfig || "default50";

    const topEnv = document.getElementById("topbarEnvBadge");
    if (topEnv) {
      topEnv.className = `env-badge ${isDemo6 ? "demo" : "prod"} hide-sm`;
      topEnv.textContent = isDemo6 ? "6-Slot Viva Demo" : "50-Slot Facility";
    }
    const setEnv = document.getElementById("settingsEnvBadge");
    if (setEnv) {
      setEnv.className = `env-badge ${isDemo6 ? "demo" : "prod"}`;
      setEnv.textContent = isDemo6 ? "6-Slot Viva Demo Mode" : "50-Slot Standard Mode";
    }

    document.getElementById("navWaitingBadge").textContent = dash.waitingRegular || 0;
    document.getElementById("navPriorityBadge").textContent = dash.waitingPriority || 0;
    const lvBadge = document.getElementById("navLiveVehiclesBadge");
    if (lvBadge) lvBadge.textContent = dash.occupiedSlots || 0;
    const resBadge = document.getElementById("navResBadge");
    if (resBadge) resBadge.textContent = dash.reservedSlots || 0;
    const ppBadge = document.getElementById("navPendingPayBadge");
    if (ppBadge) {
      const pc = Number(dash.pendingCheckoutRequests || 0);
      ppBadge.textContent = pc;
      ppBadge.style.display = pc > 0 ? "inline-flex" : "none";
    }

    // Update billing rates tables
    const rates = dash.billing?.ratesPerHour;
    if (rates) {
      currentRates = rates;
      currentSymbol = dash.billing?.symbol || "₹";
      const rowsHtml = `
        <tr><td>Standard Car</td><td class="mono">${esc(currentSymbol)}${rates.CAR ?? 30} / hr</td><td>Ceiling (min 1 hr)</td></tr>
        <tr><td>Bike / Two-Wheeler</td><td class="mono">${esc(currentSymbol)}${rates.BIKE ?? 10} / hr</td><td>Ceiling (min 1 hr)</td></tr>
        <tr><td>Electric Vehicle (EV)</td><td class="mono">${esc(currentSymbol)}${rates.EV ?? 40} / hr</td><td>Ceiling (min 1 hr)</td></tr>
        <tr><td>Accessible Car</td><td class="mono">${esc(currentSymbol)}${rates.ACCESSIBLE_CAR ?? 30} / hr</td><td>Ceiling (min 1 hr)</td></tr>
      `;
      document.getElementById("billingRatesBody").innerHTML = rowsHtml;
      const setRates = document.getElementById("settingsRatesBody");
      if (setRates) setRates.innerHTML = rowsHtml;

      // Sync Entry dropdown rate labels
      const entryTypeSel = document.getElementById("entryType");
      if (entryTypeSel) {
        entryTypeSel.options[0].text = `Standard Car (${currentSymbol}${rates.CAR ?? 30}/hr)`;
        entryTypeSel.options[1].text = `Bike / Two-Wheeler (${currentSymbol}${rates.BIKE ?? 10}/hr)`;
        entryTypeSel.options[2].text = `Electric Vehicle — EV Charging (${currentSymbol}${rates.EV ?? 40}/hr)`;
        entryTypeSel.options[3].text = `Accessible Car (${currentSymbol}${rates.ACCESSIBLE_CAR ?? 30}/hr)`;
      }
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
    document.getElementById("kpiRevenue").textContent = `${currentSymbol}${Number(dash.dailyRevenue || 0).toFixed(0)}`;
    document.getElementById("kpiDeparturesMeta").textContent = `${dash.todayDepartures || 0} completed today`;

    const fill = document.getElementById("dashProgressFill");
    fill.style.width = `${Math.min(100, occPct)}%`;
    fill.classList.toggle("high", occPct >= 85);
    fill.classList.toggle("warn", occPct >= 65 && occPct < 85);
    document.getElementById("dashProgressLabel").textContent = `${dash.occupiedSlots} / ${dash.totalSlots} slots occupied`;

    const [slotsRes, pqRes, resRes] = await Promise.all([
      API.getSlots(),
      API.getPriorityQueue().catch(() => ({ priorityQueues: [] })),
      API.getReservations().catch(() => ({ reservations: [] })),
    ]);
    currentSlotsData = slotsRes;

    const cats = {};
    for (const s of slotsRes.slots || []) {
      if (!cats[s.category]) cats[s.category] = { label: s.categoryLabel, total: 0, occ: 0, res: 0, avail: 0 };
      cats[s.category].total++;
      if (s.occupied) cats[s.category].occ++;
      else if (s.reserved) cats[s.category].res++;
      else cats[s.category].avail++;
    }

    document.getElementById("dashCategoryGrid").innerHTML = Object.entries(cats).map(([k, v]) => {
      const pct = v.total > 0 ? Math.round(((v.occ + v.res) / v.total) * 100) : 0;
      const barCls = pct >= 90 ? "high" : pct >= 70 ? "warn" : "";
      return `
        <div class="cat-prog-card" onclick="adminJumpToMap('${esc(k)}', 'ALL')" title="Filter map to ${esc(v.label)}">
          <div style="display:flex;justify-content:space-between;align-items:center;">
            <strong style="font-size:13px;">${esc(v.label)}</strong>
            <span class="badge ${v.avail === 0 ? "badge-red" : "badge-green"}">${v.avail} free</span>
          </div>
          <div style="font-size:12px;color:var(--text-muted);margin-top:3px;">${v.occ} occupied · ${v.res} reserved · ${v.total} total</div>
          <div class="progress-track"><div class="progress-fill ${barCls}" style="width:${pct}%;"></div></div>
        </div>
      `;
    }).join("");

    // Real Operational Alerts ONLY (never fabricated)
    const alerts = [];
    for (const [k, v] of Object.entries(cats)) {
      if (v.total > 0 && v.avail === 0) {
        alerts.push({
          cls: "danger",
          icon: "alert",
          text: `${v.label} category is completely full (${v.occ}/${v.total} occupied, ${v.res} reserved).`,
          btn: "View Map",
          action: `adminJumpToMap('${esc(k)}','ALL')`,
        });
      }
    }
    let emergencyWaiting = 0;
    for (const pq of pqRes.priorityQueues || []) {
      for (const n of pq.logicalExtractionOrder || []) {
        if (n.priorityValue === 1) emergencyWaiting++;
      }
    }
    if (emergencyWaiting > 0) {
      alerts.push({
        cls: "danger",
        icon: "warn",
        text: `${emergencyWaiting} emergency vehicle${emergencyWaiting > 1 ? "s are" : " is"} waiting in the priority queue.`,
        btn: "Open Priority Queue",
        action: `navigateTo('priority')`,
      });
    }
    const nowSec = Math.floor(Date.now() / 1000);
    const expiringSoon = (resRes.reservations || []).filter((r) => r.status === "ACTIVE" && r.expiresAt && (r.expiresAt - nowSec) > 0 && (r.expiresAt - nowSec) <= 600);
    if (expiringSoon.length > 0) {
      alerts.push({
        cls: "warn",
        icon: "clock",
        text: `${expiringSoon.length} active reservation${expiringSoon.length > 1 ? "s expire" : " expires"} within 10 minutes.`,
        btn: "Review Reservations",
        action: `adminJumpToReservations('ACTIVE')`,
      });
    }
    const pendingPay = Number(dash.pendingCheckoutRequests || 0);
    if (pendingPay > 0) {
      alerts.push({
        cls: "info",
        icon: "card",
        text: `${pendingPay} pending customer checkout quote${pendingPay > 1 ? "s" : ""} awaiting confirmation.`,
        btn: "View Payments",
        action: `window.openAdminExtPage && window.openAdminExtPage('payments')`,
      });
    }
    const alertStrip = document.getElementById("adminAlertsStrip");
    if (alertStrip) {
      alertStrip.innerHTML = alerts.map((a) => `
        <div class="alert-row ${a.cls}">
          <span class="alert-row-left">${iconSvg(a.icon)}<span>${esc(a.text)}</span></span>
          <button type="button" class="btn btn-outline btn-sm" onclick="${a.action}">${esc(a.btn)}</button>
        </div>
      `).join("");
    }

    // Recent activity feed (clean indicators, no emojis)
    const actEl = document.getElementById("recentActivityList");
    const events = dash.recentActivity || [];
    if (!events.length) {
      actEl.innerHTML = `<div class="empty-state"><h4>No activity yet</h4><p>Register a vehicle entry or load demo data in System Settings.</p></div>`;
    } else {
      const iconMap = {
        ENTRY: ["IN", "var(--success-soft)", "var(--success)"],
        EXIT: ["OUT", "var(--danger-soft)", "var(--danger)"],
        AUTO_ALLOCATE: ["PRI", "var(--purple-soft)", "var(--purple)"],
        WAIT: ["Q", "var(--warning-soft)", "var(--warning)"],
        CANCEL: ["X", "var(--bg-elevated)", "var(--text-muted)"],
        RESERVATION: ["RSV", "var(--primary-soft)", "var(--primary)"],
        EXPIRE: ["EXP", "var(--warning-soft)", "var(--warning)"],
        SYSTEM: ["SYS", "var(--cyan-soft)", "var(--cyan)"],
      };
      actEl.innerHTML = events.map((e) => {
        const [ic, bg, fg] = iconMap[e.type] || ["EV", "var(--bg-elevated)", "var(--text)"];
        return `
          <div class="activity-item">
            <div class="activity-dot" style="background:${bg};color:${fg};font-size:9.5px;font-weight:800;">${ic}</div>
            <div class="activity-body">
              <div class="activity-msg">${esc(e.message)}</div>
              <div class="activity-time">${esc(e.timestampFormatted || "")}</div>
            </div>
          </div>
        `;
      }).join("");
    }
  }

  /* ---------- Vehicle Entry Enhancements ---------- */
  function syncEntryConditionalFields() {
    const type = document.getElementById("entryType").value;
    const prio = document.getElementById("entryPriority").value;
    document.getElementById("entryAccessibleWrap").style.display = (prio === "ACCESSIBLE" || type === "ACCESSIBLE_CAR") ? "block" : "none";
    document.getElementById("entryEmergencyWrap").style.display = (prio === "EMERGENCY") ? "block" : "none";
  }

  async function updateEntryCompatAvailability() {
    const badgeBox = document.getElementById("entryCompatBadge");
    if (!badgeBox) return;
    try {
      const slotsData = await API.getSlots();
      currentSlotsData = slotsData;
      const vType = document.getElementById("entryType").value;
      const targetCat = vType === "BIKE" ? "BIKE" : (vType === "EV" ? "EV_CHARGING" : (vType === "ACCESSIBLE_CAR" ? "ACCESSIBLE_CAR" : "STANDARD_CAR"));
      const catSlots = (slotsData.slots || []).filter((s) => s.category === targetCat);
      const free = catSlots.filter((s) => !s.occupied && !s.reserved).length;
      badgeBox.innerHTML = free > 0
        ? `<span class="compat-pill ok">${free} of ${catSlots.length} ${esc(catDisplayName(targetCat))} slots available</span>`
        : `<span class="compat-pill full">Full — vehicle will enter waiting queue</span>`;
    } catch (_) {
      badgeBox.innerHTML = "";
    }
  }

  async function lookupEntryVehicle() {
    const reg = document.getElementById("entryReg").value.trim().toUpperCase();
    const hint = document.getElementById("entryLookupHint");
    if (!reg) {
      hint.textContent = "Enter a registration number first.";
      return;
    }
    hint.textContent = "Checking registered accounts & active status...";
    try {
      let foundNote = [];
      // 1. Check active parked / waiting status via custom HashTable
      try {
        const s = await API.searchVehicle(reg);
        if (s.vehicle) {
          hint.style.color = "var(--danger)";
          hint.textContent = `Already ${s.vehicle.status}${s.vehicle.parkingSlotId ? " in slot " + s.vehicle.parkingSlotId : " in waiting queue"}!`;
          return;
        }
      } catch (_) { /* Not currently in lot — good */ }

      // 2. Check registered users list to auto-detect vehicle category
      const usersData = await API.getAdminUsers(reg);
      let matched = null;
      let owner = null;
      for (const u of usersData.users || []) {
        for (const v of u.vehicles || []) {
          if (String(v.registrationNumber).toUpperCase() === reg) {
            matched = v;
            owner = u;
            break;
          }
        }
        if (matched) break;
      }
      if (matched) {
        document.getElementById("entryType").value = matched.vehicleType;
        if (matched.accessibleVerified) {
          document.getElementById("entryAccessible").checked = true;
        }
        if (matched.emergencyVerified) {
          document.getElementById("entryEmergencyVerified").checked = true;
        }
        syncEntryConditionalFields();
        await updateEntryCompatAvailability();
        foundNote.push(`Registered to ${owner.fullName} (${matched.vehicleType})`);
        if (matched.accessibleVerified) foundNote.push("Accessible verified");
        if (matched.emergencyVerified) foundNote.push("Emergency verified");
        hint.style.color = "var(--success)";
        hint.textContent = foundNote.join(" · ");
      } else {
        hint.style.color = "var(--text-muted)";
        hint.textContent = "Not found in registered customer profiles — select category manually.";
      }
    } catch (e) {
      hint.style.color = "var(--danger)";
      hint.textContent = e.message;
    }
  }

  async function lookupEntryReservation() {
    const ref = document.getElementById("entryResRef").value.trim().toUpperCase();
    const hint = document.getElementById("entryResHint");
    if (!ref) { hint.textContent = ""; return; }
    try {
      const data = await API.getReservations();
      const found = (data.reservations || []).find((r) => String(r.id).toUpperCase() === ref);
      if (!found) {
        hint.style.color = "var(--danger)";
        hint.textContent = `Reservation ${ref} not found.`;
        return;
      }
      if (found.status !== "ACTIVE") {
        hint.style.color = "var(--warning)";
        hint.textContent = `Found, but status is ${found.status}.`;
        return;
      }
      document.getElementById("entryReg").value = found.registrationNumber;
      document.getElementById("entryPriority").value = "RESERVATION";
      if (found.slotCategory === "BIKE") document.getElementById("entryType").value = "BIKE";
      else if (found.slotCategory === "EV_CHARGING") document.getElementById("entryType").value = "EV";
      else if (found.slotCategory === "ACCESSIBLE_CAR") document.getElementById("entryType").value = "ACCESSIBLE_CAR";
      else document.getElementById("entryType").value = "CAR";
      syncEntryConditionalFields();
      hint.style.color = "var(--success)";
      hint.textContent = `Active hold for ${found.registrationNumber} on slot ${found.slotId}.`;
    } catch (e) {
      hint.style.color = "var(--danger)";
      hint.textContent = e.message;
    }
  }

  /* ---------- Vehicle Exit Searchable Picker & Non-Mutating Preview ---------- */
  async function loadExitPicker() {
    const slotsData = await API.getSlots();
    currentSlotsData = slotsData;
    renderExitPicker();
    if (selectedExitReg) renderExitPreview(selectedExitReg);
  }

  function renderExitPicker() {
    const listEl = document.getElementById("exitPickerList");
    if (!listEl) return;
    const q = (document.getElementById("exitSearchInput")?.value || "").trim().toUpperCase();
    const parked = (currentSlotsData?.slots || []).filter((s) => s.occupied && s.assignedVehicle);
    const filtered = q
      ? parked.filter((s) => s.assignedVehicle.toUpperCase().includes(q) || s.id.toUpperCase().includes(q))
      : parked;

    if (!filtered.length) {
      listEl.innerHTML = `<div style="padding:16px;text-align:center;font-size:12.5px;color:var(--text-muted);">${parked.length ? "No parked vehicles match your search." : "No vehicles are currently parked."}</div>`;
      return;
    }
    listEl.innerHTML = filtered.map((s) => {
      const est = s.vehicle ? computeBillEstimate(s.vehicle.entryTime, s.vehicle.vehicleType) : null;
      return `
        <button type="button" class="exit-picker-row ${s.assignedVehicle === selectedExitReg ? "active" : ""}" data-pick-reg="${esc(s.assignedVehicle)}">
          <span><strong class="mono">${esc(s.assignedVehicle)}</strong> · <span class="mono">${esc(s.id)}</span> <span style="color:var(--text-muted);font-size:12px;">(${esc(catDisplayName(s.category))})</span></span>
          <span class="mono" style="font-size:12px;font-weight:700;">${est ? `${formatDuration(est.parkedSec)} · Est. ${currentSymbol}${est.total}` : ""}</span>
        </button>
      `;
    }).join("");

    listEl.querySelectorAll("[data-pick-reg]").forEach((btn) => {
      btn.addEventListener("click", () => {
        selectedExitReg = btn.dataset.pickReg;
        document.getElementById("exitReg").value = selectedExitReg;
        document.getElementById("exitSearchInput").value = selectedExitReg;
        renderExitPicker();
        renderExitPreview(selectedExitReg);
      });
    });
  }

  function renderExitPreview(reg) {
    const box = document.getElementById("exitBillingPreview");
    if (!box) return;
    const slot = (currentSlotsData?.slots || []).find((s) => s.occupied && s.assignedVehicle === reg);
    if (!slot || !slot.vehicle) {
      box.innerHTML = "";
      return;
    }
    const v = slot.vehicle;
    const est = computeBillEstimate(v.entryTime, v.vehicleType);
    box.innerHTML = `
      <div class="billing-preview-card">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
          <strong>Billing Preview (Non-Mutating)</strong>
          <span class="badge badge-blue mono">${esc(slot.id)}</span>
        </div>
        <div class="receipt-row"><span>Vehicle Registration</span><strong class="mono">${esc(v.registrationNumber)}</strong></div>
        <div class="receipt-row"><span>Category</span><span>${esc(catDisplayName(slot.category))}</span></div>
        <div class="receipt-row"><span>Entry Time</span><span class="mono">${esc(v.entryTimeFormatted)}</span></div>
        <div class="receipt-row"><span>Current Time</span><span class="mono">${new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" })}</span></div>
        <div class="receipt-row"><span>Live Duration</span><strong>${formatDuration(est.parkedSec)}</strong></div>
        <div class="receipt-row"><span>Hourly Rate</span><span class="mono">${currentSymbol}${est.rate} / hr</span></div>
        <div class="receipt-row"><span>Billable Hours (ceiling, min 1 hr)</span><span>${est.billedHours} hr</span></div>
        <div class="receipt-row total"><span>Estimated Total</span><span>${currentSymbol}${est.total.toFixed(2)}</span></div>
        <p style="font-size:11.5px;color:var(--text-muted);margin:8px 0 12px;">Preview only — this does <strong>not</strong> exit the vehicle. Final billing is verified by the C++ backend on confirmation.</p>
        <button type="button" class="btn btn-danger" style="width:100%;" id="reviewConfirmExitBtn">Review &amp; Confirm Exit</button>
      </div>
    `;
    document.getElementById("reviewConfirmExitBtn")?.addEventListener("click", () => {
      confirmAction(
        "Confirm Vehicle Exit",
        `Process exit for <strong class="mono">${esc(v.registrationNumber)}</strong> from slot <strong class="mono">${esc(slot.id)}</strong>?<br/><br/>Estimated charge: <strong>${currentSymbol}${est.total.toFixed(2)}</strong> (${est.billedHours} hr × ${currentSymbol}${est.rate}/hr).<br/><span style="font-size:12px;color:var(--text-muted);">If a compatible vehicle is waiting in the queue, this slot will be automatically reallocated.</span>`,
        () => performExit(v.registrationNumber, false),
        "Complete Exit & Release Slot",
        "btn-danger"
      );
    });
  }

  /* ---------- Enhanced Compact 2D Parking Map ---------- */
  async function loadParkingMap() {
    currentSlotsData = await API.getSlots();
    renderParkingMap();
  }

  function renderParkingMap() {
    if (!currentSlotsData) return;
    const catFilter = document.getElementById("mapCategoryFilter").value;
    const stFilter = document.getElementById("mapStatusFilter").value;
    const searchQ = (document.getElementById("mapSearchVehicle")?.value || "").trim().toUpperCase();
    const container = document.getElementById("parkingMapContainer");
    const isDemo6 = currentSlotsData.activeConfig === "demo6";

    const zones = {};
    for (const s of currentSlotsData.slots || []) {
      if (!zones[s.zone]) zones[s.zone] = [];
      zones[s.zone].push(s);
    }

    const zoneKeys = Object.keys(zones).sort();
    let html = `
      <div class="adm-lot-gate">
        <span>ENTRANCE GATE →</span>
        <span>${esc(currentSlotsData.lotName)}</span>
        <span>← EXIT GATE</span>
      </div>
    `;

    zoneKeys.forEach((z, zIdx) => {
      const slots = zones[z];
      const occCount = slots.filter((s) => s.occupied).length;
      html += `
        <div class="adm-zone-block">
          <div class="zone-header">
            <span>Zone ${esc(z)} — ${esc(slots[0].categoryLabel)}</span>
            <span class="badge ${occCount === slots.length ? "badge-red" : "badge-green"}">${occCount}/${slots.length} occupied</span>
          </div>
          <div class="adm-slots-grid ${isDemo6 ? "demo6" : ""}">
            ${slots.map((s) => {
              const matchCat = catFilter === "ALL" || s.category === catFilter;
              const matchSt = stFilter === "ALL" || s.status === stFilter;
              const matchSearch = !searchQ || s.id.toUpperCase().includes(searchQ) || (s.assignedVehicle || "").toUpperCase().includes(searchQ) || (s.reservedForVehicle || "").toUpperCase().includes(searchQ);
              const dim = (!matchCat || !matchSt || !matchSearch) ? "dimmed" : "";
              const sel = (selectedMapSlotId === s.id || (searchQ && matchSearch && (s.id.toUpperCase() === searchQ || (s.assignedVehicle || "").toUpperCase() === searchQ))) ? "selected-slot" : "";
              const graphic = s.occupied
                ? topViewVehicleSvg(s.category, "OCCUPIED")
                : (s.reserved ? `<span class="badge badge-amber" style="font-size:9px;padding:2px 5px;">RESERVED</span>` : `<span class="slot-empty-hint">OPEN</span>`);
              const label = s.occupied ? s.assignedVehicle : (s.reserved ? s.reservedForVehicle : `${s.distanceFromEntrance}m`);
              return `
                <button type="button" class="slot-tile adm-compact ${s.status} ${dim} ${sel}" data-slot-id="${esc(s.id)}" title="${esc(s.id)} · ${esc(s.status)}${s.assignedVehicle ? " · " + esc(s.assignedVehicle) : ""}">
                  <div class="slot-top">
                    <span class="mono">${esc(s.id)}</span>
                    <span class="slot-cat-tag">${catShortTag(s.category)}</span>
                  </div>
                  <div class="slot-graphic">${graphic}</div>
                  <div class="slot-plate mono">${esc(label)}</div>
                </button>
              `;
            }).join("")}
          </div>
        </div>
      `;
      if (zIdx < zoneKeys.length - 1) {
        html += `<div class="adm-drive-aisle"><span>← Drive Lane</span><span>→ Drive Lane</span></div>`;
      }
    });

    container.innerHTML = html;
    container.style.transform = `scale(${mapZoom})`;
    container.querySelectorAll(".slot-tile").forEach((btn) => {
      btn.addEventListener("click", () => {
        const slot = (currentSlotsData?.slots || []).find((s) => s.id === btn.dataset.slotId);
        if (slot) {
          selectedMapSlotId = slot.id;
          renderParkingMap();
          openSlotDrawer(slot);
        }
      });
    });
  }

  function openSlotDrawer(slot) {
    if (!slot) return;
    let bodyHtml = `
      <div class="receipt-sheet">
        <div class="receipt-row"><span>Slot ID</span><strong class="mono">${esc(slot.id)}</strong></div>
        <div class="receipt-row"><span>Category</span><span>${esc(slot.categoryLabel)}</span></div>
        <div class="receipt-row"><span>Status</span><span class="badge ${slot.status === "AVAILABLE" ? "badge-green" : slot.status === "OCCUPIED" ? "badge-red" : "badge-amber"}">${esc(slot.status)}</span></div>
        <div class="receipt-row"><span>Zone</span><span>Zone ${esc(slot.zone)}</span></div>
        <div class="receipt-row"><span>Distance from Gate</span><strong>${slot.distanceFromEntrance} meters</strong></div>
    `;
    let footHtml = `<button class="btn btn-outline" type="button" onclick="window.AdminDrawer.close()">Close</button>`;

    if (slot.occupied && slot.vehicle) {
      const v = slot.vehicle;
      const est = computeBillEstimate(v.entryTime, v.vehicleType);
      bodyHtml += `
        <div class="receipt-row"><span>Registration</span><strong class="mono">${esc(v.registrationNumber)}</strong></div>
        <div class="receipt-row"><span>Priority</span>${priorityBadge(v.priorityValue, v.priorityLabel)}</div>
        <div class="receipt-row"><span>Entry Time</span><span class="mono">${esc(v.entryTimeFormatted)}</span></div>
        <div class="receipt-row"><span>Live Duration</span><strong>${formatDuration(est.parkedSec)}</strong></div>
        <div class="receipt-row"><span>Hourly Rate</span><span class="mono">${currentSymbol}${est.rate}/hr</span></div>
        <div class="receipt-row total"><span>Est. Charges</span><span>${currentSymbol}${est.total.toFixed(2)}</span></div>
      `;
      footHtml = `
        <button class="btn btn-outline" type="button" id="drawerTicketBtn">View Ticket</button>
        <button class="btn btn-danger" type="button" id="drawerExitBtn">Review Exit</button>
      `;
    } else if (slot.reserved) {
      bodyHtml += `
        <div class="receipt-row"><span>Reservation Ref</span><strong class="mono">${esc(slot.reservationId)}</strong></div>
        <div class="receipt-row"><span>Reserved For</span><strong class="mono">${esc(slot.reservedForVehicle)}</strong></div>
      `;
    }
    bodyHtml += `</div>`;
    AdminDrawer.open(`Slot ${slot.id} — ${slot.categoryLabel}`, bodyHtml, footHtml);

    document.getElementById("drawerTicketBtn")?.addEventListener("click", () => {
      AdminDrawer.close();
      showActiveParkingTicket(slot);
    });
    document.getElementById("drawerExitBtn")?.addEventListener("click", () => {
      AdminDrawer.close();
      window.adminJumpToExitWith(slot.assignedVehicle);
    });
  }

  /* ---------- FIFO Waiting Queues (with collapsible Technical View) ---------- */
  async function loadFifoQueues() {
    const data = await API.getQueue();
    currentFifoData = data;
    document.getElementById("fifoTotalBadge").textContent = `${data.totalWaiting} Waiting`;
    renderFifoQueues();
  }

  function renderFifoQueues() {
    const container = document.getElementById("fifoQueueContainer");
    if (!container || !currentFifoData) return;
    const nowSec = Math.floor(Date.now() / 1000);
    const activeQueues = (currentFifoData.queues || []).filter((q) => q.size > 0);
    if (!activeQueues.length) {
      container.innerHTML = `<div class="empty-state"><h4>All FIFO Waiting Queues Are Empty</h4><p>Regular vehicles appear here automatically when their compatible parking category is full.</p></div>`;
      return;
    }
    container.innerHTML = activeQueues.map((q) => `
      <div class="mb-18">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;flex-wrap:wrap;gap:8px;">
          <h4 style="margin:0;">${esc(catDisplayName(q.category))} Queue (${q.size})</h4>
          <span class="badge badge-green">Next Eligible: ${esc(q.frontReg)}</span>
        </div>
        <div class="table-wrap">
          <table>
            <thead><tr><th>Position</th><th>Registration</th><th>Arrival Time</th><th>Waiting</th><th>Action</th></tr></thead>
            <tbody>
              ${q.nodes.map((n) => {
                const liveWait = n.arrivalTime ? Math.max(0, nowSec - n.arrivalTime) : (n.waitingSeconds || 0);
                return `
                  <tr>
                    <td class="mono"><strong>#${n.position}</strong> ${n.isFront ? `<span class="badge badge-green" style="margin-left:4px;">NEXT</span>` : ""}</td>
                    <td class="mono"><strong>${esc(n.registrationNumber)}</strong></td>
                    <td class="mono nowrap">${esc(n.arrivalTimeFormatted)}</td>
                    <td class="mono live-wait" data-arr="${n.arrivalTime || 0}">${formatDuration(liveWait)}</td>
                    <td><button class="btn btn-soft-danger btn-sm" data-cancel-fifo="${esc(n.registrationNumber)}">Cancel</button></td>
                  </tr>
                `;
              }).join("")}
            </tbody>
          </table>
        </div>
        <details class="tech-view">
          <summary>Technical View — Linked-List FRONT / REAR Pointers &amp; Arrival Sequence</summary>
          <div class="tech-view-body" style="font-size:12px;">
            <div class="mono" style="margin-bottom:8px;"><strong>FRONT</strong> → ${esc(q.frontReg)} &nbsp;|&nbsp; <strong>REAR</strong> → ${esc(q.rearReg)} &nbsp;|&nbsp; Nodes: ${q.size}</div>
            <div style="display:flex;flex-wrap:wrap;gap:6px;align-items:center;">
              ${q.nodes.map((n, i) => `
                <span class="badge ${n.isFront ? "badge-green" : n.isRear ? "badge-purple" : "badge-muted"} mono">${esc(n.registrationNumber)} (#${n.arrivalSequence})</span>
                ${i < q.nodes.length - 1 ? `<span>→</span>` : `<span class="mono" style="color:var(--text-muted);">→ NULL</span>`}
              `).join("")}
            </div>
          </div>
        </details>
      </div>
    `).join("");

    container.querySelectorAll("[data-cancel-fifo]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const reg = btn.dataset.cancelFifo;
        confirmAction("Cancel Waiting Vehicle", `Remove <strong class="mono">${esc(reg)}</strong> from the FIFO waiting queue?`, async () => {
          try {
            const res = await API.cancelQueue(reg);
            showToast(res.message, "success");
            await refreshCurrentPage();
          } catch (e) { showToast(e.message, "error"); }
        }, "Remove from Queue");
      });
    });
  }

  /* ---------- Priority Queues (with emergency highlight & collapsible Technical View) ---------- */
  async function loadPriorityQueues() {
    const data = await API.getPriorityQueue();
    currentPriorityData = data;
    document.getElementById("pqTotalBadge").textContent = `${data.totalWaiting} Priority Waiting`;
    const validBadge = document.getElementById("pqValidBadge");
    validBadge.className = `badge ${data.allHeapsValid ? "badge-green" : "badge-red"}`;
    validBadge.textContent = data.allHeapsValid ? "Heap Property Valid" : "Heap Invalid";
    renderPriorityQueues();
  }

  function renderPriorityQueues() {
    const container = document.getElementById("priorityQueueContainer");
    if (!container || !currentPriorityData) return;
    const active = (currentPriorityData.priorityQueues || []).filter((p) => p.size > 0);
    if (!active.length) {
      container.innerHTML = `<div class="empty-state"><h4>All Priority Queues Are Empty</h4><p>Emergency, accessible, or reservation-priority vehicles appear here when their category is full.</p></div>`;
      return;
    }
    container.innerHTML = active.map((pq) => `
      <div class="mb-18" style="padding:14px;border:1px solid var(--border);border-radius:12px;background:var(--bg-subtle);">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;flex-wrap:wrap;gap:8px;">
          <h4 style="margin:0;">${esc(catDisplayName(pq.category))} Priority Queue (${pq.size})</h4>
          <span class="badge ${pq.root?.priorityValue === 1 ? "badge-red" : "badge-purple"}">Next Eligible: ${esc(pq.root?.registrationNumber || "-")} (P${pq.root?.priorityValue})</span>
        </div>

        <div class="table-wrap" style="background:var(--bg-elevated);">
          <table>
            <thead><tr><th>Order</th><th>Vehicle</th><th>Priority Level</th><th>Seq</th><th>Action</th></tr></thead>
            <tbody>
              ${pq.logicalExtractionOrder.map((n) => `
                <tr class="${n.priorityValue === 1 ? "row-emergency" : ""}">
                  <td class="mono"><strong>#${n.extractionOrder}</strong> ${n.extractionOrder === 1 ? `<span class="badge badge-green" style="margin-left:4px;">NEXT</span>` : ""}</td>
                  <td class="mono"><strong>${esc(n.registrationNumber)}</strong></td>
                  <td>${priorityBadge(n.priorityValue, n.priorityLabel)}</td>
                  <td class="mono">#${n.arrivalSequence}</td>
                  <td><button class="btn btn-soft-danger btn-sm" data-cancel-pq="${esc(n.registrationNumber)}">Cancel</button></td>
                </tr>
              `).join("")}
            </tbody>
          </table>
        </div>

        <details class="tech-view">
          <summary>Technical View — Zero-Based Binary Min-Heap Backing Array</summary>
          <div class="tech-view-body">
            <div class="table-wrap" style="background:var(--bg-elevated);">
              <table>
                <thead><tr><th>Index</th><th>Vehicle</th><th>Priority / Seq</th><th>Parent / Children</th></tr></thead>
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
        </details>
      </div>
    `).join("");

    container.querySelectorAll("[data-cancel-pq]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const reg = btn.dataset.cancelPq;
        confirmAction("Cancel Priority Vehicle", `Remove <strong class="mono">${esc(reg)}</strong> from the priority min-heap?`, async () => {
          try {
            const res = await API.cancelPriorityQueue(reg);
            showToast(res.message, "success");
            await refreshCurrentPage();
          } catch (e) { showToast(e.message, "error"); }
        }, "Remove from Priority Queue");
      });
    });
  }

  /* ---------- Reservations (Filters + Search + Live Countdown) ---------- */
  async function loadReservations() {
    const data = await API.getReservations();
    currentReservationsData = data;
    document.getElementById("resActiveBadge").textContent = `${data.activeCount} Active`;
    renderReservationsTable();
  }

  function renderReservationsTable() {
    const body = document.getElementById("reservationsBody");
    if (!body || !currentReservationsData) return;
    const q = (document.getElementById("resSearchInput")?.value || "").trim().toUpperCase();
    const nowSec = Math.floor(Date.now() / 1000);
    const all = currentReservationsData.reservations || [];
    const items = all.filter((r) => {
      if (resStatusFilter !== "ALL" && r.status !== resStatusFilter) return false;
      if (q && !String(r.id).toUpperCase().includes(q) && !String(r.registrationNumber).toUpperCase().includes(q) && !String(r.slotId).toUpperCase().includes(q)) return false;
      return true;
    });
    if (!items.length) {
      body.innerHTML = `<tr><td colspan="8" style="text-align:center;color:var(--text-muted);padding:26px;">No reservations match the current filter.</td></tr>`;
      return;
    }
    body.innerHTML = items.map((r) => {
      const badgeCls = r.status === "ACTIVE" ? "badge-green" : r.status === "USED" ? "badge-blue" : r.status === "EXPIRED" ? "badge-amber" : "badge-muted";
      const rem = r.status === "ACTIVE" && r.expiresAt ? (r.expiresAt - nowSec) : null;
      const expiring = rem !== null && rem <= 600 && rem > 0;
      const cdText = rem === null ? "—" : formatCountdown(rem);
      return `
        <tr class="${expiring ? "row-expiring" : ""}">
          <td class="mono nowrap"><strong>${esc(r.id)}</strong></td>
          <td class="mono nowrap">${esc(r.registrationNumber)}</td>
          <td class="mono nowrap">${esc(r.slotId)}</td>
          <td class="nowrap">${esc(catDisplayName(r.slotCategory))}</td>
          <td class="mono nowrap" style="font-size:11.5px;">${esc(r.expiresAtFormatted)}</td>
          <td class="mono nowrap live-cd" data-exp="${r.status === "ACTIVE" ? (r.expiresAt || 0) : 0}" style="font-size:12px;font-weight:700;color:${expiring ? "var(--warning)" : "inherit"};">${cdText}</td>
          <td><span class="badge ${badgeCls}">${esc(r.status)}</span></td>
          <td>${r.status === "ACTIVE" ? `<button class="btn btn-soft-danger btn-sm" data-cancel-res="${esc(r.id)}">Cancel</button>` : "—"}</td>
        </tr>
      `;
    }).join("");

    body.querySelectorAll("[data-cancel-res]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const id = btn.dataset.cancelRes;
        confirmAction("Cancel Reservation", `Cancel active reservation <strong class="mono">${esc(id)}</strong> and release its reserved slot?`, async () => {
          try {
            const res = await API.cancelReservation(id);
            showToast(res.message, "success");
            await refreshCurrentPage();
          } catch (e) { showToast(e.message, "error"); }
        }, "Cancel Reservation");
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
        <td class="mono nowrap">${esc(r.recordId)}</td>
        <td class="mono nowrap"><strong>${esc(r.registrationNumber)}</strong></td>
        <td class="nowrap">${esc(r.vehicleType)}</td>
        <td class="mono nowrap">${esc(r.slotId)}</td>
        <td class="mono nowrap" style="font-size:11.5px;">${esc(r.entryTimeFormatted)}</td>
        <td class="mono nowrap" style="font-size:11.5px;">${esc(r.exitTimeFormatted)}</td>
        <td class="nowrap">${formatDuration(r.durationSeconds)}</td>
        <td class="nowrap">${formatDuration(r.waitSeconds)}</td>
        <td class="mono nowrap"><strong>${currentSymbol}${Number(r.totalCharges).toFixed(0)}</strong></td>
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

  /* ---------- Analytics (with real Date-Range Filtering) ---------- */
  async function loadAnalytics() {
    const [data, hist] = await Promise.all([
      API.getAnalytics(),
      API.getHistory({ sortBy: "entryTime", order: "asc" }),
    ]);
    lastAnalyticsBase = data;
    lastHistoryAll = hist.records || [];
    renderAnalyticsWithRange();
  }

  function dateStrFromLocal(d) {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return `${y}-${m}-${day}`;
  }

  function renderAnalyticsWithRange() {
    if (!lastAnalyticsBase) return;
    let payload = lastAnalyticsBase;

    if (analyticsRange !== "all" && Array.isArray(lastHistoryAll)) {
      const today = new Date();
      let fromStr = "";
      let toStr = dateStrFromLocal(today);
      if (analyticsRange === "today") {
        fromStr = toStr;
      } else if (analyticsRange === "7d") {
        const d = new Date(today); d.setDate(d.getDate() - 6); fromStr = dateStrFromLocal(d);
      } else if (analyticsRange === "30d") {
        const d = new Date(today); d.setDate(d.getDate() - 29); fromStr = dateStrFromLocal(d);
      } else if (analyticsRange === "custom") {
        fromStr = document.getElementById("analyticsFromDate")?.value || "";
        toStr = document.getElementById("analyticsToDate")?.value || "";
      }

      const recs = lastHistoryAll.filter((r) => {
        const d = r.date || "";
        if (fromStr && d < fromStr) return false;
        if (toStr && d > toStr) return false;
        return true;
      });

      const dailyMap = {};
      const hourly = new Array(24).fill(0);
      const catDist = {};
      const durBuckets = { "0-30 min": 0, "30-60 min": 0, "1-2 hrs": 0, "2-4 hrs": 0, "4+ hrs": 0 };
      let rev = 0, sumDur = 0, sumWait = 0;

      for (const r of recs) {
        const d = r.date || "Unknown";
        if (!dailyMap[d]) dailyMap[d] = { arr: 0, dep: 0, rev: 0 };
        dailyMap[d].arr++; dailyMap[d].dep++; dailyMap[d].rev += Number(r.totalCharges || 0);
        rev += Number(r.totalCharges || 0);
        sumDur += Number(r.durationSeconds || 0);
        sumWait += Number(r.waitSeconds || 0);
        if (r.entryTime) {
          const hr = new Date(r.entryTime * 1000).getHours();
          hourly[hr]++;
        }
        const ct = r.vehicleType || "CAR";
        catDist[ct] = (catDist[ct] || 0) + 1;
        const mins = Number(r.durationSeconds || 0) / 60;
        if (mins < 30) durBuckets["0-30 min"]++;
        else if (mins < 60) durBuckets["30-60 min"]++;
        else if (mins < 120) durBuckets["1-2 hrs"]++;
        else if (mins < 240) durBuckets["2-4 hrs"]++;
        else durBuckets["4+ hrs"]++;
      }

      const win = Number(lastAnalyticsBase.slidingWindowPeak?.windowHours || 3);
      let bestStart = 0, bestSum = -1, cur = 0;
      for (let i = 0; i < 24; i++) {
        cur += hourly[i];
        if (i >= win) cur -= hourly[i - win];
        if (i >= win - 1 && cur > bestSum) { bestSum = cur; bestStart = i - win + 1; }
      }
      const pad2 = (n) => String(n).padStart(2, "0");
      const labels = Object.keys(dailyMap).sort();

      payload = {
        summary: {
          totalRevenue: rev,
          averageDurationMinutes: recs.length ? (sumDur / recs.length) / 60 : 0,
          averageWaitingSeconds: recs.length ? sumWait / recs.length : 0,
        },
        slidingWindowPeak: {
          windowHours: win,
          startHour: bestSum > 0 ? bestStart : -1,
          endHour: bestSum > 0 ? bestStart + win : -1,
          totalArrivals: Math.max(0, bestSum),
          label: bestSum > 0 ? `${pad2(bestStart)}:00 - ${pad2(bestStart + win)}:00` : "--",
        },
        daily: {
          labels,
          arrivals: labels.map((l) => dailyMap[l].arr),
          departures: labels.map((l) => dailyMap[l].dep),
          revenue: labels.map((l) => dailyMap[l].rev),
        },
        hourlyArrivals: { labels: Array.from({ length: 24 }, (_, i) => `${pad2(i)}:00`), values: hourly },
        categoryDistribution: catDist,
        durationBuckets: durBuckets,
        occupancyByCategory: lastAnalyticsBase.occupancyByCategory || {},
        _filteredCount: recs.length,
      };
    }

    const s = payload.summary || {};
    document.getElementById("anRevenue").textContent = `${currentSymbol}${Number(s.totalRevenue || 0).toFixed(0)}`;
    document.getElementById("anRevenueMeta").textContent = analyticsRange === "all"
      ? "From all completed records"
      : `${payload._filteredCount} completed records in range`;
    document.getElementById("anAvgDur").textContent = `${Number(s.averageDurationMinutes || 0).toFixed(0)} min`;
    document.getElementById("anAvgWait").textContent = formatDuration(s.averageWaitingSeconds || 0);
    const pw = payload.slidingWindowPeak || {};
    document.getElementById("anPeakWindow").textContent = pw.label || "--";
    document.getElementById("anPeakMeta").textContent = `${pw.totalArrivals || 0} arrivals in ${pw.windowHours || 3}h window`;
    ParkingCharts.renderAll(payload);
  }

  /* ---------- Data Structure Visualizer (100% preserved) ---------- */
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
        : `${reg} exited ${res.releasedSlot}. Bill: ${currentSymbol}${res.record.totalCharges}.`;
      showToast(msg, "success");

      document.getElementById("exitResult").innerHTML = `
        <div class="result-banner success">
          <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;">
            <strong>Exit Completed — Slot ${esc(res.releasedSlot)} Released</strong>
            <button class="btn btn-primary btn-sm" id="viewLastReceiptBtn">View Printable Receipt</button>
          </div>
          <div style="margin-top:8px;font-size:13px;">
            Parked duration: <strong>${esc(res.receipt.parkedDurationFormatted)}</strong> ·
            Billed: <strong>${res.record.billedHours} hr × ${currentSymbol}${res.record.hourlyRate} = ${currentSymbol}${res.record.totalCharges}</strong>
          </div>
          ${alloc ? `<div style="margin-top:8px;padding:8px 10px;border-radius:8px;background:var(--purple-soft);color:var(--purple);font-weight:700;font-size:12.5px;">
            Automatic Reallocation: ${esc(alloc.registrationNumber)} (${esc(alloc.priorityLabel)}, seq #${alloc.arrivalSequence}) moved immediately into slot ${esc(res.releasedSlot)}.
          </div>` : `<div style="margin-top:6px;font-size:12px;color:var(--text-muted);">No compatible waiting vehicle in queue. Slot is now available.</div>`}
        </div>
      `;
      document.getElementById("viewLastReceiptBtn").addEventListener("click", () => showReceiptModal(res.receipt));
      if (openReceipt) showReceiptModal(res.receipt);
      selectedExitReg = "";
      document.getElementById("exitReg").value = "";
      document.getElementById("exitSearchInput").value = "";
      document.getElementById("exitBillingPreview").innerHTML = "";
      await refreshCurrentPage();
    } catch (err) {
      showToast(err.message, "error");
      document.getElementById("exitResult").innerHTML = `<div class="result-banner danger"><strong>Exit Failed:</strong> ${esc(err.message)}</div>`;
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
      if (currentPage === "analytics" && lastAnalyticsBase) renderAnalyticsWithRange();
      if (currentPage === "visualizer") loadVisualizer();
    });

    document.getElementById("sidebarToggleBtn").addEventListener("click", () => {
      const sb = document.getElementById("sidebar");
      if (window.innerWidth <= 860) sb.classList.toggle("mobile-open");
      else sb.classList.toggle("collapsed");
    });

    // Collapsible sidebar groups (persisted)
    let savedGroups = {};
    try { savedGroups = JSON.parse(localStorage.getItem("ps_adm_groups") || "{}"); } catch (_) {}
    document.querySelectorAll(".nav-group").forEach((grp) => {
      const key = grp.dataset.group;
      const toggle = grp.querySelector(".nav-group-toggle");
      if (savedGroups[key] === true) {
        grp.classList.add("collapsed");
        toggle?.setAttribute("aria-expanded", "false");
      }
      toggle?.addEventListener("click", () => {
        const isCollapsed = grp.classList.toggle("collapsed");
        toggle.setAttribute("aria-expanded", String(!isCollapsed));
        savedGroups[key] = isCollapsed;
        try { localStorage.setItem("ps_adm_groups", JSON.stringify(savedGroups)); } catch (_) {}
      });
    });

    // Drawer close handlers
    document.getElementById("detailDrawerBackdrop")?.addEventListener("click", () => AdminDrawer.close());
    document.getElementById("detailDrawerCloseBtn")?.addEventListener("click", () => AdminDrawer.close());
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") AdminDrawer.close();
    });

    // Topbar env pill jumps to System Settings
    document.getElementById("topbarEnvBadge")?.addEventListener("click", () => {
      window.openAdminExtPage?.("settings");
    });

    document.getElementById("connRetryBtn")?.addEventListener("click", () => refreshCurrentPage());

    document.querySelectorAll(".nav-item[data-page]").forEach((btn) => {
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

    // System Settings controls (moved out of topbar)
    document.getElementById("configSwitchSelect")?.addEventListener("change", async (e) => {
      const target = e.target.value;
      const prev = currentDashboard?.activeConfig || "default50";
      confirmAction(
        "Switch Parking Configuration",
        `Switch to <strong>${target === "demo6" ? "6-Slot Viva Demo" : "50-Slot Standard"}</strong>?<br/><br/>All currently parked vehicles, waiting queues, and reservations will be reset for the selected configuration.`,
        async () => {
          try {
            const res = await API.switchConfig(target);
            showToast(res.message, "success");
            await refreshCurrentPage();
          } catch (err) { showToast(err.message, "error"); }
        },
        "Switch Configuration",
        "btn-primary"
      );
      e.target.value = prev;
    });

    document.getElementById("populateDemoBtn")?.addEventListener("click", () => {
      confirmAction(
        "Load Demonstration Dataset",
        "Populate sample parked vehicles, waiting queues, priority heap items, and reservations? This modifies the current parking lot state.",
        async () => {
          try {
            const res = await API.populateDemo();
            showToast(res.message, "success");
            await refreshCurrentPage();
          } catch (err) { showToast(err.message, "error"); }
        },
        "Load Demo Data",
        "btn-primary"
      );
    });

    document.getElementById("resetLotBtn")?.addEventListener("click", () => {
      confirmAction(
        "Reset Parking Lot",
        "<strong>Warning:</strong> This clears all currently parked vehicles, waiting queues, priority heaps, and active reservations.",
        async () => {
          try {
            const res = await API.resetLot();
            showToast(res.message, "warning");
            await refreshCurrentPage();
          } catch (err) { showToast(err.message, "error"); }
        },
        "Reset Entire Lot",
        "btn-danger"
      );
    });

    // Entry form enhancements
    syncEntryConditionalFields();
    document.getElementById("entryType").addEventListener("change", () => {
      syncEntryConditionalFields();
      updateEntryCompatAvailability();
    });
    document.getElementById("entryPriority").addEventListener("change", syncEntryConditionalFields);
    document.getElementById("entryLookupBtn")?.addEventListener("click", lookupEntryVehicle);
    document.getElementById("entryResLookupBtn")?.addEventListener("click", lookupEntryReservation);
    document.getElementById("entryResetBtn")?.addEventListener("click", () => {
      document.getElementById("entryLookupHint").textContent = "";
      document.getElementById("entryResHint").textContent = "";
      setTimeout(() => { syncEntryConditionalFields(); updateEntryCompatAvailability(); }, 10);
    });

    document.getElementById("entryForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      const payload = {
        registrationNumber: document.getElementById("entryReg").value.trim().toUpperCase(),
        vehicleType: document.getElementById("entryType").value,
        priorityCategory: document.getElementById("entryPriority").value,
        reservationRef: document.getElementById("entryResRef").value.trim().toUpperCase(),
        accessibleEligible: document.getElementById("entryAccessible").checked,
        emergencyVerified: document.getElementById("entryEmergencyVerified").checked,
        ownerNote: document.getElementById("entryNote").value.trim(),
      };
      try {
        const res = await API.vehicleEntry(payload);
        const parked = res.outcome === "PARKED";
        showToast(res.message, parked ? "success" : "warning");
        document.getElementById("entryResult").innerHTML = parked
          ? `
            <div class="result-banner success">
              <strong>Parking Slot Allocated</strong>
              <div class="receipt-sheet" style="margin-top:10px;background:var(--bg-elevated);">
                <div class="receipt-row"><span>Vehicle Registration</span><strong class="mono">${esc(res.vehicle.registrationNumber)}</strong></div>
                <div class="receipt-row"><span>Allocated Slot</span><strong class="mono">${esc(res.slot.id)}</strong></div>
                <div class="receipt-row"><span>Parking Zone</span><span>Zone ${esc(res.slot.zone)} (${esc(res.slot.categoryLabel)})</span></div>
                <div class="receipt-row"><span>Entry Time</span><span class="mono">${esc(res.vehicle.entryTimeFormatted)}</span></div>
                <div class="receipt-row"><span>Hourly Rate</span><span class="mono">${currentSymbol}${rateForType(res.vehicle.vehicleType)} / hr</span></div>
              </div>
              <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:12px;">
                <button type="button" class="btn btn-primary btn-sm" id="entryViewMapBtn">View on Map</button>
                <button type="button" class="btn btn-outline btn-sm" id="entryPrintTicketBtn">Print Parking Ticket</button>
                <button type="button" class="btn btn-outline btn-sm" id="entryNextVehBtn">Register Next Vehicle</button>
              </div>
            </div>
          `
          : `
            <div class="result-banner warning">
              <strong>Added to Waiting Queue (No Compatible Slot Available)</strong>
              <div style="margin-top:6px;font-size:13.5px;">
                Vehicle <strong class="mono">${esc(res.vehicle.registrationNumber)}</strong> — ${esc(res.message)}
              </div>
              <div style="margin-top:6px;font-size:12px;">Queue Type: <strong>${esc(res.queueType)}</strong> · Position: <strong>#${res.queuePosition}</strong> · Arrival Seq: <strong>#${res.vehicle.arrivalSequence}</strong></div>
            </div>
          `;
        if (parked) {
          const fakeSlot = { ...res.slot, occupied: true, assignedVehicle: res.vehicle.registrationNumber, vehicle: res.vehicle };
          document.getElementById("entryViewMapBtn")?.addEventListener("click", () => window.adminJumpToMap("ALL", "ALL", res.slot.id));
          document.getElementById("entryPrintTicketBtn")?.addEventListener("click", () => showActiveParkingTicket(fakeSlot));
          document.getElementById("entryNextVehBtn")?.addEventListener("click", () => {
            document.getElementById("entryResult").innerHTML = "";
            document.getElementById("entryReg").focus();
          });
        }
        document.getElementById("entryForm").reset();
        document.getElementById("entryLookupHint").textContent = "";
        document.getElementById("entryResHint").textContent = "";
        syncEntryConditionalFields();
        await refreshCurrentPage();
      } catch (err) {
        showToast(err.message, "error");
        document.getElementById("entryResult").innerHTML = `<div class="result-banner danger"><strong>Entry Rejected:</strong> ${esc(err.message)}</div>`;
      }
    });

    // Exit searchable picker
    document.getElementById("exitSearchInput")?.addEventListener("input", renderExitPicker);

    // Parking map filters & 2D controls
    document.getElementById("mapCategoryFilter").addEventListener("change", renderParkingMap);
    document.getElementById("mapStatusFilter").addEventListener("change", renderParkingMap);
    document.getElementById("mapSearchVehicle")?.addEventListener("input", renderParkingMap);
    document.getElementById("admMapZoomInBtn")?.addEventListener("click", () => { mapZoom = Math.min(1.6, +(mapZoom + 0.15).toFixed(2)); renderParkingMap(); });
    document.getElementById("admMapZoomOutBtn")?.addEventListener("click", () => { mapZoom = Math.max(0.65, +(mapZoom - 0.15).toFixed(2)); renderParkingMap(); });
    document.getElementById("admMapResetBtn")?.addEventListener("click", () => { mapZoom = 1; selectedMapSlotId = null; document.getElementById("mapSearchVehicle").value = ""; renderParkingMap(); });
    document.getElementById("admMapFullBtn")?.addEventListener("click", () => {
      document.getElementById("admMapViewport")?.classList.toggle("fullscreen");
    });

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
              ${v.estimatedCharges ? `<div>Estimated Bill: <strong>${currentSymbol}${v.estimatedCharges}</strong></div>` : ""}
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

    // Reservations filters, search & duration presets
    document.querySelectorAll("#resFilterPills .pill-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        resStatusFilter = btn.dataset.resStatus;
        document.querySelectorAll("#resFilterPills .pill-btn").forEach((b) => b.classList.toggle("active", b === btn));
        renderReservationsTable();
      });
    });
    document.getElementById("resSearchInput")?.addEventListener("input", renderReservationsTable);
    document.querySelectorAll("#resDurPresets .dur-preset-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        document.getElementById("resDuration").value = btn.dataset.dur;
        document.querySelectorAll("#resDurPresets .dur-preset-btn").forEach((b) => b.classList.toggle("active", b === btn));
      });
    });
    document.getElementById("resDuration")?.addEventListener("input", (e) => {
      document.querySelectorAll("#resDurPresets .dur-preset-btn").forEach((b) => b.classList.toggle("active", b.dataset.dur === e.target.value));
    });

    document.getElementById("reservationForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      try {
        const res = await API.createReservation({
          registrationNumber: document.getElementById("resReg").value.trim().toUpperCase(),
          vehicleType: document.getElementById("resType").value,
          durationMinutes: parseInt(document.getElementById("resDuration").value, 10) || 30,
          slotId: document.getElementById("resSlotId").value.trim().toUpperCase(),
          accessibleEligible: document.getElementById("resAccessible").checked,
        });
        showToast(res.message, "success");
        document.getElementById("reservationForm").reset();
        document.getElementById("resDuration").value = "30";
        document.querySelectorAll("#resDurPresets .dur-preset-btn").forEach((b) => b.classList.toggle("active", b.dataset.dur === "30"));
        await refreshCurrentPage();
      } catch (err) { showToast(err.message, "error"); }
    });

    // History filters & HeapSort trigger
    document.getElementById("historyApplyBtn").addEventListener("click", loadHistory);
    document.getElementById("historySortBy").addEventListener("change", loadHistory);
    document.getElementById("historyOrder").addEventListener("change", loadHistory);
    document.getElementById("historyType").addEventListener("change", loadHistory);

    // Analytics date-range pills
    document.querySelectorAll("#analyticsRangePills .pill-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        analyticsRange = btn.dataset.range;
        document.querySelectorAll("#analyticsRangePills .pill-btn").forEach((b) => b.classList.toggle("active", b === btn));
        document.getElementById("analyticsCustomDates").style.display = analyticsRange === "custom" ? "flex" : "none";
        if (analyticsRange !== "custom") renderAnalyticsWithRange();
      });
    });
    document.getElementById("analyticsApplyRangeBtn")?.addEventListener("click", renderAnalyticsWithRange);

    // Visualizer tabs
    document.querySelectorAll("[data-vtab]").forEach((btn) => {
      btn.addEventListener("click", () => {
        document.querySelectorAll("[data-vtab]").forEach((b) => b.classList.remove("active"));
        document.querySelectorAll(".tab-panel").forEach((p) => p.classList.remove("active"));
        btn.classList.add("active");
        document.getElementById(`vtab-${btn.dataset.vtab}`).classList.add("active");
      });
    });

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

    // Live 1-second ticker for durations & countdowns (no extra API calls)
    setInterval(() => {
      const nowSec = Math.floor(Date.now() / 1000);
      if (currentPage === "queue") {
        document.querySelectorAll(".live-wait").forEach((el) => {
          const arr = Number(el.dataset.arr || 0);
          if (arr > 0) el.textContent = formatDuration(nowSec - arr);
        });
      }
      if (currentPage === "reservations") {
        document.querySelectorAll(".live-cd").forEach((el) => {
          const exp = Number(el.dataset.exp || 0);
          if (exp > 0) {
            const rem = exp - nowSec;
            el.textContent = formatCountdown(rem);
            el.style.color = rem <= 600 && rem > 0 ? "var(--warning)" : "inherit";
          }
        });
      }
    }, 1000);

    // Initial load + gentle 15s polling
    navigateTo("dashboard");
    setInterval(() => {
      if (["dashboard", "map", "live-vehicles", "queue", "priority"].includes(currentPage)) {
        refreshCurrentPage();
      }
    }, 15000);
  });
})();
