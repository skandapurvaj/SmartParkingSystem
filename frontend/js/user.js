/* Park-Smart 2.0 Customer Portal Controller */
(() => {
  let csrfToken = sessionStorage.getItem("ps_csrf") || "";
  let currentUser = null;
  let currentPage = "overview";
  let map3D = null;
  let selectedPayMethod = "DEMO_UPI";

  function esc(s) {
    return String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }

  function fmtDur(sec) {
    sec = Math.max(0, Math.floor(sec || 0));
    const h = Math.floor(sec / 3600);
    const m = Math.floor((sec % 3600) / 60);
    const s = sec % 60;
    return h > 0 ? `${h}h ${m}m` : (m > 0 ? `${m}m ${s}s` : `${s}s`);
  }

  function toast(msg, type = "info") {
    const c = document.getElementById("toastContainer");
    const t = document.createElement("div");
    t.className = `toast ${type}`;
    t.textContent = msg;
    c.appendChild(t);
    setTimeout(() => t.remove(), 3800);
  }

  async function api(path, opts = {}) {
    const headers = { "Content-Type": "application/json", ...(opts.headers || {}) };
    if (opts.method && opts.method !== "GET" && csrfToken) {
      headers["X-CSRF-Token"] = csrfToken;
    }
    const res = await fetch(path, { ...opts, headers });
    const data = await res.json().catch(() => ({}));
    if (res.status === 401) {
      window.location.href = "/login";
      throw new Error("Please sign in.");
    }
    if (!res.ok) {
      const err = new Error(data.error || `HTTP ${res.status}`);
      err.data = data;
      err.status = res.status;
      throw err;
    }
    return data;
  }

  window.uNavigate = async (page) => {
    currentPage = page;
    document.querySelectorAll(".nav-item[data-page]").forEach(b => b.classList.toggle("active", b.dataset.page === page));
    document.querySelectorAll(".page-view").forEach(v => v.classList.toggle("active", v.id === `page-${page}`));
    const labels = {
      overview: "Overview", find: "Find Parking", map: "3D Parking Map", vehicles: "My Vehicles",
      reservations: "My Reservations", active: "Active Parking", history: "Parking History",
      receipts: "Payments & Receipts", profile: "Profile"
    };
    document.getElementById("uPageTitle").textContent = labels[page] || "Customer Portal";
    history.replaceState({}, "", `/user/${page === "overview" ? "dashboard" : page}`);
    await refreshPage();
  };

  async function refreshPage() {
    try {
      const dash = await api("/api/user/dashboard");
      currentUser = dash.user;
      document.getElementById("uWelcome").textContent = `Welcome, ${currentUser.fullName}`;
      document.getElementById("uSidebarEmail").textContent = currentUser.email;
      document.getElementById("uActiveBadge").textContent = dash.activeParking.count || 0;

      if (currentPage === "overview") renderOverview(dash);
      if (currentPage === "find") await loadFindParking(dash);
      if (currentPage === "map") await loadUserMap3D();
      if (currentPage === "vehicles") renderVehicles();
      if (currentPage === "reservations") renderReservations(dash.reservations);
      if (currentPage === "active") renderActiveAndQueue(dash.activeParking, dash.queueStatus);
      if (currentPage === "history") await loadHistory();
      if (currentPage === "receipts") renderReceipts(dash.recentReceipts);
      if (currentPage === "profile") renderProfile();
    } catch (e) {
      if (e.message !== "Please sign in.") toast(e.message, "error");
    }
  }

  function renderOverview(dash) {
    const avail = dash.availability;
    document.getElementById("uKpiAvail").textContent = avail.availableSlots;
    document.getElementById("uKpiTotalMeta").textContent = `Out of ${avail.totalSlots} total slots`;
    const active = dash.activeParking.active || [];
    document.getElementById("uKpiActive").textContent = active.length;
    document.getElementById("uKpiSlotMeta").textContent = active.length ? `Slot ${active[0].parkingSlotId}` : "No active slot";
    const waiting = dash.queueStatus.waiting || [];
    document.getElementById("uKpiQueue").textContent = waiting.length ? `#${waiting[0].position}` : "--";
    document.getElementById("uKpiQueueMeta").textContent = waiting.length ? `${waiting[0].queueType}` : "Not waiting";
    const activeRes = (dash.reservations.reservations || []).filter(r => r.status === "ACTIVE");
    document.getElementById("uKpiRes").textContent = activeRes.length;

    const sessEl = document.getElementById("uOverviewSession");
    if (!active.length) {
      sessEl.innerHTML = `<div class="empty-state"><div class="empty-state-icon">🚗</div><h4>No Active Parking Session</h4><p>Find and reserve a compatible parking bay in seconds.</p><button class="btn btn-primary" style="margin-top:12px;" onclick="uNavigate('find')">Find Parking →</button></div>`;
    } else {
      const a = active[0];
      sessEl.innerHTML = `
        <div class="receipt-sheet">
          <div class="receipt-row"><span>Vehicle</span><strong class="mono">${esc(a.registrationNumber)}</strong></div>
          <div class="receipt-row"><span>Assigned Slot</span><strong class="mono">${esc(a.parkingSlotId)}</strong></div>
          <div class="receipt-row"><span>Parked Duration</span><strong>${fmtDur(a.currentDurationSeconds)}</strong></div>
          <div class="receipt-row"><span>Estimated Fee</span><strong>₹${Number(a.estimatedCharges || 0).toFixed(0)} (₹${a.hourlyRate}/hr)</strong></div>
          <div style="margin-top:14px;display:flex;gap:10px;flex-wrap:wrap;">
            <button class="btn btn-danger btn-sm" data-checkout="${esc(a.registrationNumber)}">Request Exit & Pay</button>
            <button class="btn btn-outline btn-sm" onclick="uNavigate('map')">View on 3D Map</button>
          </div>
        </div>
      `;
      sessEl.querySelector("[data-checkout]").addEventListener("click", (e) => openCheckout(e.target.dataset.checkout));
    }

    document.getElementById("uOverviewCategories").innerHTML = (avail.categories || []).map(c => `
      <div style="padding:12px;border:1px solid var(--border);border-radius:10px;background:var(--bg-subtle);display:flex;justify-content:space-between;align-items:center;">
        <div><strong>${esc(c.label)}</strong><div style="font-size:11.5px;color:var(--text-muted);">${c.occupied} occupied · ${c.reserved} reserved</div></div>
        <span class="badge ${c.available > 0 ? "badge-green" : "badge-red"}">${c.available} Free</span>
      </div>
    `).join("");
  }

  async function loadFindParking(dash) {
    const sel = document.getElementById("uFindVehicle");
    const prevVal = sel.value;
    const vehs = currentUser.vehicles || [];
    if (!vehs.length) {
      sel.innerHTML = `<option value="">— No vehicles added yet —</option>`;
    } else {
      sel.innerHTML = vehs.map(v => `<option value="${esc(v.registrationNumber)}" data-vtype="${esc(v.vehicleType)}">${esc(v.registrationNumber)} (${esc(v.vehicleType)})</option>`).join("");
      if (prevVal && vehs.some(v => v.registrationNumber === prevVal)) sel.value = prevVal;
    }
    const chosenVeh = vehs.find(v => v.registrationNumber === sel.value);
    const catMap = { CAR: "STANDARD_CAR", BIKE: "BIKE", EV: "EV_CHARGING", ACCESSIBLE_CAR: "ACCESSIBLE_CAR" };
    const neededCat = chosenVeh ? catMap[chosenVeh.vehicleType] : null;

    const slotsRes = await api("/api/user/slots");
    const availSlots = (slotsRes.slots || []).filter(s => !s.occupied && !s.reserved && (!neededCat || s.category === neededCat));
    const body = document.getElementById("uCompatSlotsBody");
    if (!availSlots.length) {
      body.innerHTML = `<tr><td colspan="6" style="text-align:center;color:var(--text-muted);padding:24px;">No compatible slots currently free${neededCat ? " for " + esc(neededCat) : ""}. Click "Check In / Park Now" to join the waiting queue!</td></tr>`;
      return;
    }
    body.innerHTML = availSlots.slice(0, 20).map(s => `
      <tr>
        <td class="mono"><strong>${esc(s.id)}</strong></td>
        <td>${esc(s.categoryLabel)}</td>
        <td>${s.distanceFromEntrance}m</td>
        <td class="mono">₹${s.hourlyRate}/hr</td>
        <td><span class="badge badge-green">AVAILABLE</span></td>
        <td><button class="btn btn-soft-primary btn-sm" data-res-slot="${esc(s.id)}">Reserve</button></td>
      </tr>
    `).join("");
    body.querySelectorAll("[data-res-slot]").forEach(btn => {
      btn.addEventListener("click", () => reserveSelected(btn.dataset.resSlot));
    });
  }

  async function reserveSelected(slotId = "") {
    const reg = document.getElementById("uFindVehicle").value;
    if (!reg) { toast("Please add a vehicle under My Vehicles first.", "warning"); return; }
    try {
      const res = await api("/api/user/reservations", {
        method: "POST",
        body: JSON.stringify({
          registrationNumber: reg,
          durationMinutes: parseInt(document.getElementById("uFindDuration").value, 10) || 30,
          slotId,
        }),
      });
      toast(res.message, "success");
      document.getElementById("uFindResult").innerHTML = `<div class="result-banner success"><strong>✓ Reservation Confirmed!</strong> Ref: <strong class="mono">${esc(res.reservation.id)}</strong> · Slot <strong class="mono">${esc(res.reservation.slotId)}</strong> held until ${esc(res.reservation.expiresAtFormatted)}. Check in when you arrive!</div>`;
      await refreshPage();
    } catch (e) {
      toast(e.message, "error");
      document.getElementById("uFindResult").innerHTML = `<div class="result-banner danger">${esc(e.message)}</div>`;
    }
  }

  async function loadUserMap3D() {
    const data = await api("/api/user/slots");
    if (!map3D) {
      map3D = ParkMap3D.create(document.getElementById("uMap3DContainer"), {
        onSelectSlot(slot) {
          const info = document.getElementById("uMapSlotInfo");
          info.style.display = "block";
          info.innerHTML = `
            <strong>Slot ${esc(slot.id)}</strong> — ${esc(slot.categoryLabel)} (${slot.distanceFromEntrance}m from entrance, ₹${slot.hourlyRate}/hr) ·
            <span class="badge ${slot.isMine ? "badge-blue" : slot.status === "AVAILABLE" ? "badge-green" : slot.status === "OCCUPIED" ? "badge-red" : "badge-amber"}">${slot.isMine ? "YOUR SLOT" : esc(slot.status)}</span>
            ${slot.isMine && slot.assignedVehicle ? ` · Vehicle: <strong class="mono">${esc(slot.assignedVehicle)}</strong>` : ""}
          `;
        },
      });
    }
    map3D.updateSlots(data.slots || []);
  }

  function renderVehicles() {
    const vehs = currentUser.vehicles || [];
    const body = document.getElementById("uVehiclesBody");
    if (!vehs.length) {
      body.innerHTML = `<tr><td colspan="5" style="text-align:center;color:var(--text-muted);padding:24px;">No vehicles added yet.</td></tr>`;
      return;
    }
    body.innerHTML = vehs.map(v => `
      <tr>
        <td class="mono"><strong>${esc(v.registrationNumber)}</strong></td>
        <td>${esc(v.vehicleType)}</td>
        <td>${esc(v.nickname || "-")}</td>
        <td>
          ${v.accessibleVerified ? `<span class="badge badge-purple">Accessible Verified</span>` : (v.accessibleRequested ? `<span class="badge badge-amber">Pending Staff Verify</span>` : `<span class="badge badge-muted">Standard</span>`)}
          ${v.emergencyVerified ? `<span class="badge badge-red">Emergency Verified</span>` : ""}
        </td>
        <td style="display:flex;gap:6px;">
          <button class="btn btn-outline btn-sm" data-edit-veh="${esc(v.id)}" data-nick="${esc(v.nickname || "")}" data-vtype="${esc(v.vehicleType)}">Edit</button>
          <button class="btn btn-soft-danger btn-sm" data-del-veh="${esc(v.id)}">Remove</button>
        </td>
      </tr>
    `).join("");
    body.querySelectorAll("[data-edit-veh]").forEach(btn => {
      btn.addEventListener("click", async () => {
        const nick = prompt("Update vehicle nickname:", btn.dataset.nick || "");
        if (nick === null) return;
        try {
          const r = await api(`/api/user/vehicles/${btn.dataset.editVeh}`, {
            method: "PUT",
            body: JSON.stringify({ nickname: nick.trim(), vehicleType: btn.dataset.vtype }),
          });
          toast(r.message, "success");
          await refreshPage();
        } catch (e) { toast(e.message, "error"); }
      });
    });
    body.querySelectorAll("[data-del-veh]").forEach(btn => {
      btn.addEventListener("click", async () => {
        try {
          const r = await api(`/api/user/vehicles/${btn.dataset.delVeh}`, { method: "DELETE" });
          toast(r.message, "success");
          await refreshPage();
        } catch (e) { toast(e.message, "error"); }
      });
    });
  }

  function renderReservations(resData) {
    const items = resData.reservations || [];
    const body = document.getElementById("uResBody");
    if (!items.length) {
      body.innerHTML = `<tr><td colspan="7" style="text-align:center;color:var(--text-muted);padding:24px;">No reservations yet.</td></tr>`;
      return;
    }
    body.innerHTML = items.map(r => `
      <tr>
        <td class="mono"><strong>${esc(r.id)}</strong></td>
        <td class="mono">${esc(r.registrationNumber)}</td>
        <td class="mono">${esc(r.slotId)}</td>
        <td>${esc(r.slotCategory)}</td>
        <td class="mono" style="font-size:11.5px;">${esc(r.expiresAtFormatted)}</td>
        <td><span class="badge ${r.status === "ACTIVE" ? "badge-green" : "badge-muted"}">${esc(r.status)}</span></td>
        <td style="display:flex;gap:6px;">
          ${r.status === "ACTIVE" ? `<button class="btn btn-success btn-sm" data-checkin="${esc(r.registrationNumber)}" data-ref="${esc(r.id)}">Check In</button><button class="btn btn-soft-danger btn-sm" data-cancel-res="${esc(r.id)}">Cancel</button>` : "-"}
        </td>
      </tr>
    `).join("");
    body.querySelectorAll("[data-checkin]").forEach(btn => {
      btn.addEventListener("click", async () => {
        try {
          const r = await api("/api/user/parking/request", { method: "POST", body: JSON.stringify({ registrationNumber: btn.dataset.checkin, reservationRef: btn.dataset.ref }) });
          toast(r.message, "success");
          await uNavigate("active");
        } catch (e) { toast(e.message, "error"); }
      });
    });
    body.querySelectorAll("[data-cancel-res]").forEach(btn => {
      btn.addEventListener("click", async () => {
        try {
          const r = await api(`/api/user/reservations/${btn.dataset.cancelRes}`, { method: "DELETE" });
          toast(r.message, "success");
          await refreshPage();
        } catch (e) { toast(e.message, "error"); }
      });
    });
  }

  function renderActiveAndQueue(activeData, queueData) {
    const active = activeData.active || [];
    const actEl = document.getElementById("uActiveList");
    if (!active.length) {
      actEl.innerHTML = `<div class="empty-state"><div class="empty-state-icon">✓</div><h4>No Active Parked Vehicle</h4><p>Visit Find Parking to reserve or park a vehicle.</p></div>`;
    } else {
      actEl.innerHTML = active.map(a => `
        <div class="receipt-sheet" style="margin-bottom:12px;">
          <div class="receipt-row"><span>Vehicle</span><strong class="mono">${esc(a.registrationNumber)} (${esc(a.vehicleType)})</strong></div>
          <div class="receipt-row"><span>Slot</span><strong class="mono">${esc(a.parkingSlotId)}</strong></div>
          <div class="receipt-row"><span>Entry Time</span><span class="mono">${esc(a.entryTimeFormatted)}</span></div>
          <div class="receipt-row"><span>Duration</span><strong>${fmtDur(a.currentDurationSeconds)}</strong></div>
          <div class="receipt-row"><span>Estimated Fee</span><strong>₹${Number(a.estimatedCharges || 0).toFixed(0)} (${a.billedHoursEstimate} hr × ₹${a.hourlyRate}/hr)</strong></div>
          <div style="margin-top:12px;"><button class="btn btn-danger btn-sm" data-co="${esc(a.registrationNumber)}">Request Exit & Pay</button></div>
        </div>
      `).join("");
      actEl.querySelectorAll("[data-co]").forEach(b => b.addEventListener("click", () => openCheckout(b.dataset.co)));
    }

    const q = queueData.waiting || [];
    const qEl = document.getElementById("uQueueList");
    if (!q.length) {
      qEl.innerHTML = `<div style="color:var(--text-muted);font-size:13px;">You have no vehicles waiting in any queue.</div>`;
    } else {
      qEl.innerHTML = q.map(w => `
        <div class="activity-item" style="justify-content:space-between;align-items:center;">
          <div>
            <strong class="mono">${esc(w.registrationNumber)}</strong> ·
            <span class="badge badge-amber">Position #${w.position}</span> ·
            <span class="badge badge-blue">${esc(w.queueType)}</span>
            <div class="activity-time">Waited: ${fmtDur(w.waitingSeconds)} · Est. wait: ~${fmtDur(w.estimatedWaitSeconds)} (${esc(w.estimateNote)})</div>
          </div>
          <button class="btn btn-soft-danger btn-sm" data-cq="${esc(w.registrationNumber)}">Cancel Wait</button>
        </div>
      `).join("");
      qEl.querySelectorAll("[data-cq]").forEach(b => b.addEventListener("click", async () => {
        try {
          const r = await api(`/api/user/queue/${b.dataset.cq}`, { method: "DELETE" });
          toast(r.message, "success");
          await refreshPage();
        } catch (e) { toast(e.message, "error"); }
      }));
    }
  }

  async function openCheckout(reg) {
    try {
      const res = await api("/api/user/checkout", { method: "POST", body: JSON.stringify({ registrationNumber: reg }) });
      const q = res.quote;
      selectedPayMethod = "DEMO_UPI";
      document.getElementById("checkoutModalBody").innerHTML = `
        <div class="receipt-sheet">
          <div class="receipt-row"><span>Quote ID</span><strong class="mono">${esc(q.quoteId)}</strong></div>
          <div class="receipt-row"><span>Vehicle / Slot</span><strong class="mono">${esc(q.registrationNumber)} · ${esc(q.slotId)}</strong></div>
          <div class="receipt-row"><span>Parked Duration</span><strong>${fmtDur(q.durationSeconds)}</strong></div>
          <div class="receipt-row"><span>Wait Time (Free)</span><span>${fmtDur(q.waitSeconds)}</span></div>
          <div class="receipt-row total"><span>Amount Payable</span><span>₹${Number(q.totalAmount).toFixed(2)}</span></div>
        </div>
        <div style="font-size:12px;font-weight:700;margin-top:14px;">Select Simulated Payment Method</div>
        <div class="pay-methods">
          <button type="button" class="pay-method selected" data-pm="DEMO_UPI">Demo UPI</button>
          <button type="button" class="pay-method" data-pm="DEMO_CARD">Demo Card</button>
          <button type="button" class="pay-method" data-pm="DEMO_CASH">Demo Cash</button>
        </div>
        <p style="font-size:11.5px;color:var(--text-muted);margin:0;">${esc(res.disclaimer)} Quote expires at ${esc(q.expiresAtFormatted)}.</p>
      `;
      document.querySelectorAll("[data-pm]").forEach(b => b.addEventListener("click", () => {
        document.querySelectorAll("[data-pm]").forEach(x => x.classList.remove("selected"));
        b.classList.add("selected");
        selectedPayMethod = b.dataset.pm;
      }));

      document.getElementById("checkoutModalFooter").innerHTML = `
        <button class="btn btn-outline btn-sm" id="payCancelBtn">Cancel Payment</button>
        <button class="btn btn-soft-danger btn-sm" id="payFailBtn">Simulate Failure</button>
        <button class="btn btn-success btn-sm" id="paySuccessBtn">Confirm & Pay ₹${Number(q.totalAmount).toFixed(0)}</button>
      `;
      document.getElementById("checkoutModal").classList.add("open");

      const submitPay = async (outcome) => {
        try {
          const pr = await api("/api/user/payment", {
            method: "POST",
            body: JSON.stringify({ quoteId: q.quoteId, method: selectedPayMethod, simulateOutcome: outcome }),
          });
          document.getElementById("checkoutModal").classList.remove("open");
          toast(pr.message, "success");
          document.getElementById("receiptModalBody").innerHTML = ReceiptView.buildHtml(pr.receipt);
          document.getElementById("receiptModal").classList.add("open");
          await refreshPage();
        } catch (err) {
          toast(err.message, "warning");
          if (outcome === "CANCELLED") document.getElementById("checkoutModal").classList.remove("open");
        }
      };

      document.getElementById("paySuccessBtn").addEventListener("click", () => submitPay("SUCCESS"));
      document.getElementById("payFailBtn").addEventListener("click", () => submitPay("FAILED"));
      document.getElementById("payCancelBtn").addEventListener("click", () => submitPay("CANCELLED"));
    } catch (e) {
      toast(e.message, "error");
    }
  }

  async function loadHistory() {
    const sortBy = document.getElementById("uHistSortBy")?.value || "entryTime";
    const order = document.getElementById("uHistOrder")?.value || "desc";
    const data = await api(`/api/user/history?sortBy=${encodeURIComponent(sortBy)}&order=${encodeURIComponent(order)}`);
    const body = document.getElementById("uHistoryBody");
    const recs = data.records || [];
    if (!recs.length) {
      body.innerHTML = `<tr><td colspan="7" style="text-align:center;color:var(--text-muted);padding:24px;">No completed parking sessions yet.</td></tr>`;
      return;
    }
    body.innerHTML = recs.map(r => `
      <tr>
        <td class="mono">${esc(r.recordId)}</td>
        <td class="mono">${esc(r.registrationNumber)}</td>
        <td class="mono">${esc(r.slotId)}</td>
        <td class="mono" style="font-size:11.5px;">${esc(r.entryTimeFormatted)}</td>
        <td class="mono" style="font-size:11.5px;">${esc(r.exitTimeFormatted)}</td>
        <td>${fmtDur(r.durationSeconds)}</td>
        <td class="mono"><strong>₹${Number(r.totalCharges).toFixed(0)}</strong></td>
      </tr>
    `).join("");
  }

  function renderReceipts(data) {
    const el = document.getElementById("uReceiptsList");
    const recs = data.receipts || [];
    if (!recs.length) {
      el.innerHTML = `<div class="empty-state"><div class="empty-state-icon">🧾</div><h4>No Digital Receipts Yet</h4><p>Receipts with QR verification codes appear here after simulated checkout.</p></div>`;
      return;
    }
    el.innerHTML = `<div class="table-wrap"><table><thead><tr><th>Receipt ID</th><th>Txn Ref</th><th>Vehicle</th><th>Amount</th><th>Method</th><th>Action</th></tr></thead><tbody>
      ${recs.map((r, i) => `<tr>
        <td class="mono"><strong>${esc(r.receiptId)}</strong></td>
        <td class="mono">${esc(r.transactionRef)}</td>
        <td class="mono">${esc(r.registrationNumber)}</td>
        <td class="mono"><strong>₹${Number(r.totalCharges).toFixed(2)}</strong></td>
        <td><span class="badge badge-green">${esc(r.paymentMethod)}</span></td>
        <td><button class="btn btn-outline btn-sm" data-view-rcp="${i}">View QR Receipt</button></td>
      </tr>`).join("")}
    </tbody></table></div>`;
    el.querySelectorAll("[data-view-rcp]").forEach(b => b.addEventListener("click", () => {
      document.getElementById("receiptModalBody").innerHTML = ReceiptView.buildHtml(recs[parseInt(b.dataset.viewRcp, 10)]);
      document.getElementById("receiptModal").classList.add("open");
    }));
  }

  function renderProfile() {
    document.getElementById("uProfEmail").value = currentUser.email;
    document.getElementById("uProfRole").value = currentUser.role;
    document.getElementById("uProfName").value = currentUser.fullName;
    document.getElementById("uProfPhone").value = currentUser.phone || "";
  }

  document.addEventListener("DOMContentLoaded", async () => {
    // Verify session & get fresh CSRF token
    try {
      const me = await api("/api/auth/me");
      csrfToken = me.session.csrfToken || "";
      sessionStorage.setItem("ps_csrf", csrfToken);
      currentUser = me.user;
    } catch (_) {
      return;
    }

    document.querySelectorAll(".nav-item[data-page]").forEach(b => b.addEventListener("click", () => uNavigate(b.dataset.page)));
    document.getElementById("sidebarToggleBtn").addEventListener("click", () => {
      const sb = document.getElementById("sidebar");
      if (window.innerWidth <= 860) sb.classList.toggle("mobile-open");
      else sb.classList.toggle("collapsed");
    });
    document.getElementById("themeToggleBtn").addEventListener("click", () => {
      const next = document.documentElement.getAttribute("data-theme") === "dark" ? "light" : "dark";
      document.documentElement.setAttribute("data-theme", next);
    });
    document.getElementById("uLogoutBtn").addEventListener("click", async () => {
      await fetch("/api/auth/logout", { method: "POST" });
      sessionStorage.removeItem("ps_csrf");
      window.location.href = "/login";
    });
    document.getElementById("uReserveBtn").addEventListener("click", () => reserveSelected(""));
    document.getElementById("uFindVehicle").addEventListener("change", () => refreshPage());
    document.getElementById("uHistSortBy")?.addEventListener("change", () => loadHistory());
    document.getElementById("uHistOrder")?.addEventListener("change", () => loadHistory());
    document.getElementById("uParkNowBtn").addEventListener("click", async () => {
      const reg = document.getElementById("uFindVehicle").value;
      if (!reg) { toast("Please add a vehicle first.", "warning"); return; }
      try {
        const res = await api("/api/user/parking/request", { method: "POST", body: JSON.stringify({ registrationNumber: reg }) });
        toast(res.message, res.outcome === "PARKED" ? "success" : "warning");
        document.getElementById("uFindResult").innerHTML = `<div class="result-banner ${res.outcome === "PARKED" ? "success" : "warning"}">${esc(res.message)}</div>`;
        await refreshPage();
      } catch (e) { toast(e.message, "error"); }
    });
    document.getElementById("uAddVehicleForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      try {
        const res = await api("/api/user/vehicles", {
          method: "POST",
          body: JSON.stringify({
            registrationNumber: document.getElementById("uVehReg").value.trim(),
            vehicleType: document.getElementById("uVehType").value,
            nickname: document.getElementById("uVehNick").value.trim(),
          }),
        });
        toast(res.message, "success");
        document.getElementById("uAddVehicleForm").reset();
        await refreshPage();
      } catch (err) { toast(err.message, "error"); }
    });
    document.getElementById("uProfileForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      try {
        const res = await api("/api/user/profile", {
          method: "PUT",
          body: JSON.stringify({
            fullName: document.getElementById("uProfName").value.trim(),
            phone: document.getElementById("uProfPhone").value.trim(),
          }),
        });
        toast(res.message, "success");
        await refreshPage();
      } catch (err) { toast(err.message, "error"); }
    });

    // 3D Map controls
    document.getElementById("uMapCatFilter").addEventListener("change", () => map3D?.setFilters({ category: document.getElementById("uMapCatFilter").value }));
    document.getElementById("uMapStatusFilter").addEventListener("change", () => map3D?.setFilters({ status: document.getElementById("uMapStatusFilter").value }));
    document.getElementById("uMapTopBtn").addEventListener("click", () => map3D?.setView("top"));
    document.getElementById("uMapPerspBtn").addEventListener("click", () => map3D?.setView("perspective"));
    document.getElementById("uMapResetBtn").addEventListener("click", () => map3D?.setView("reset"));
    document.getElementById("uMapFullBtn").addEventListener("click", () => map3D?.toggleFullscreen());

    // Route sync from URL path
    const p = window.location.pathname.replace(/^\/user\/?/, "") || "dashboard";
    const mapRoute = { dashboard: "overview", parking: "find", map: "map", vehicles: "vehicles", reservations: "reservations", active: "active", checkout: "active", history: "history", receipts: "receipts", profile: "profile" };
    await uNavigate(mapRoute[p] || "overview");
    setInterval(() => { if (currentPage === "overview" || currentPage === "map" || currentPage === "active") refreshPage(); }, 12000);
  });
})();
