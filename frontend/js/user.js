/* ==========================================================================
   Park-Smart — Customer Portal Controller
   Simple, friendly, zero-jargon customer experience.
   Preserves all existing backend APIs, auth, CSRF, billing & allocation rules.
   ========================================================================== */
(() => {
  let csrfToken = sessionStorage.getItem("ps_csrf") || "";
  let currentUser = null;
  let dashData = null;
  let slotsData = null;
  let pricingData = null;
  let historyRecords = [];

  let activeNav = "home";
  let selectedVehReg = localStorage.getItem("ps_default_veh") || "";
  let bookingMode = "reserve"; // "reserve" | "parknow"
  let reserveMinutes = 30;
  let selectedSlotId = "";
  let recommendedSlotId = "";
  let mapView = localStorage.getItem("ps_map_view") || "2d"; // "2d" | "3d" | "list"
  let mapZoom = 1;
  let map3D = null;
  let editingVehId = null;
  let confirmFn = null;
  let liveTickTimer = null;

  const ICONS = {
    CAR: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 15v-3l2.2-5h11.6L20 12v3H4z"/><circle cx="7.5" cy="16.5" r="1.8"/><circle cx="16.5" cy="16.5" r="1.8"/></svg>`,
    BIKE: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="5.5" cy="17" r="3.2"/><circle cx="18.5" cy="17" r="3.2"/><path d="M5.5 17L9 10h6l3.5 7M10 10l1.5-3H14"/></svg>`,
    EV: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M13 2L4 14h7l-1 8 9-12h-7l1-8z"/></svg>`,
    ACCESSIBLE_CAR: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="5" r="2"/><path d="M12 8v5h4l2.5 5"/><path d="M9.5 11.5a5 5 0 1 0 6 7"/></svg>`,
  };

  function esc(s) {
    return String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }

  function catFromVehicleType(t) {
    if (t === "BIKE") return "BIKE";
    if (t === "EV") return "EV_CHARGING";
    if (t === "ACCESSIBLE_CAR") return "ACCESSIBLE_CAR";
    return "STANDARD_CAR";
  }

  function typeLabel(t) {
    if (t === "BIKE") return "Two-Wheeler";
    if (t === "EV" || t === "EV_CHARGING") return "Electric Vehicle";
    if (t === "ACCESSIBLE_CAR") return "Accessible Car";
    return "Standard Car";
  }

  function fmtDur(sec) {
    sec = Math.max(0, Math.floor(sec || 0));
    const h = Math.floor(sec / 3600);
    const m = Math.floor((sec % 3600) / 60);
    const s = sec % 60;
    if (h > 0) return `${h}h ${m}m ${s}s`;
    if (m > 0) return `${m}m ${s}s`;
    return `${s}s`;
  }

  function fmtCountdown(expiresEpoch) {
    const rem = Math.max(0, Math.floor(expiresEpoch - Date.now() / 1000));
    if (rem <= 0) return "Expired";
    const m = Math.floor(rem / 60);
    const s = rem % 60;
    return `${m}:${String(s).padStart(2, "0")}`;
  }

  function toast(msg, type = "info") {
    const stack = document.getElementById("toastStack");
    const el = document.createElement("div");
    el.className = `toast ${type}`;
    el.textContent = msg;
    stack.appendChild(el);
    setTimeout(() => {
      el.style.opacity = "0";
      el.style.transition = "opacity 0.2s";
      setTimeout(() => el.remove(), 220);
    }, 3600);
  }

  function openModal(id) { document.getElementById(id)?.classList.add("open"); }
  function closeModal(id) { document.getElementById(id)?.classList.remove("open"); }

  function askConfirm(title, bodyText, okLabel, onOk) {
    document.getElementById("confirmTitle").textContent = title;
    document.getElementById("confirmBody").textContent = bodyText;
    const okBtn = document.getElementById("confirmOkBtn");
    okBtn.textContent = okLabel || "Confirm";
    confirmFn = onOk;
    openModal("confirmModal");
  }

  async function api(path, opts = {}) {
    const method = (opts.method || "GET").toUpperCase();
    const headers = { "Content-Type": "application/json", ...(opts.headers || {}) };
    if (method !== "GET" && csrfToken) headers["X-CSRF-Token"] = csrfToken;

    let res;
    try {
      res = await fetch(path, { ...opts, method, credentials: "same-origin", headers });
    } catch (_) {
      throw new Error("Connection lost. Please check your internet and try again.");
    }
    if (res.status === 401) {
      window.location.href = "/login";
      throw new Error("Please sign in to continue.");
    }
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.error || "Something went wrong. Please try again.");
    }
    return data;
  }

  function getSelectedVehicle() {
    const vehs = currentUser?.vehicles || [];
    if (!vehs.length) return null;
    const found = vehs.find((v) => v.registrationNumber === selectedVehReg);
    if (found) return found;
    selectedVehReg = vehs[0].registrationNumber;
    return vehs[0];
  }

  function getRateForType(type) {
    const r = pricingData?.ratesPerHour || {};
    if (type === "BIKE") return r.BIKE ?? 10;
    if (type === "EV" || type === "EV_CHARGING") return r.EV ?? 40;
    if (type === "ACCESSIBLE_CAR") return r.ACCESSIBLE_CAR ?? 30;
    return r.CAR ?? 30;
  }

  /* ---------- Navigation ---------- */
  function setActiveNav(nav, subTab = null) {
    activeNav = nav;
    document.querySelectorAll("[data-nav]").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.nav === nav);
    });
    document.querySelectorAll(".view").forEach((v) => {
      v.classList.toggle("active", v.id === `view-${nav}`);
    });
    const titles = {
      home: "Home",
      find: "Find Parking",
      myparking: "My Parking",
      activity: "Activity",
      profile: "Profile",
    };
    document.getElementById("topbarTitle").textContent = titles[nav] || "Park-Smart";
    history.replaceState({}, "", `/user/${nav === "home" ? "dashboard" : nav}`);

    if (nav === "myparking" && subTab) activateTab("mptab", subTab);
    if (nav === "activity" && subTab) activateTab("acttab", subTab);

    renderCurrentView();
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function activateTab(prefix, name) {
    document.querySelectorAll(`[data-${prefix}]`).forEach((b) => {
      b.classList.toggle("active", b.dataset[prefix] === name);
    });
    document.querySelectorAll(`[id^="${prefix}-"]`).forEach((p) => {
      p.classList.toggle("active", p.id === `${prefix}-${name}`);
    });
  }

  /* ---------- Data Sync ---------- */
  async function loadAllData() {
    const [d, s, p, h] = await Promise.all([
      api("/api/user/dashboard"),
      api("/api/user/slots"),
      fetch("/api/public/pricing").then((r) => (r.ok ? r.json() : {})).catch(() => ({})),
      api("/api/user/history"),
    ]);
    dashData = d;
    currentUser = d.user;
    slotsData = s;
    pricingData = p;
    historyRecords = h.records || [];

    // Update shell profile identity
    const firstName = (currentUser?.fullName || "Guest").split(" ")[0];
    const initials = firstName.slice(0, 1).toUpperCase();
    document.getElementById("sbAvatar").textContent = initials;
    document.getElementById("topAvatar").textContent = initials;
    document.getElementById("sbUserName").textContent = currentUser?.fullName || "Account";
    document.getElementById("sbUserEmail").textContent = currentUser?.email || "";

    const hr = new Date().getHours();
    const greetWord = hr < 12 ? "Good morning" : hr < 17 ? "Good afternoon" : "Good evening";
    document.getElementById("homeGreeting").textContent = `${greetWord}, ${firstName}`;

    // Validate selected slot still available
    if (selectedSlotId) {
      const sl = (slotsData.slots || []).find((x) => x.id === selectedSlotId);
      if (!sl || sl.occupied || sl.reserved) {
        selectedSlotId = "";
      }
    }

    renderCurrentView();
  }

  function renderCurrentView() {
    if (!dashData || !currentUser) return;
    if (activeNav === "home") renderHome();
    if (activeNav === "find") renderFindParking();
    if (activeNav === "myparking") renderMyParking();
    if (activeNav === "activity") renderActivity();
    if (activeNav === "profile") renderProfile();
  }

  /* ---------- 1. HOME (Context-Aware Dashboard) ---------- */
  function renderHome() {
    const banner = document.getElementById("homeContextBanner");
    const vehs = currentUser.vehicles || [];
    const active = dashData.activeParking?.active || [];
    const reservations = (dashData.reservations?.reservations || []).filter((r) => r.status === "ACTIVE");
    const waiting = dashData.queueStatus?.waiting || [];
    const avail = dashData.availability || {};

    if (!vehs.length) {
      // CASE 1: New user without a vehicle
      banner.innerHTML = `
        <div class="hero-card">
          <div class="hero-card-body">
            <span class="hero-eyebrow">Welcome aboard</span>
            <h3>Add your vehicle to get started.</h3>
            <p class="hero-card-meta">Save your car, bike, or EV once to reserve spaces and check in seamlessly.</p>
            <div class="hero-card-actions">
              <button type="button" class="btn btn-primary" id="homeAddVehBtn">+ Add Vehicle</button>
              <button type="button" class="btn btn-outline" id="homeViewMapBtn">View Map</button>
            </div>
          </div>
          <div class="hero-card-media">
            <img src="/assets/hero-parking.jpg" alt="Modern parking facility" />
          </div>
        </div>
      `;
      document.getElementById("homeAddVehBtn")?.addEventListener("click", () => openVehicleModal(null, true));
      document.getElementById("homeViewMapBtn")?.addEventListener("click", () => setActiveNav("find"));
    } else if (active.length) {
      // CASE 4: Currently parked -> Live Parking Ticket
      const a = active[0];
      banner.innerHTML = `
        <div class="ticket-hero">
          <div>
            <span class="badge badge-blue" style="background:rgba(37,99,235,0.28);color:#dbeafe;">Active Parking Ticket</span>
            <div class="ticket-slot-big">Slot ${esc(a.parkingSlotId)}</div>
            <div style="font-size:15px;color:#cbd5e1;">${esc(a.registrationNumber)} · ${esc(typeLabel(a.vehicleType))}</div>
            <div class="ticket-stats">
              <div>Entry Time<strong>${esc((a.entryTimeFormatted || "").slice(11, 16) || "-")}</strong></div>
              <div>Duration<strong id="liveHomeDur" data-entry="${a.entryTime}">${fmtDur(a.currentDurationSeconds)}</strong></div>
              <div>Hourly Rate<strong>₹${a.hourlyRate}/hr</strong></div>
              <div>Estimated<strong>₹${Number(a.estimatedCharges || 0).toFixed(0)}</strong></div>
            </div>
          </div>
          <div class="ticket-actions">
            <button type="button" class="btn btn-primary" id="homePayExitBtn">Pay &amp; Exit</button>
            <button type="button" class="btn btn-outline" style="background:rgba(255,255,255,0.1);border-color:rgba(255,255,255,0.22);color:#fff;" id="homeLocateBtn">Locate My Vehicle</button>
            <button type="button" class="btn btn-outline" style="background:transparent;border-color:rgba(255,255,255,0.22);color:#fff;" id="homeViewTicketBtn">View Ticket</button>
          </div>
        </div>
      `;
      document.getElementById("homePayExitBtn")?.addEventListener("click", () => openCheckout(a.registrationNumber));
      document.getElementById("homeLocateBtn")?.addEventListener("click", () => locateMyVehicle());
      document.getElementById("homeViewTicketBtn")?.addEventListener("click", () => openActiveTicketModal(a));
    } else if (reservations.length) {
      // CASE 3: Active reservation
      const r = reservations[0];
      banner.innerHTML = `
        <div class="res-hero">
          <div>
            <div style="display:flex;align-items:center;gap:10px;margin-bottom:8px;flex-wrap:wrap;">
              <span class="badge badge-amber">Upcoming Reservation</span>
              <span class="countdown-pill" data-expires="${r.expiresAt}">Expires in ${fmtCountdown(r.expiresAt)}</span>
            </div>
            <h3 style="font-family:var(--font-display);font-size:26px;margin:0 0 4px;color:var(--heading);">Slot ${esc(r.slotId)}</h3>
            <div style="font-size:14px;color:var(--body);">${esc(r.registrationNumber)} · ${esc(typeLabel(r.slotCategory))}</div>
          </div>
          <div style="display:flex;gap:10px;flex-wrap:wrap;">
            <button type="button" class="btn btn-primary" id="homeCheckInBtn">Check In</button>
            <button type="button" class="btn btn-outline" id="homeResMapBtn">View on Map</button>
            <button type="button" class="btn btn-danger-soft" id="homeCancelResBtn">Cancel</button>
          </div>
        </div>
      `;
      document.getElementById("homeCheckInBtn")?.addEventListener("click", () => checkInReservation(r));
      document.getElementById("homeResMapBtn")?.addEventListener("click", () => locateMyVehicle());
      document.getElementById("homeCancelResBtn")?.addEventListener("click", () => confirmCancelReservation(r.id));
    } else if (waiting.length) {
      // CASE 5: Waiting queue
      const w = waiting[0];
      banner.innerHTML = `
        <div class="queue-hero">
          <div>
            <span class="badge badge-blue">In Waiting Queue</span>
            <h3 style="font-family:var(--font-display);font-size:26px;margin:8px 0 4px;color:var(--heading);">Position #${w.position}</h3>
            <div style="font-size:14px;color:var(--body);">${esc(w.registrationNumber)} · ${esc(typeLabel(w.vehicleType))} · Waiting ${fmtDur(w.waitingSeconds)}</div>
          </div>
          <button type="button" class="btn btn-danger-soft" id="homeLeaveQueueBtn">Leave Queue</button>
        </div>
      `;
      document.getElementById("homeLeaveQueueBtn")?.addEventListener("click", () => confirmLeaveQueue(w.registrationNumber));
    } else {
      // CASE 2: No active session — inviting Smart Parking Plaza hero card
      banner.innerHTML = `
        <div class="hero-card">
          <div class="hero-card-body">
            <span class="hero-eyebrow">Smart Parking Plaza</span>
            <h3>${avail.availableSlots ?? 0} spaces available</h3>
            <p class="hero-card-meta">Out of ${avail.totalSlots ?? 0} parking spaces ready right now.</p>
            <div class="hero-card-actions">
              <button type="button" class="btn btn-primary" id="homeFindBtn">Find Parking →</button>
              <button type="button" class="btn btn-outline" id="homeViewMapBtn">View Map</button>
            </div>
          </div>
          <div class="hero-card-media">
            <img src="/assets/hero-parking.jpg" alt="Smart Parking Plaza" />
          </div>
        </div>
      `;
      document.getElementById("homeFindBtn")?.addEventListener("click", () => setActiveNav("find"));
      document.getElementById("homeViewMapBtn")?.addEventListener("click", () => setActiveNav("find"));
    }

    // 4 Compact Category Cards
    const cats = [
      { key: "STANDARD_CAR", vType: "CAR", label: "Standard Car" },
      { key: "BIKE", vType: "BIKE", label: "Two-Wheeler" },
      { key: "EV_CHARGING", vType: "EV", label: "Electric Vehicle" },
      { key: "ACCESSIBLE_CAR", vType: "ACCESSIBLE_CAR", label: "Accessible Parking" },
    ];
    const availMap = {};
    (avail.categories || []).forEach((c) => { availMap[c.category] = c.available; });

    document.getElementById("homeCategories").innerHTML = cats.map((c) => {
      const free = availMap[c.key] ?? 0;
      const rate = getRateForType(c.vType);
      return `
        <button type="button" class="cat-card" data-pick-cat="${c.vType}">
          <span class="cat-icon">${ICONS[c.vType]}</span>
          <div>
            <div class="cat-name">${c.label}</div>
            <div class="cat-meta"><span class="cat-count ${free === 0 ? "zero" : ""}">${free} available</span> · ₹${rate}/hour</div>
          </div>
        </button>
      `;
    }).join("");

    document.querySelectorAll("[data-pick-cat]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const match = (currentUser.vehicles || []).find((v) => v.vehicleType === btn.dataset.pickCat);
        if (match) selectedVehReg = match.registrationNumber;
        setActiveNav("find");
      });
    });
  }

  /* ---------- 2. FIND PARKING (UNIFIED MAP + BOOKING) ---------- */
  function renderFindParking() {
    const vehs = currentUser.vehicles || [];
    const selVeh = getSelectedVehicle();
    const chipBox = document.getElementById("findVehicleChips");

    let chipsHtml = vehs.map((v) => {
      const active = selVeh && v.registrationNumber === selVeh.registrationNumber;
      return `
        <button type="button" class="veh-chip ${active ? "selected" : ""}" data-select-veh="${esc(v.registrationNumber)}">
          <span style="width:20px;height:20px;color:${active ? "var(--blue)" : "var(--body)"};">${ICONS[v.vehicleType] || ICONS.CAR}</span>
          <span>
            <span class="veh-chip-plate">${esc(v.registrationNumber)}</span>
            <span class="veh-chip-type">${esc(typeLabel(v.vehicleType))}</span>
          </span>
        </button>
      `;
    }).join("");
    chipsHtml += `<button type="button" class="veh-chip" id="findAddVehBtn" style="border-style:dashed;color:var(--blue);font-weight:600;">+ Add Vehicle</button>`;
    chipBox.innerHTML = chipsHtml;

    chipBox.querySelectorAll("[data-select-veh]").forEach((b) => {
      b.addEventListener("click", () => {
        selectedVehReg = b.dataset.selectVeh;
        selectedSlotId = "";
        recommendedSlotId = "";
        renderFindParking();
      });
    });
    document.getElementById("findAddVehBtn")?.addEventListener("click", () => openVehicleModal(null, true));

    // Mode toggle & duration visibility
    document.querySelectorAll("[data-mode]").forEach((b) => {
      b.classList.toggle("selected", b.dataset.mode === bookingMode);
    });
    document.getElementById("reserveDurationWrap").style.display = bookingMode === "reserve" ? "block" : "none";

    // Map view switcher
    document.querySelectorAll("[data-mapview]").forEach((b) => {
      b.classList.toggle("active", b.dataset.mapview === mapView);
    });
    document.getElementById("findMap2D").style.display = mapView === "2d" ? "flex" : "none";
    document.getElementById("findMap3D").style.display = mapView === "3d" ? "block" : "none";
    document.getElementById("findMapList").style.display = mapView === "list" ? "block" : "none";

    renderFindMap();
    renderBookingSummary();
  }

  function renderFindMap() {
    const slots = slotsData?.slots || [];
    const selVeh = getSelectedVehicle();
    const compatCat = selVeh ? catFromVehicleType(selVeh.vehicleType) : null;

    if (mapView === "2d") {
      const container = document.getElementById("findMap2D");
      container.style.transform = `scale(${mapZoom.toFixed(2)})`;
      const isDemo6 = slotsData?.activeConfig === "demo6";
      const zones = {};
      slots.forEach((s) => {
        if (!zones[s.zone]) zones[s.zone] = [];
        zones[s.zone].push(s);
      });
      const zKeys = Object.keys(zones).sort();
      let html = `<div class="gate-bar"><span>Entry</span><span>${esc(slotsData?.lotName || "Parking Facility")}</span><span>Exit</span></div>`;
      zKeys.forEach((z, idx) => {
        const zs = zones[z];
        html += `
          <div>
            <div class="zone-lbl"><span>Zone ${esc(z)} · ${esc(typeLabel(zs[0].category))}</span><span>${zs.filter((x) => !x.occupied && !x.reserved).length} open</span></div>
            <div class="bay-grid ${isDemo6 ? "demo6" : ""}">
              ${zs.map((s) => {
                const isCompat = !compatCat || s.category === compatCat;
                const isSel = s.id === selectedSlotId;
                const isRec = s.id === recommendedSlotId;
                const canPick = isCompat && !s.occupied && !s.reserved;
                const classes = ["bay", s.status];
                if (s.isMine) classes.push("is-mine");
                if (isSel) classes.push("selected");
                if (isRec) classes.push("recommended");
                if (!isCompat && !s.isMine) classes.push("dimmed");
                const sub = s.isMine ? "Yours" : (isSel ? "Selected" : (s.status === "AVAILABLE" ? "Open" : (s.status === "RESERVED" ? "Held" : "Full")));
                return `
                  <button type="button" class="${classes.join(" ")}" data-pick-slot="${esc(s.id)}" ${canPick || s.isMine ? "" : "disabled"} aria-label="Space ${esc(s.id)}, ${esc(typeLabel(s.category))}, ${esc(sub)}">
                    <span class="bay-id">${esc(s.id)}</span>
                    <span style="width:18px;height:18px;color:${s.isMine || isSel ? "var(--blue)" : "var(--heading)"};opacity:${s.occupied && !s.isMine ? 0.55 : 0.85};">${ICONS[s.category === "EV_CHARGING" ? "EV" : (s.category === "BIKE" ? "BIKE" : (s.category === "ACCESSIBLE_CAR" ? "ACCESSIBLE_CAR" : "CAR"))]}</span>
                    <span class="bay-sub">${esc(sub)}</span>
                  </button>
                `;
              }).join("")}
            </div>
          </div>
        `;
        if (idx === 0 || idx === 2 || (isDemo6 && idx === 0)) {
          html += `<div class="aisle-line">Driving Lane</div>`;
        }
      });
      container.innerHTML = html;
      container.querySelectorAll("[data-pick-slot]").forEach((btn) => {
        btn.addEventListener("click", () => handleSlotPick(btn.dataset.pickSlot));
      });
    } else if (mapView === "3d") {
      if (!map3D && typeof ParkMap3D !== "undefined") {
        map3D = ParkMap3D.create(document.getElementById("findMap3D"), {
          onSelectSlot: (s) => handleSlotPick(s.id),
        });
      }
      map3D?.updateSlots(slots);
      map3D?.setFilters({ category: compatCat || "ALL", status: "ALL" });
    } else {
      // Accessible List View alternative
      const listEl = document.getElementById("findMapList");
      const openCompat = slots.filter((s) => (!compatCat || s.category === compatCat) && !s.occupied && !s.reserved);
      if (!openCompat.length) {
        listEl.innerHTML = `<div class="empty"><h4>No available spaces right now</h4><p>You can still continue to join the waiting queue.</p></div>`;
      } else {
        listEl.innerHTML = `<div class="list-stack">${openCompat.map((s) => `
          <div class="item-card" style="${s.id === selectedSlotId ? "border-color:var(--blue);background:var(--blue-soft);" : ""}">
            <div>
              <div class="item-title">Space ${esc(s.id)} ${s.id === recommendedSlotId ? `<span class="badge badge-blue">Recommended</span>` : ""}</div>
              <div class="item-meta">${esc(typeLabel(s.category))} · ${s.distanceFromEntrance} metres from entrance · ₹${s.hourlyRate}/hour</div>
            </div>
            <button type="button" class="btn ${s.id === selectedSlotId ? "btn-primary" : "btn-outline"} btn-sm" data-pick-slot="${esc(s.id)}">${s.id === selectedSlotId ? "Selected" : "Select"}</button>
          </div>
        `).join("")}</div>`;
        listEl.querySelectorAll("[data-pick-slot]").forEach((b) => b.addEventListener("click", () => handleSlotPick(b.dataset.pickSlot)));
      }
    }
  }

  function handleSlotPick(slotId) {
    const slot = (slotsData?.slots || []).find((s) => s.id === slotId);
    if (!slot) return;
    if (slot.isMine) {
      toast(`Your vehicle is assigned to Space ${slot.id}.`, "info");
      return;
    }
    const selVeh = getSelectedVehicle();
    if (!selVeh) {
      openVehicleModal(null, true);
      return;
    }
    if (slot.category !== catFromVehicleType(selVeh.vehicleType)) {
      toast(`Space ${slot.id} is for ${typeLabel(slot.category)}. Choose a ${typeLabel(selVeh.vehicleType)} space.`, "warning");
      return;
    }
    if (slot.occupied || slot.reserved) {
      toast(`Space ${slot.id} is no longer available.`, "warning");
      return;
    }
    selectedSlotId = slot.id;
    renderFindMap();
    renderBookingSummary();
  }

  function recommendBestSpace() {
    const selVeh = getSelectedVehicle();
    if (!selVeh) {
      openVehicleModal(null, true);
      return;
    }
    const needCat = catFromVehicleType(selVeh.vehicleType);
    const open = (slotsData?.slots || [])
      .filter((s) => s.category === needCat && !s.occupied && !s.reserved)
      .sort((a, b) => a.distanceFromEntrance - b.distanceFromEntrance);
    if (!open.length) {
      recommendedSlotId = "";
      selectedSlotId = "";
      toast("No compatible spaces are available right now.", "warning");
      renderBookingSummary();
      return;
    }
    recommendedSlotId = open[0].id;
    selectedSlotId = open[0].id;
    toast(`Recommended Space ${open[0].id} (${open[0].distanceFromEntrance}m from entrance).`, "success");
    renderFindMap();
    renderBookingSummary();
  }

  function renderBookingSummary() {
    const box = document.getElementById("bookingSummaryBody");
    const selVeh = getSelectedVehicle();
    if (!selVeh) {
      box.innerHTML = `<div class="empty" style="padding:18px 6px;"><h4>Add a vehicle first</h4><p>You need at least one saved vehicle to reserve or park.</p><button type="button" class="btn btn-primary btn-block" id="sumAddVehBtn">+ Add Vehicle</button></div>`;
      document.getElementById("sumAddVehBtn")?.addEventListener("click", () => openVehicleModal(null, true));
      return;
    }

    const needCat = catFromVehicleType(selVeh.vehicleType);
    const openCompat = (slotsData?.slots || []).filter((s) => s.category === needCat && !s.occupied && !s.reserved);
    const chosenSlot = (slotsData?.slots || []).find((s) => s.id === selectedSlotId);
    const rate = getRateForType(selVeh.vehicleType);

    if (!openCompat.length) {
      box.innerHTML = `
        <div class="rec-banner" style="background:var(--amber-soft);border-color:var(--amber-border);color:var(--heading);">
          <strong>No compatible spaces are available right now.</strong>
          <div style="margin-top:4px;font-size:12.5px;color:var(--body);">Join the waiting queue to be assigned the next available ${esc(typeLabel(selVeh.vehicleType))} space automatically.</div>
        </div>
        <div class="summary-row"><span>Vehicle</span><strong>${esc(selVeh.registrationNumber)}</strong></div>
        <div class="summary-row"><span>Category</span><strong>${esc(typeLabel(selVeh.vehicleType))}</strong></div>
        <button type="button" class="btn btn-primary btn-block" style="margin-top:14px;" id="joinQueueSubmitBtn">Join Waiting Queue</button>
      `;
      document.getElementById("joinQueueSubmitBtn")?.addEventListener("click", () => submitParkNow(selVeh, true));
      return;
    }

    const recHtml = chosenSlot && chosenSlot.id === recommendedSlotId
      ? `<div class="rec-banner"><strong>Recommended Space</strong> · Space ${esc(chosenSlot.id)} is the nearest open spot (${chosenSlot.distanceFromEntrance} metres from entrance).</div>`
      : "";

    box.innerHTML = `
      ${recHtml}
      <div class="summary-row"><span>Vehicle</span><strong>${esc(selVeh.registrationNumber)}</strong></div>
      <div class="summary-row"><span>Vehicle Type</span><strong>${esc(typeLabel(selVeh.vehicleType))}</strong></div>
      <div class="summary-row"><span>Parking Space</span><strong>${chosenSlot ? esc(chosenSlot.id) : "Nearest Available"}</strong></div>
      <div class="summary-row"><span>Distance</span><strong>${chosenSlot ? `${chosenSlot.distanceFromEntrance} metres` : "Auto-assigned"}</strong></div>
      <div class="summary-row"><span>Hourly Rate</span><strong>₹${rate}/hour</strong></div>
      ${bookingMode === "reserve" ? `<div class="summary-row"><span>Hold Duration</span><strong>${reserveMinutes} minutes</strong></div>` : ""}
      ${bookingMode === "parknow" && chosenSlot ? `<div style="font-size:11.5px;color:var(--body);margin-top:10px;">For immediate parking, the final nearest open space is confirmed at check-in.</div>` : ""}
      <button type="button" class="btn btn-primary btn-block" style="margin-top:16px;" id="confirmBookingBtn">
        ${bookingMode === "reserve" ? "Confirm Reservation" : "Park Now"}
      </button>
    `;

    document.getElementById("confirmBookingBtn")?.addEventListener("click", () => {
      if (bookingMode === "reserve") submitReservation(selVeh, chosenSlot ? chosenSlot.id : "");
      else submitParkNow(selVeh, false);
    });
  }

  async function submitReservation(veh, slotId) {
    const label = slotId ? `Space ${slotId}` : "the nearest available space";
    askConfirm(
      "Confirm Reservation",
      `Hold ${label} for ${veh.registrationNumber} for ${reserveMinutes} minutes?`,
      "Confirm Reservation",
      async () => {
        try {
          const res = await api("/api/user/reservations", {
            method: "POST",
            body: JSON.stringify({ registrationNumber: veh.registrationNumber, durationMinutes: reserveMinutes, slotId }),
          });
          toast(`Reservation confirmed for Space ${res.reservation.slotId}.`, "success");
          selectedSlotId = "";
          recommendedSlotId = "";
          await loadAllData();
          setActiveNav("myparking", "reservations");
        } catch (err) {
          toast(err.message, "error");
          await loadAllData();
        }
      }
    );
  }

  async function submitParkNow(veh, expectQueue) {
    const title = expectQueue ? "Join Waiting Queue" : "Start Parking Now";
    const desc = expectQueue
      ? `Add ${veh.registrationNumber} to the waiting queue for the next available ${typeLabel(veh.vehicleType)} space?`
      : `Confirm check-in for ${veh.registrationNumber}? Billing starts once your space is assigned. If the lot fills up before confirmation, you will be added to the waiting queue.`;
    askConfirm(title, desc, expectQueue ? "Join Queue" : "Confirm Check-In", async () => {
      try {
        const res = await api("/api/user/parking/request", {
          method: "POST",
          body: JSON.stringify({ registrationNumber: veh.registrationNumber }),
        });
        if (res.outcome === "PARKED") toast(`Parking started in Space ${res.slot.id}.`, "success");
        else toast("Added to the waiting queue. We'll assign the next open space.", "warning");
        selectedSlotId = "";
        await loadAllData();
        setActiveNav("myparking", res.outcome === "PARKED" ? "active" : "queue");
      } catch (err) {
        toast(err.message, "error");
        await loadAllData();
      }
    });
  }

  function locateMyVehicle() {
    setActiveNav("find");
    const mine = (slotsData?.slots || []).find((s) => s.isMine);
    if (mine) toast(`Your vehicle is located at Space ${mine.id} (Zone ${mine.zone}).`, "info");
  }

  /* ---------- 3. MY PARKING (ACTIVE | RESERVATIONS | QUEUE) ---------- */
  function renderMyParking() {
    const active = dashData.activeParking?.active || [];
    const activeEl = document.getElementById("mptab-active");
    if (!active.length) {
      activeEl.innerHTML = `<div class="card empty"><h4>No active parking session</h4><p>Find and book a parking space whenever you're ready.</p><button type="button" class="btn btn-primary" onclick="window._psNav('find')">Find Parking</button></div>`;
    } else {
      activeEl.innerHTML = `<div class="list-stack">${active.map((a) => `
        <div class="ticket-hero" style="margin-bottom:0;">
          <div>
            <span class="badge badge-blue" style="background:rgba(37,99,235,0.28);color:#dbeafe;">Smart Parking Plaza</span>
            <div class="ticket-slot-big">Space ${esc(a.parkingSlotId)}</div>
            <div style="font-size:15px;color:#cbd5e1;">${esc(a.registrationNumber)} · ${esc(typeLabel(a.vehicleType))}</div>
            <div class="ticket-stats">
              <div>Entry<strong>${esc(a.entryTimeFormatted)}</strong></div>
              <div>Live Duration<strong data-entry="${a.entryTime}">${fmtDur(a.currentDurationSeconds)}</strong></div>
              <div>Rate<strong>₹${a.hourlyRate}/hr</strong></div>
              <div>Estimated<strong>₹${Number(a.estimatedCharges || 0).toFixed(0)}</strong></div>
            </div>
          </div>
          <div class="ticket-actions">
            <button type="button" class="btn btn-primary" data-pay-reg="${esc(a.registrationNumber)}">Pay &amp; Exit</button>
            <button type="button" class="btn btn-outline" style="background:rgba(255,255,255,0.1);border-color:rgba(255,255,255,0.22);color:#fff;" data-loc-btn="1">Locate Vehicle</button>
            <button type="button" class="btn btn-outline" style="background:transparent;border-color:rgba(255,255,255,0.22);color:#fff;" data-ticket-reg="${esc(a.registrationNumber)}">View Ticket</button>
          </div>
        </div>
      `).join("")}</div>`;
      activeEl.querySelectorAll("[data-pay-reg]").forEach((b) => b.addEventListener("click", () => openCheckout(b.dataset.payReg)));
      activeEl.querySelectorAll("[data-loc-btn]").forEach((b) => b.addEventListener("click", locateMyVehicle));
      activeEl.querySelectorAll("[data-ticket-reg]").forEach((b) => b.addEventListener("click", () => {
        const a = active.find((x) => x.registrationNumber === b.dataset.ticketReg);
        if (a) openActiveTicketModal(a);
      }));
    }

    // Reservations tab
    const resItems = dashData.reservations?.reservations || [];
    const resEl = document.getElementById("mptab-reservations");
    if (!resItems.length) {
      resEl.innerHTML = `<div class="card empty"><h4>No reservations yet</h4><p>Hold a space before you arrive from Find Parking.</p><button type="button" class="btn btn-primary" onclick="window._psNav('find')">Reserve a Space</button></div>`;
    } else {
      resEl.innerHTML = `<div class="list-stack">${resItems.map((r) => `
        <div class="item-card">
          <div>
            <div class="item-title">Space ${esc(r.slotId)} · ${esc(r.registrationNumber)}</div>
            <div class="item-meta">
              ${esc(typeLabel(r.slotCategory))} · Ref ${esc(r.id)} ·
              ${r.status === "ACTIVE" ? `<strong data-expires="${r.expiresAt}">Expires in ${fmtCountdown(r.expiresAt)}</strong>` : esc(r.status)}
            </div>
          </div>
          <div class="item-right">
            <span class="badge ${r.status === "ACTIVE" ? "badge-amber" : r.status === "USED" ? "badge-green" : "badge-gray"}">${esc(r.status)}</span>
            ${r.status === "ACTIVE" ? `
              <button type="button" class="btn btn-primary btn-sm" data-ci-id="${esc(r.id)}">Check In</button>
              <button type="button" class="btn btn-outline btn-sm" data-map-jump="1">View on Map</button>
              <button type="button" class="btn btn-danger-soft btn-sm" data-cr-id="${esc(r.id)}">Cancel</button>
            ` : ""}
          </div>
        </div>
      `).join("")}</div>`;
      resEl.querySelectorAll("[data-ci-id]").forEach((b) => b.addEventListener("click", () => {
        const r = resItems.find((x) => x.id === b.dataset.ciId);
        if (r) checkInReservation(r);
      }));
      resEl.querySelectorAll("[data-map-jump]").forEach((b) => b.addEventListener("click", locateMyVehicle));
      resEl.querySelectorAll("[data-cr-id]").forEach((b) => b.addEventListener("click", () => confirmCancelReservation(b.dataset.crId)));
    }

    // Waiting Queue tab
    const queue = dashData.queueStatus?.waiting || [];
    const qEl = document.getElementById("mptab-queue");
    if (!queue.length) {
      qEl.innerHTML = `<div class="card empty"><h4>You are not in a waiting queue</h4><p>If your preferred category is ever full, your position will appear here automatically.</p></div>`;
    } else {
      qEl.innerHTML = `<div class="list-stack">${queue.map((w) => `
        <div class="item-card">
          <div>
            <div class="item-title">Position #${w.position} · ${esc(w.registrationNumber)}</div>
            <div class="item-meta">${esc(typeLabel(w.vehicleType))} · Waiting ${fmtDur(w.waitingSeconds)} · Estimated wait ~${fmtDur(w.estimatedWaitSeconds)}</div>
          </div>
          <button type="button" class="btn btn-danger-soft btn-sm" data-leave-q="${esc(w.registrationNumber)}">Leave Queue</button>
        </div>
      `).join("")}</div>`;
      qEl.querySelectorAll("[data-leave-q]").forEach((b) => b.addEventListener("click", () => confirmLeaveQueue(b.dataset.leaveQ)));
    }
  }

  async function checkInReservation(r) {
    try {
      await api("/api/user/parking/request", {
        method: "POST",
        body: JSON.stringify({ registrationNumber: r.registrationNumber, reservationRef: r.id }),
      });
      toast(`Checked into Space ${r.slotId}.`, "success");
      await loadAllData();
      setActiveNav("myparking", "active");
    } catch (err) { toast(err.message, "error"); }
  }

  function confirmCancelReservation(id) {
    askConfirm("Cancel Reservation", "Release this reserved space so others can use it?", "Cancel Reservation", async () => {
      try {
        await api(`/api/user/reservations/${encodeURIComponent(id)}`, { method: "DELETE" });
        toast("Reservation cancelled.", "success");
        await loadAllData();
      } catch (err) { toast(err.message, "error"); }
    });
  }

  function confirmLeaveQueue(reg) {
    askConfirm("Leave Waiting Queue", `Remove ${reg} from the waiting queue?`, "Leave Queue", async () => {
      try {
        await api(`/api/user/queue/${encodeURIComponent(reg)}`, { method: "DELETE" });
        toast("Removed from waiting queue.", "success");
        await loadAllData();
      } catch (err) { toast(err.message, "error"); }
    });
  }

  function openActiveTicketModal(a) {
    document.getElementById("ticketModalTitle").textContent = "Digital Parking Ticket";
    const qrHtml = typeof ReceiptView !== "undefined" ? ReceiptView.renderQrHtml(`TICKET:${a.registrationNumber}:${a.parkingSlotId}`) : "";
    document.getElementById("ticketModalBody").innerHTML = `
      <div class="receipt-box">
        <div style="text-align:center;margin-bottom:14px;">
          <div style="font-size:12px;color:var(--body);text-transform:uppercase;letter-spacing:0.06em;">Smart Parking Plaza</div>
          <div style="font-family:var(--font-display);font-size:32px;font-weight:800;color:var(--navy);">Space ${esc(a.parkingSlotId)}</div>
        </div>
        <div class="receipt-row"><span>Vehicle</span><strong>${esc(a.registrationNumber)}</strong></div>
        <div class="receipt-row"><span>Category</span><strong>${esc(typeLabel(a.vehicleType))}</strong></div>
        <div class="receipt-row"><span>Entry Time</span><strong>${esc(a.entryTimeFormatted)}</strong></div>
        <div class="receipt-row"><span>Hourly Rate</span><strong>₹${a.hourlyRate}/hour</strong></div>
        <div class="receipt-row total"><span>Estimated Now</span><span>₹${Number(a.estimatedCharges || 0).toFixed(2)}</span></div>
        <div style="text-align:center;margin-top:16px;"><div style="display:inline-block;padding:8px;background:#fff;border-radius:10px;">${qrHtml}</div></div>
      </div>
    `;
    document.getElementById("ticketModalFoot").innerHTML = `
      <button type="button" class="btn btn-outline" data-close="ticketModal">Close</button>
      <button type="button" class="btn btn-primary" onclick="window.print()">Print Ticket</button>
    `;
    openModal("ticketModal");
  }

  /* ---------- Checkout & Demo Payment ---------- */
  async function openCheckout(reg) {
    try {
      const res = await api("/api/user/checkout", {
        method: "POST",
        body: JSON.stringify({ registrationNumber: reg }),
      });
      const q = res.quote;
      let method = "DEMO_UPI";
      document.getElementById("checkoutBody").innerHTML = `
        <div class="receipt-box">
          <div class="receipt-row"><span>Vehicle Number</span><strong>${esc(q.registrationNumber)}</strong></div>
          <div class="receipt-row"><span>Parking Slot</span><strong>${esc(q.slotId)}</strong></div>
          <div class="receipt-row"><span>Entry Time</span><strong>${esc(q.entryTimeFormatted)}</strong></div>
          <div class="receipt-row"><span>Total Duration</span><strong>${fmtDur(q.durationSeconds)}</strong></div>
          <div class="receipt-row"><span>Hourly Rate</span><strong>₹${q.hourlyRate}/hour (${q.billedHours} hr billed)</strong></div>
          <div class="receipt-row total"><span>Total Amount</span><span>₹${Number(q.totalAmount).toFixed(2)}</span></div>
        </div>
        <div style="font-size:12px;color:var(--body);margin-top:10px;">Partial hours are rounded up to the next hour (minimum 1 hour). Waiting time is free.</div>
        <div style="font-size:13px;font-weight:600;color:var(--heading);margin-top:14px;">Choose Demo Payment Method</div>
        <div class="pay-methods">
          <button type="button" class="pay-opt selected" data-pm="DEMO_UPI">Demo UPI</button>
          <button type="button" class="pay-opt" data-pm="DEMO_CARD">Demo Card</button>
          <button type="button" class="pay-opt" data-pm="DEMO_CASH">Demo Cash</button>
        </div>
        <div style="font-size:11.5px;color:var(--body);">Demo payment only — no real money or card details are collected.</div>
      `;
      document.querySelectorAll("[data-pm]").forEach((b) => {
        b.addEventListener("click", () => {
          document.querySelectorAll("[data-pm]").forEach((x) => x.classList.remove("selected"));
          b.classList.add("selected");
          method = b.dataset.pm;
        });
      });

      document.getElementById("checkoutFoot").innerHTML = `
        <button type="button" class="btn btn-outline btn-sm" id="payCancelBtn">Cancel</button>
        <button type="button" class="btn btn-danger-soft btn-sm" id="payFailBtn">Test Failed Payment</button>
        <button type="button" class="btn btn-primary btn-sm" id="payOkBtn">Proceed to Payment</button>
      `;
      openModal("checkoutModal");

      const runPay = async (outcome) => {
        try {
          const pr = await api("/api/user/payment", {
            method: "POST",
            body: JSON.stringify({ quoteId: q.quoteId, method, simulateOutcome: outcome }),
          });
          closeModal("checkoutModal");
          toast("Parking completed successfully. Receipt ready.", "success");
          showReceipt(pr.receipt, true);
          await loadAllData();
        } catch (err) {
          toast(err.message, "warning");
          if (outcome === "CANCELLED") closeModal("checkoutModal");
        }
      };

      document.getElementById("payOkBtn").addEventListener("click", () => runPay("SUCCESS"));
      document.getElementById("payFailBtn").addEventListener("click", () => runPay("FAILED"));
      document.getElementById("payCancelBtn").addEventListener("click", () => runPay("CANCELLED"));
    } catch (err) {
      toast(err.message, "error");
    }
  }

  function showReceipt(receipt, showSuccessHeader = false) {
    document.getElementById("ticketModalTitle").textContent = showSuccessHeader ? "Parking Completed Successfully" : "Digital Receipt";
    document.getElementById("ticketModalBody").innerHTML = ReceiptView.buildHtml(receipt);
    document.getElementById("ticketModalFoot").innerHTML = `
      <button type="button" class="btn btn-outline" data-close="ticketModal" id="rcpHomeBtn">Back to Home</button>
      <button type="button" class="btn btn-primary" onclick="window.print()">Download Receipt</button>
    `;
    document.getElementById("rcpHomeBtn")?.addEventListener("click", () => setActiveNav("home"));
    openModal("ticketModal");
  }

  /* ---------- 4. ACTIVITY (HISTORY | RECEIPTS) ---------- */
  function renderActivity() {
    const vehFilter = document.getElementById("actVehicleFilter");
    const prev = vehFilter.value;
    const vehs = currentUser.vehicles || [];
    vehFilter.innerHTML = `<option value="ALL">All vehicles</option>` + vehs.map((v) => `<option value="${esc(v.registrationNumber)}">${esc(v.registrationNumber)}</option>`).join("");
    if (prev && (prev === "ALL" || vehs.some((v) => v.registrationNumber === prev))) vehFilter.value = prev;

    const chosenVeh = vehFilter.value;
    const chosenDate = document.getElementById("actDateFilter").value;

    const filteredHist = historyRecords.filter((r) => {
      if (chosenVeh !== "ALL" && r.registrationNumber !== chosenVeh) return false;
      if (chosenDate && r.date !== chosenDate) return false;
      return true;
    });
    const histEl = document.getElementById("acttab-history");
    if (!filteredHist.length) {
      histEl.innerHTML = `<div class="card empty"><h4>No parking history yet</h4><p>Completed sessions will appear here automatically.</p></div>`;
    } else {
      histEl.innerHTML = `<div class="list-stack">${filteredHist.map((r) => `
        <div class="item-card">
          <div>
            <div class="item-title">${esc(r.registrationNumber)} · Space ${esc(r.slotId)}</div>
            <div class="item-meta">${esc(r.date)} · ${fmtDur(r.durationSeconds)} · ${esc(typeLabel(r.vehicleType))}</div>
          </div>
          <div class="item-right">
            <strong style="color:var(--heading);font-size:15px;">₹${Number(r.totalCharges).toFixed(0)}</strong>
            <span class="badge badge-green">Paid</span>
          </div>
        </div>
      `).join("")}</div>`;
    }

    const receipts = (dashData.recentReceipts?.receipts || []).filter((r) => {
      if (chosenVeh !== "ALL" && r.registrationNumber !== chosenVeh) return false;
      if (chosenDate && !(r.exitTime || "").startsWith(chosenDate)) return false;
      return true;
    });
    const rcpEl = document.getElementById("acttab-receipts");
    if (!receipts.length) {
      rcpEl.innerHTML = `<div class="card empty"><h4>No receipts yet</h4><p>Digital receipts are saved after each completed checkout.</p></div>`;
    } else {
      rcpEl.innerHTML = `<div class="list-stack">${receipts.map((r, i) => `
        <div class="item-card">
          <div>
            <div class="item-title">${esc(r.receiptId)} · ${esc(r.registrationNumber)}</div>
            <div class="item-meta">${esc(r.exitTime || "")} · ${esc(r.paymentMethod || "DEMO")} · Space ${esc(r.slotId)}</div>
          </div>
          <div class="item-right">
            <strong style="color:var(--heading);">₹${Number(r.totalCharges).toFixed(2)}</strong>
            <button type="button" class="btn btn-outline btn-sm" data-open-rcp="${i}">View Receipt</button>
          </div>
        </div>
      `).join("")}</div>`;
      rcpEl.querySelectorAll("[data-open-rcp]").forEach((b) => b.addEventListener("click", () => showReceipt(receipts[Number(b.dataset.openRcp)])));
    }
  }

  /* ---------- 5. PROFILE & VEHICLES ---------- */
  function renderProfile() {
    document.getElementById("profName").value = currentUser.fullName || "";
    document.getElementById("profEmail").value = currentUser.email || "";
    document.getElementById("profPhone").value = currentUser.phone || "";

    const vehs = currentUser.vehicles || [];
    const activeRegs = new Set((dashData.activeParking?.active || []).map((a) => a.registrationNumber));
    const resRegs = new Set((dashData.reservations?.reservations || []).filter((r) => r.status === "ACTIVE").map((r) => r.registrationNumber));
    const list = document.getElementById("profVehiclesList");

    if (!vehs.length) {
      list.innerHTML = `<div class="empty" style="padding:18px 6px;"><p style="margin-bottom:0;">No vehicles added yet.</p></div>`;
      return;
    }
    const defReg = getSelectedVehicle()?.registrationNumber;
    list.innerHTML = vehs.map((v) => {
      const busy = activeRegs.has(v.registrationNumber) || resRegs.has(v.registrationNumber);
      const isDef = v.registrationNumber === defReg;
      return `
        <div class="item-card" style="padding:13px 14px;">
          <div class="item-main">
            <span class="cat-icon">${ICONS[v.vehicleType] || ICONS.CAR}</span>
            <div>
              <div class="item-title">${esc(v.registrationNumber)} ${isDef ? `<span class="badge badge-blue">Default</span>` : ""}</div>
              <div class="item-meta">${esc(typeLabel(v.vehicleType))}${v.nickname ? " · " + esc(v.nickname) : ""}</div>
            </div>
          </div>
          <div class="item-right">
            ${!isDef ? `<button type="button" class="btn btn-outline btn-sm" data-def-veh="${esc(v.registrationNumber)}">Set Default</button>` : ""}
            <button type="button" class="btn btn-outline btn-sm" data-edit-veh="${esc(v.id)}">Edit</button>
            <button type="button" class="btn btn-danger-soft btn-sm" data-del-veh="${esc(v.id)}" data-del-reg="${esc(v.registrationNumber)}" ${busy ? "disabled title='Active session or reservation'" : ""}>Remove</button>
          </div>
        </div>
      `;
    }).join("");

    list.querySelectorAll("[data-def-veh]").forEach((b) => b.addEventListener("click", () => {
      selectedVehReg = b.dataset.defVeh;
      localStorage.setItem("ps_default_veh", selectedVehReg);
      toast(`${selectedVehReg} set as your default vehicle.`, "success");
      renderProfile();
    }));
    list.querySelectorAll("[data-edit-veh]").forEach((b) => b.addEventListener("click", () => {
      const v = vehs.find((x) => x.id === b.dataset.editVeh);
      if (v) openVehicleModal(v, false);
    }));
    list.querySelectorAll("[data-del-veh]").forEach((b) => b.addEventListener("click", () => {
      askConfirm("Remove Vehicle", `Remove ${b.dataset.delReg} from your saved vehicles?`, "Remove", async () => {
        try {
          await api(`/api/user/vehicles/${encodeURIComponent(b.dataset.delVeh)}`, { method: "DELETE" });
          if (selectedVehReg === b.dataset.delReg) {
            selectedVehReg = "";
            localStorage.removeItem("ps_default_veh");
          }
          toast("Vehicle removed.", "success");
          await loadAllData();
        } catch (err) { toast(err.message, "error"); }
      });
    }));
  }

  function openVehicleModal(veh = null, selectAfter = false) {
    editingVehId = veh ? veh.id : null;
    document.getElementById("vehModalTitle").textContent = veh ? "Edit Vehicle" : "Add Vehicle";
    document.getElementById("vehRegField").style.display = veh ? "none" : "flex";
    document.getElementById("vmReg").required = !veh;
    document.getElementById("vmReg").value = veh ? veh.registrationNumber : "";
    document.getElementById("vmType").value = veh ? veh.vehicleType : "CAR";
    document.getElementById("vmNick").value = veh ? (veh.nickname || "") : "";
    document.getElementById("vmSubmitBtn").textContent = veh ? "Save Changes" : "Add Vehicle";
    document.getElementById("vehModalForm").dataset.selectAfter = selectAfter ? "1" : "0";
    openModal("vehicleModal");
  }

  /* ---------- Live Duration / Countdown Ticker ---------- */
  function startLiveTicker() {
    if (liveTickTimer) clearInterval(liveTickTimer);
    liveTickTimer = setInterval(() => {
      const nowSec = Math.floor(Date.now() / 1000);
      document.querySelectorAll("[data-entry]").forEach((el) => {
        const entry = Number(el.dataset.entry || 0);
        if (entry > 0) el.textContent = fmtDur(nowSec - entry);
      });
      document.querySelectorAll("[data-expires]").forEach((el) => {
        const exp = Number(el.dataset.expires || 0);
        if (exp > 0) el.textContent = `Expires in ${fmtCountdown(exp)}`;
      });
    }, 1000);
  }

  window._psNav = setActiveNav;

  /* ---------- Bootstrap ---------- */
  document.addEventListener("DOMContentLoaded", async () => {
    const savedTheme = localStorage.getItem("ps_user_theme") || "light";
    document.documentElement.setAttribute("data-theme", savedTheme);

    const toggleTheme = () => {
      const next = document.documentElement.getAttribute("data-theme") === "dark" ? "light" : "dark";
      document.documentElement.setAttribute("data-theme", next);
      localStorage.setItem("ps_user_theme", next);
    };
    document.getElementById("themeBtn")?.addEventListener("click", toggleTheme);
    document.getElementById("profThemeToggle")?.addEventListener("click", toggleTheme);
    document.getElementById("sbCollapseBtn")?.addEventListener("click", () => {
      document.getElementById("sidebar").classList.toggle("collapsed");
    });

    // Global modal close handlers
    document.querySelectorAll("[data-close]").forEach((b) => {
      b.addEventListener("click", () => closeModal(b.dataset.close));
    });
    document.getElementById("confirmOkBtn")?.addEventListener("click", async () => {
      closeModal("confirmModal");
      if (confirmFn) {
        const fn = confirmFn;
        confirmFn = null;
        await fn();
      }
    });

    // Primary nav clicks
    document.querySelectorAll("[data-nav]").forEach((b) => {
      b.addEventListener("click", () => setActiveNav(b.dataset.nav));
    });
    document.querySelectorAll("[data-jump]").forEach((b) => {
      b.addEventListener("click", () => {
        const [nav, sub] = b.dataset.jump.split(":");
        setActiveNav(nav, sub);
      });
    });

    // Tabs
    document.querySelectorAll("[data-mptab]").forEach((b) => b.addEventListener("click", () => activateTab("mptab", b.dataset.mptab)));
    document.querySelectorAll("[data-acttab]").forEach((b) => b.addEventListener("click", () => activateTab("acttab", b.dataset.acttab)));

    // Quick add vehicle buttons
    document.getElementById("qaAddVeh")?.addEventListener("click", () => openVehicleModal(null, true));
    document.getElementById("profAddVehBtn")?.addEventListener("click", () => openVehicleModal(null, false));

    // Add / Edit vehicle form
    document.getElementById("vehModalForm")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const selectAfter = e.target.dataset.selectAfter === "1";
      try {
        if (editingVehId) {
          await api(`/api/user/vehicles/${encodeURIComponent(editingVehId)}`, {
            method: "PUT",
            body: JSON.stringify({
              vehicleType: document.getElementById("vmType").value,
              nickname: document.getElementById("vmNick").value.trim(),
            }),
          });
          toast("Vehicle updated.", "success");
        } else {
          const res = await api("/api/user/vehicles", {
            method: "POST",
            body: JSON.stringify({
              registrationNumber: document.getElementById("vmReg").value.trim(),
              vehicleType: document.getElementById("vmType").value,
              nickname: document.getElementById("vmNick").value.trim(),
            }),
          });
          if (selectAfter || !selectedVehReg) {
            selectedVehReg = res.vehicle.registrationNumber;
            localStorage.setItem("ps_default_veh", selectedVehReg);
          }
          toast("Vehicle added successfully.", "success");
        }
        closeModal("vehicleModal");
        await loadAllData();
      } catch (err) { toast(err.message, "error"); }
    });

    // Booking option toggle
    document.querySelectorAll("[data-mode]").forEach((b) => {
      b.addEventListener("click", () => {
        bookingMode = b.dataset.mode;
        renderFindParking();
      });
    });

    // Hold duration buttons
    document.querySelectorAll("[data-dur]").forEach((b) => {
      b.addEventListener("click", () => {
        document.querySelectorAll("[data-dur]").forEach((x) => x.classList.remove("selected"));
        b.classList.add("selected");
        reserveMinutes = Number(b.dataset.dur);
        document.getElementById("customDurInput").value = "";
        renderBookingSummary();
      });
    });
    document.getElementById("customDurInput")?.addEventListener("input", (e) => {
      const val = parseInt(e.target.value, 10);
      if (val >= 5 && val <= 1440) {
        document.querySelectorAll("[data-dur]").forEach((x) => x.classList.remove("selected"));
        reserveMinutes = val;
        renderBookingSummary();
      }
    });

    // Map toolbar controls
    document.querySelectorAll("[data-mapview]").forEach((b) => {
      b.addEventListener("click", () => {
        mapView = b.dataset.mapview;
        localStorage.setItem("ps_map_view", mapView);
        renderFindParking();
      });
    });
    document.getElementById("findBestBtn")?.addEventListener("click", recommendBestSpace);
    document.getElementById("locateBtn")?.addEventListener("click", () => {
      const mine = (slotsData?.slots || []).find((s) => s.isMine);
      if (mine) toast(`Your vehicle is at Space ${mine.id} (Zone ${mine.zone}).`, "info");
      else toast("No active vehicle parked right now.", "info");
    });
    document.getElementById("mapZoomIn")?.addEventListener("click", () => { mapZoom = Math.min(1.25, mapZoom + 0.1); renderFindMap(); });
    document.getElementById("mapZoomOut")?.addEventListener("click", () => { mapZoom = Math.max(0.75, mapZoom - 0.1); renderFindMap(); });
    document.getElementById("mapFullBtn")?.addEventListener("click", () => {
      const card = document.getElementById("findMapCard");
      if (!document.fullscreenElement) card?.requestFullscreen?.();
      else document.exitFullscreen?.();
    });

    // Activity filters
    document.getElementById("actVehicleFilter")?.addEventListener("change", renderActivity);
    document.getElementById("actDateFilter")?.addEventListener("change", renderActivity);
    document.getElementById("actClearFilters")?.addEventListener("click", () => {
      document.getElementById("actVehicleFilter").value = "ALL";
      document.getElementById("actDateFilter").value = "";
      renderActivity();
    });

    // Profile form & logout
    document.getElementById("profileForm")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      try {
        await api("/api/user/profile", {
          method: "PUT",
          body: JSON.stringify({
            fullName: document.getElementById("profName").value.trim(),
            phone: document.getElementById("profPhone").value.trim(),
          }),
        });
        toast("Profile updated.", "success");
        await loadAllData();
      } catch (err) { toast(err.message, "error"); }
    });
    document.getElementById("logoutBtn")?.addEventListener("click", async () => {
      await fetch("/api/auth/logout", { method: "POST", credentials: "same-origin" });
      sessionStorage.removeItem("ps_csrf");
      window.location.href = "/login";
    });

    // Auth guard + initial load
    try {
      const me = await api("/api/auth/me");
      csrfToken = me.session.csrfToken || "";
      sessionStorage.setItem("ps_csrf", csrfToken);
      await loadAllData();
      startLiveTicker();
    } catch (_) {
      return;
    }

    // Sync initial page from URL
    const pathKey = window.location.pathname.replace(/^\/user\/?/, "") || "dashboard";
    const routeMap = {
      dashboard: ["home", null],
      parking: ["find", null],
      find: ["find", null],
      map: ["find", null],
      vehicles: ["profile", null],
      reservations: ["myparking", "reservations"],
      active: ["myparking", "active"],
      checkout: ["myparking", "active"],
      myparking: ["myparking", "active"],
      history: ["activity", "history"],
      receipts: ["activity", "receipts"],
      activity: ["activity", "history"],
      profile: ["profile", null],
    };
    const [target, sub] = routeMap[pathKey] || ["home", null];
    setActiveNav(target, sub);

    setInterval(() => {
      if (!document.hidden) loadAllData().catch(() => {});
    }, 15000);
  });
})();
