/* Park-Smart Admin Console Extensions
 * Enforces ADMIN auth, CSRF, Live Vehicles, Enhanced Users/Payments/Audit drawers,
 * Financial summary cards (distinguishing demo/simulated), and 3D Map toggle.
 */
(() => {
  let adminMap3D = null;
  let is3DActive = false;

  let cachedLiveRows = [];
  let cachedUsers = [];
  let cachedAuditEntries = [];
  let auditPage = 1;
  const AUDIT_PAGE_SIZE = 15;
  let expandedAuditId = null;

  const esc = (s) => (window.adminEscape ? window.adminEscape(s) : String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;"));
  const fmtDur = (sec) => (window.adminFormatDuration ? window.adminFormatDuration(sec) : `${Math.floor(sec / 60)}m`);
  const toast = (msg, type = "info") => window.adminShowToast ? window.adminShowToast(msg, type) : null;

  const ACTION_LABELS = {
    REGISTER: "Account Registered",
    LOGIN: "User Signed In",
    LOGOUT: "User Signed Out",
    ROLE_DENIED: "Unauthorized Access Denied",
    USER_STATUS: "Account Status Changed",
    VERIFY_ELIGIBILITY: "Eligibility Verified",
    USER_PARK_REQUEST: "Customer Park Request",
    USER_RESERVATION: "Customer Reservation",
    PAYMENT_SUCCESS: "Demo Payment Succeeded",
    PAYMENT_FAILED: "Demo Payment Failed",
    PAYMENT_CANCELLED: "Demo Payment Cancelled",
    EXIT_OVERRIDE: "Staff Exit Override",
    ADMIN_VEHICLE_ENTRY: "Admin Vehicle Entry",
    ADMIN_VEHICLE_EXIT: "Admin Vehicle Exit",
  };

  function readableAction(code) {
    return ACTION_LABELS[code] || String(code || "EVENT").replace(/_/g, " ").toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());
  }

  function catLabel(cat) {
    if (cat === "BIKE") return "Two-Wheeler";
    if (cat === "EV_CHARGING" || cat === "EV") return "Electric Vehicle";
    if (cat === "ACCESSIBLE_CAR") return "Accessible Car";
    return "Standard Car";
  }

  function methodLabel(m) {
    if (m === "DEMO_UPI") return "Demo UPI";
    if (m === "DEMO_CARD") return "Demo Card";
    if (m === "DEMO_CASH") return "Demo Cash";
    return m || "Demo";
  }

  /* ========================================================================
   * 1. LIVE PARKED VEHICLES PAGE
   * ======================================================================== */
  async function loadLiveVehicles() {
    const [slotsRes, usersRes] = await Promise.all([
      API.getSlots(),
      API.getAdminUsers("").catch(() => ({ users: [] })),
    ]);

    const ownerByReg = {};
    for (const u of usersRes.users || []) {
      for (const v of u.vehicles || []) {
        ownerByReg[String(v.registrationNumber).toUpperCase()] = { name: u.fullName, email: u.email, id: u.id };
      }
    }

    const zones = new Set();
    cachedLiveRows = (slotsRes.slots || [])
      .filter((s) => s.occupied && s.vehicle)
      .map((s) => {
        zones.add(s.zone);
        const owner = ownerByReg[String(s.vehicle.registrationNumber).toUpperCase()] || null;
        return { slot: s, vehicle: s.vehicle, owner };
      });

    const zoneSel = document.getElementById("liveVehZone");
    if (zoneSel) {
      const prev = zoneSel.value;
      zoneSel.innerHTML = `<option value="ALL">All Zones</option>` + Array.from(zones).sort().map((z) => `<option value="${esc(z)}">Zone ${esc(z)}</option>`).join("");
      if (Array.from(zones).includes(prev)) zoneSel.value = prev;
    }

    renderLiveVehiclesTable();
  }

  function renderLiveVehiclesTable() {
    const body = document.getElementById("liveVehBody");
    if (!body) return;
    const q = (document.getElementById("liveVehSearch")?.value || "").trim().toUpperCase();
    const cat = document.getElementById("liveVehCat")?.value || "ALL";
    const zone = document.getElementById("liveVehZone")?.value || "ALL";
    const sortBy = document.getElementById("liveVehSort")?.value || "entryTime";
    const { symbol } = window.adminGetRates ? window.adminGetRates() : { symbol: "₹" };

    let rows = cachedLiveRows.filter(({ slot, vehicle, owner }) => {
      if (cat !== "ALL" && slot.category !== cat) return false;
      if (zone !== "ALL" && slot.zone !== zone) return false;
      if (q) {
        const hay = `${vehicle.registrationNumber} ${slot.id} ${owner?.name || ""} ${owner?.email || ""}`.toUpperCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    rows = rows.map((r) => ({ ...r, est: window.adminComputeBillEstimate(r.vehicle.entryTime, r.vehicle.vehicleType) }));
    rows.sort((a, b) => {
      if (sortBy === "duration") return b.est.parkedSec - a.est.parkedSec;
      if (sortBy === "charges") return b.est.total - a.est.total;
      if (sortBy === "slot") return a.slot.id.localeCompare(b.slot.id);
      return Number(b.vehicle.entryTime || 0) - Number(a.vehicle.entryTime || 0);
    });

    const summary = document.getElementById("liveVehSummary");
    if (summary) summary.textContent = `${rows.length} of ${cachedLiveRows.length} parked vehicles shown · Final billing verified by backend`;

    if (!rows.length) {
      body.innerHTML = `<tr><td colspan="9" style="text-align:center;color:var(--text-muted);padding:26px;">${cachedLiveRows.length ? "No parked vehicles match your filters." : "No vehicles are currently parked."}</td></tr>`;
      return;
    }

    body.innerHTML = rows.map(({ slot, vehicle, owner, est }) => `
      <tr>
        <td class="mono nowrap"><strong>${esc(vehicle.registrationNumber)}</strong></td>
        <td>${owner ? `<strong>${esc(owner.name)}</strong><div style="font-size:11px;color:var(--text-muted);">${esc(owner.email)}</div>` : `<span style="color:var(--text-muted);font-size:12px;">Walk-in / Unlinked</span>`}</td>
        <td class="nowrap">${esc(catLabel(slot.category))}</td>
        <td class="mono nowrap"><strong>${esc(slot.id)}</strong> <span style="font-size:11px;color:var(--text-muted);">Z-${esc(slot.zone)}</span></td>
        <td class="mono nowrap" style="font-size:11.5px;">${esc(vehicle.entryTimeFormatted)}</td>
        <td class="mono nowrap live-lv-dur" data-entry="${vehicle.entryTime}" data-type="${esc(vehicle.vehicleType)}">${fmtDur(est.parkedSec)}</td>
        <td class="mono nowrap">${symbol}${est.rate}/hr</td>
        <td class="mono nowrap live-lv-est" data-entry="${vehicle.entryTime}" data-type="${esc(vehicle.vehicleType)}"><strong>${symbol}${est.total}</strong></td>
        <td>
          <div class="action-group">
            <button type="button" class="btn btn-outline btn-sm" data-lv-details="${esc(slot.id)}">Details</button>
            <button type="button" class="btn btn-outline btn-sm" data-lv-map="${esc(slot.id)}">Map</button>
            <button type="button" class="btn btn-outline btn-sm" data-lv-ticket="${esc(slot.id)}">Ticket</button>
            <button type="button" class="btn btn-soft-danger btn-sm" data-lv-exit="${esc(vehicle.registrationNumber)}">Exit</button>
          </div>
        </td>
      </tr>
    `).join("");

    body.querySelectorAll("[data-lv-details]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const found = cachedLiveRows.find((r) => r.slot.id === btn.dataset.lvDetails);
        if (!found) return;
        const { slot, vehicle, owner } = found;
        const est = window.adminComputeBillEstimate(vehicle.entryTime, vehicle.vehicleType);
        window.AdminDrawer.open(
          `Vehicle ${vehicle.registrationNumber}`,
          `
            <div class="receipt-sheet">
              <div class="receipt-row"><span>Registration</span><strong class="mono">${esc(vehicle.registrationNumber)}</strong></div>
              <div class="receipt-row"><span>Customer</span><span>${owner ? esc(owner.name) : "Walk-in / Unlinked"}</span></div>
              ${owner ? `<div class="receipt-row"><span>Account Email</span><span style="font-size:12px;">${esc(owner.email)}</span></div>` : ""}
              <div class="receipt-row"><span>Vehicle Category</span><span>${esc(catLabel(slot.category))}</span></div>
              <div class="receipt-row"><span>Parking Slot</span><strong class="mono">${esc(slot.id)} (Zone ${esc(slot.zone)})</strong></div>
              <div class="receipt-row"><span>Entry Time</span><span class="mono">${esc(vehicle.entryTimeFormatted)}</span></div>
              <div class="receipt-row"><span>Live Duration</span><strong>${fmtDur(est.parkedSec)}</strong></div>
              <div class="receipt-row"><span>Priority</span><span>${esc(vehicle.priorityLabel)}</span></div>
              <div class="receipt-row"><span>Hourly Rate</span><span class="mono">${symbol}${est.rate} / hr</span></div>
              <div class="receipt-row total"><span>Est. Charges</span><span>${symbol}${est.total.toFixed(2)}</span></div>
            </div>
            <p style="font-size:11.5px;color:var(--text-muted);margin-top:10px;">Final charges are calculated and verified server-side on exit.</p>
          `,
          `
            <button type="button" class="btn btn-outline" onclick="window.AdminDrawer.close();window.adminJumpToMap('ALL','ALL','${esc(slot.id)}')">Locate on Map</button>
            <button type="button" class="btn btn-danger" onclick="window.AdminDrawer.close();window.adminJumpToExitWith('${esc(vehicle.registrationNumber)}')">Review Exit</button>
          `
        );
      });
    });

    body.querySelectorAll("[data-lv-map]").forEach((btn) => btn.addEventListener("click", () => window.adminJumpToMap("ALL", "ALL", btn.dataset.lvMap)));
    body.querySelectorAll("[data-lv-ticket]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const found = cachedLiveRows.find((r) => r.slot.id === btn.dataset.lvTicket);
        if (found) window.adminShowTicket(found.slot);
      });
    });
    body.querySelectorAll("[data-lv-exit]").forEach((btn) => btn.addEventListener("click", () => window.adminJumpToExitWith(btn.dataset.lvExit)));
  }

  /* ========================================================================
   * 2. USER MANAGEMENT (with View Details Drawer & Confirmation)
   * ======================================================================== */
  async function loadAdminUsers() {
    const q = (document.getElementById("admUserSearch")?.value || "").trim();
    const data = await API.getAdminUsers(q);
    cachedUsers = data.users || [];
    document.getElementById("admUsersSummary").textContent = `${data.totalUsers} users · ${data.totalVehicles} registered vehicles · Passwords & tokens are never exposed`;
    const body = document.getElementById("admUsersBody");
    if (!cachedUsers.length) {
      body.innerHTML = `<tr><td colspan="6" style="text-align:center;color:var(--text-muted);padding:24px;">No users match your search.</td></tr>`;
      return;
    }
    body.innerHTML = cachedUsers.map((u) => `
      <tr>
        <td class="mono nowrap">${esc(u.id)}</td>
        <td><strong>${esc(u.fullName)}</strong><div style="font-size:11.5px;color:var(--text-muted);">${esc(u.email)}</div></td>
        <td><span class="badge ${u.role === "ADMIN" ? "badge-purple" : "badge-blue"}">${esc(u.role)}</span></td>
        <td>
          ${(u.vehicles || []).length ? u.vehicles.map((v) => `
            <div style="font-size:11.5px;margin-bottom:3px;display:flex;align-items:center;gap:5px;flex-wrap:wrap;">
              <span class="mono"><strong>${esc(v.registrationNumber)}</strong></span>
              <span style="color:var(--text-muted);">(${esc(catLabel(v.vehicleType))})</span>
              ${v.accessibleVerified ? `<span class="badge badge-purple">ACC Verified</span>` : ""}
              ${v.emergencyVerified ? `<span class="badge badge-red">EM Verified</span>` : ""}
              <button class="btn btn-outline btn-sm" style="padding:1px 7px;min-height:22px;font-size:10.5px;" data-verify-reg="${esc(v.registrationNumber)}" data-acc="${v.accessibleVerified}" data-em="${v.emergencyVerified}">Verify</button>
            </div>
          `).join("") : `<span style="color:var(--text-muted);font-size:12px;">No vehicles</span>`}
        </td>
        <td><span class="badge ${u.active ? "badge-green" : "badge-red"}">${u.active ? "ACTIVE" : "DISABLED"}</span></td>
        <td>
          <div class="action-group">
            <button type="button" class="btn btn-outline btn-sm" data-user-details="${esc(u.id)}">View Details</button>
            ${u.role !== "ADMIN" ? `<button class="btn ${u.active ? "btn-soft-danger" : "btn-success"} btn-sm" data-toggle-user="${esc(u.id)}" data-user-name="${esc(u.fullName)}" data-next-active="${!u.active}">${u.active ? "Deactivate" : "Activate"}</button>` : `<span style="font-size:11.5px;color:var(--text-muted);padding:0 4px;">Protected</span>`}
          </div>
        </td>
      </tr>
    `).join("");

    body.querySelectorAll("[data-user-details]").forEach((btn) => {
      btn.addEventListener("click", () => openUserDetailsDrawer(btn.dataset.userDetails));
    });

    body.querySelectorAll("[data-toggle-user]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const nextActive = btn.dataset.nextActive === "true";
        const name = btn.dataset.userName;
        window.adminConfirmAction(
          nextActive ? "Activate Account" : "Deactivate Account",
          `${nextActive ? "Re-activate" : "Deactivate"} account for <strong>${esc(name)}</strong> (${esc(btn.dataset.toggleUser)})?`,
          async () => {
            try {
              await API.setUserStatus(btn.dataset.toggleUser, nextActive, "Updated from Admin Users console");
              toast("User status updated.", "success");
              await loadAdminUsers();
            } catch (e) { toast(e.message, "error"); }
          },
          nextActive ? "Activate" : "Deactivate",
          nextActive ? "btn-primary" : "btn-danger"
        );
      });
    });

    body.querySelectorAll("[data-verify-reg]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const reg = btn.dataset.verifyReg;
        document.getElementById("verifyModalTitle").textContent = `Verify Eligibility — ${reg}`;
        document.getElementById("verifyAccChk").checked = btn.dataset.acc === "true";
        document.getElementById("verifyEmChk").checked = btn.dataset.em === "true";
        document.getElementById("verifyReasonInp").value = "";
        document.getElementById("verifyModal").classList.add("open");
        document.getElementById("verifySaveBtn").onclick = async () => {
          try {
            await API.verifyVehicleEligibility({
              registrationNumber: reg,
              accessibleVerified: document.getElementById("verifyAccChk").checked,
              emergencyVerified: document.getElementById("verifyEmChk").checked,
              reason: document.getElementById("verifyReasonInp").value.trim() || "Verified in Admin console",
            });
            document.getElementById("verifyModal").classList.remove("open");
            toast(`Updated eligibility for ${reg}.`, "success");
            await loadAdminUsers();
          } catch (e) { toast(e.message, "error"); }
        };
      });
    });
  }

  async function openUserDetailsDrawer(userId) {
    const u = cachedUsers.find((x) => x.id === userId);
    if (!u) return;
    window.AdminDrawer.open(`Account — ${u.fullName}`, `<div style="color:var(--text-muted);font-size:13px;">Loading authorized account records...</div>`);
    const regs = new Set((u.vehicles || []).map((v) => String(v.registrationNumber).toUpperCase()));
    const [slotsRes, resRes, histRes, payRes] = await Promise.all([
      API.getSlots().catch(() => ({ slots: [] })),
      API.getReservations().catch(() => ({ reservations: [] })),
      API.getHistory({ sortBy: "entryTime", order: "desc" }).catch(() => ({ records: [] })),
      API.getAdminPayments("ALL", "").catch(() => ({ payments: [] })),
    ]);

    const activeParked = (slotsRes.slots || []).filter((s) => s.occupied && regs.has(String(s.assignedVehicle).toUpperCase()));
    const userRes = (resRes.reservations || []).filter((r) => regs.has(String(r.registrationNumber).toUpperCase())).slice(0, 6);
    const userHist = (histRes.records || []).filter((h) => regs.has(String(h.registrationNumber).toUpperCase())).slice(0, 6);
    const userPays = (payRes.payments || []).filter((p) => String(p.customerEmail).toLowerCase() === String(u.email).toLowerCase()).slice(0, 6);

    const html = `
      <div class="receipt-sheet">
        <div class="receipt-row"><span>Account ID</span><strong class="mono">${esc(u.id)}</strong></div>
        <div class="receipt-row"><span>Name</span><strong>${esc(u.fullName)}</strong></div>
        <div class="receipt-row"><span>Email</span><span>${esc(u.email)}</span></div>
        <div class="receipt-row"><span>Phone</span><span>${esc(u.phone || "Not provided")}</span></div>
        <div class="receipt-row"><span>Role</span><span class="badge ${u.role === "ADMIN" ? "badge-purple" : "badge-blue"}">${esc(u.role)}</span></div>
        <div class="receipt-row"><span>Status</span><span class="badge ${u.active ? "badge-green" : "badge-red"}">${u.active ? "ACTIVE" : "DISABLED"}</span></div>
      </div>

      <div class="drawer-section-title">Registered Vehicles (${(u.vehicles || []).length})</div>
      ${(u.vehicles || []).length ? u.vehicles.map((v) => `
        <div class="drawer-list-item">
          <div><strong class="mono">${esc(v.registrationNumber)}</strong> · ${esc(catLabel(v.vehicleType))}</div>
          <div>${v.accessibleVerified ? `<span class="badge badge-purple">ACC</span>` : ""} ${v.emergencyVerified ? `<span class="badge badge-red">EM</span>` : ""}</div>
        </div>
      `).join("") : `<div style="font-size:12.5px;color:var(--text-muted);">No vehicles registered.</div>`}

      <div class="drawer-section-title">Active Parking (${activeParked.length})</div>
      ${activeParked.length ? activeParked.map((s) => `
        <div class="drawer-list-item"><strong class="mono">${esc(s.assignedVehicle)}</strong><span class="badge badge-green">Slot ${esc(s.id)}</span></div>
      `).join("") : `<div style="font-size:12.5px;color:var(--text-muted);">No active parking sessions.</div>`}

      <div class="drawer-section-title">Reservations (${userRes.length})</div>
      ${userRes.length ? userRes.map((r) => `
        <div class="drawer-list-item"><div><strong class="mono">${esc(r.id)}</strong> · ${esc(r.slotId)}</div><span class="badge badge-muted">${esc(r.status)}</span></div>
      `).join("") : `<div style="font-size:12.5px;color:var(--text-muted);">No reservations recorded.</div>`}

      <div class="drawer-section-title">Recent History (${userHist.length})</div>
      ${userHist.length ? userHist.map((h) => `
        <div class="drawer-list-item"><div><strong class="mono">${esc(h.registrationNumber)}</strong> · ${esc(h.slotId)}</div><strong class="mono">₹${Number(h.totalCharges).toFixed(0)}</strong></div>
      `).join("") : `<div style="font-size:12.5px;color:var(--text-muted);">No completed sessions yet.</div>`}

      <div class="drawer-section-title">Payment Records (${userPays.length})</div>
      ${userPays.length ? userPays.map((p) => `
        <div class="drawer-list-item"><div><strong class="mono">${esc(p.transactionRef)}</strong> (${esc(methodLabel(p.method))})</div><span class="badge ${p.status === "SUCCESS" ? "badge-green" : "badge-amber"}">₹${Number(p.amount).toFixed(0)} · ${esc(p.status)}</span></div>
      `).join("") : `<div style="font-size:12.5px;color:var(--text-muted);">No payment records yet.</div>`}
    `;
    window.AdminDrawer.open(`Account — ${u.fullName}`, html);
  }

  /* ========================================================================
   * 3. PAYMENTS (Honest Financial Summary + Date/Method Filters + Details)
   * ======================================================================== */
  async function loadAdminPayments() {
    const status = document.getElementById("admPayStatus")?.value || "ALL";
    const search = (document.getElementById("admPaySearch")?.value || "").trim();
    const method = document.getElementById("admPayMethod")?.value || "ALL";
    const fromD = document.getElementById("admPayFrom")?.value || "";
    const toD = document.getElementById("admPayTo")?.value || "";

    const [data, histRes] = await Promise.all([
      API.getAdminPayments(status, search),
      API.getHistory({ sortBy: "entryTime", order: "desc" }).catch(() => ({ records: [] })),
    ]);

    const totalBilled = (histRes.records || []).reduce((acc, r) => acc + Number(r.totalCharges || 0), 0);
    const allItems = data.payments || [];
    const demoSuccessSum = Number(data.totalCollected || 0);
    const failedItems = allItems.filter((p) => p.status === "FAILED" || p.status === "CANCELLED");

    document.getElementById("finTotalBilled").textContent = `₹${totalBilled.toFixed(0)}`;
    document.getElementById("finBilledMeta").textContent = `${(histRes.records || []).length} completed sessions`;
    document.getElementById("finDemoSuccess").textContent = `₹${demoSuccessSum.toFixed(0)}`;
    document.getElementById("finDemoMeta").textContent = `Simulated checkout (not real money)`;
    document.getElementById("finFailedCount").textContent = String(failedItems.length);
    document.getElementById("finFailedMeta").textContent = failedItems.length ? "Slots remained occupied" : "No failed attempts";
    document.getElementById("finPendingCount").textContent = String(data.pendingCheckoutCount || 0);

    const items = allItems.filter((p) => {
      if (method !== "ALL" && p.method !== method) return false;
      if ((fromD || toD) && p.timestamp) {
        const d = new Date(p.timestamp * 1000);
        const ds = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
        if (fromD && ds < fromD) return false;
        if (toD && ds > toD) return false;
      }
      return true;
    });

    document.getElementById("admPayTotal").textContent = `${items.length} transaction${items.length === 1 ? "" : "s"} shown · Simulated demo payment mode`;
    const body = document.getElementById("admPaymentsBody");
    if (!items.length) {
      body.innerHTML = `<tr><td colspan="8" style="text-align:center;color:var(--text-muted);padding:24px;">No payment records match your filters.</td></tr>`;
      return;
    }
    body.innerHTML = items.map((p, idx) => `
      <tr>
        <td class="mono nowrap"><strong>${esc(p.transactionRef)}</strong></td>
        <td>${esc(p.customerName)}<div style="font-size:11px;color:var(--text-muted);">${esc(p.customerEmail)}</div></td>
        <td class="mono nowrap">${esc(p.registrationNumber)} · ${esc(p.slotId)}</td>
        <td class="mono nowrap"><strong>₹${Number(p.amount).toFixed(2)}</strong></td>
        <td class="nowrap">${esc(methodLabel(p.method))}</td>
        <td><span class="badge ${p.status === "SUCCESS" ? "badge-green" : (p.status === "FAILED" ? "badge-red" : "badge-amber")}">${esc(p.status)}${p.status === "SUCCESS" ? " (Demo)" : ""}</span></td>
        <td class="mono nowrap" style="font-size:11.5px;">${esc(p.timestampFormatted)}</td>
        <td><button type="button" class="btn btn-outline btn-sm" data-pay-idx="${idx}">Details</button></td>
      </tr>
    `).join("");

    body.querySelectorAll("[data-pay-idx]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const p = items[Number(btn.dataset.payIdx)];
        if (!p) return;
        window.AdminDrawer.open(`Transaction ${p.transactionRef}`, `
          <div class="receipt-sheet">
            <div class="receipt-row"><span>Transaction Ref</span><strong class="mono">${esc(p.transactionRef)}</strong></div>
            <div class="receipt-row"><span>Receipt ID</span><span class="mono">${esc(p.receiptId || "—")}</span></div>
            <div class="receipt-row"><span>Customer</span><span>${esc(p.customerName)}</span></div>
            <div class="receipt-row"><span>Email</span><span>${esc(p.customerEmail)}</span></div>
            <div class="receipt-row"><span>Vehicle / Slot</span><strong class="mono">${esc(p.registrationNumber)} · ${esc(p.slotId)}</strong></div>
            <div class="receipt-row"><span>Method</span><span>${esc(methodLabel(p.method))}</span></div>
            <div class="receipt-row"><span>Status</span><span class="badge ${p.status === "SUCCESS" ? "badge-green" : (p.status === "FAILED" ? "badge-red" : "badge-amber")}">${esc(p.status)}</span></div>
            <div class="receipt-row"><span>Timestamp</span><span class="mono">${esc(p.timestampFormatted)}</span></div>
            <div class="receipt-row total"><span>Amount (Demo)</span><span>₹${Number(p.amount).toFixed(2)}</span></div>
          </div>
          ${p.failureReason ? `<div class="result-banner danger" style="margin-top:12px;">${esc(p.failureReason)}</div>` : ""}
          <p style="font-size:11.5px;color:var(--text-muted);margin-top:10px;">Academic simulation — demo transactions do not represent real money collected.</p>
        `);
      });
    });
  }

  /* ========================================================================
   * 4. AUDIT LOG (Search, Action Filter, Date Range, Pagination, Expandable)
   * ======================================================================== */
  async function loadAuditLog() {
    const data = await API.getAuditLog();
    cachedAuditEntries = data.entries || [];
    const sel = document.getElementById("admAuditActionFilter");
    if (sel) {
      const prev = sel.value;
      const actions = Array.from(new Set(cachedAuditEntries.map((e) => e.action))).sort();
      sel.innerHTML = `<option value="ALL">All Actions</option>` + actions.map((a) => `<option value="${esc(a)}">${esc(readableAction(a))}</option>`).join("");
      if (actions.includes(prev)) sel.value = prev;
    }
    auditPage = 1;
    renderAuditTable();
  }

  function renderAuditTable() {
    const body = document.getElementById("admAuditBody");
    const pager = document.getElementById("admAuditPager");
    if (!body) return;
    const q = (document.getElementById("admAuditSearch")?.value || "").trim().toLowerCase();
    const actFilter = document.getElementById("admAuditActionFilter")?.value || "ALL";
    const fromD = document.getElementById("admAuditFrom")?.value || "";
    const toD = document.getElementById("admAuditTo")?.value || "";

    const filtered = cachedAuditEntries.filter((e) => {
      if (actFilter !== "ALL" && e.action !== actFilter) return false;
      if ((fromD || toD) && e.timestamp) {
        const d = new Date(e.timestamp * 1000);
        const ds = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
        if (fromD && ds < fromD) return false;
        if (toD && ds > toD) return false;
      }
      if (q) {
        const hay = `${e.actorEmail} ${e.action} ${readableAction(e.action)} ${e.target} ${e.reason} ${e.details}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    const badge = document.getElementById("admAuditCountBadge");
    if (badge) badge.textContent = `${filtered.length} event${filtered.length === 1 ? "" : "s"}`;

    const totalPages = Math.max(1, Math.ceil(filtered.length / AUDIT_PAGE_SIZE));
    if (auditPage > totalPages) auditPage = totalPages;
    const start = (auditPage - 1) * AUDIT_PAGE_SIZE;
    const slice = filtered.slice(start, start + AUDIT_PAGE_SIZE);

    if (!slice.length) {
      body.innerHTML = `<tr><td colspan="6" style="text-align:center;color:var(--text-muted);padding:24px;">No audit events match your filters.</td></tr>`;
      if (pager) pager.innerHTML = "";
      return;
    }

    body.innerHTML = slice.map((e) => {
      const badgeCls = e.action === "ROLE_DENIED" || e.action === "PAYMENT_FAILED" ? "badge-red"
        : e.action === "EXIT_OVERRIDE" ? "badge-amber"
        : e.action === "PAYMENT_SUCCESS" ? "badge-green" : "badge-blue";
      const expanded = expandedAuditId === e.id;
      return `
        <tr class="audit-row" data-audit-id="${e.id}">
          <td class="mono nowrap">#${e.id}</td>
          <td class="nowrap"><span class="badge ${badgeCls}">${esc(readableAction(e.action))}</span></td>
          <td>${esc(e.actorEmail || "system")}<div style="font-size:10.5px;color:var(--text-muted);">${esc(e.actorRole)}</div></td>
          <td class="mono nowrap">${esc(e.target || "—")}</td>
          <td style="font-size:12px;">${esc(e.reason || e.details || "—")}</td>
          <td class="mono nowrap" style="font-size:11.5px;">${esc(e.timestampFormatted)}</td>
        </tr>
        ${expanded ? `
          <tr class="audit-detail-row">
            <td colspan="6">
              <strong>Raw Action:</strong> <span class="mono">${esc(e.action)}</span> &nbsp;|&nbsp;
              <strong>Actor ID:</strong> <span class="mono">${esc(e.actorUserId || "system")}</span> &nbsp;|&nbsp;
              <strong>Reason:</strong> ${esc(e.reason || "—")} &nbsp;|&nbsp;
              <strong>Details:</strong> ${esc(e.details || "—")}
            </td>
          </tr>
        ` : ""}
      `;
    }).join("");

    body.querySelectorAll("[data-audit-id]").forEach((tr) => {
      tr.addEventListener("click", () => {
        const id = Number(tr.dataset.auditId);
        expandedAuditId = expandedAuditId === id ? null : id;
        renderAuditTable();
      });
    });

    if (pager) {
      pager.innerHTML = `
        <span>Showing ${start + 1}–${Math.min(start + AUDIT_PAGE_SIZE, filtered.length)} of ${filtered.length}</span>
        <div style="display:flex;gap:6px;">
          <button type="button" class="btn btn-outline btn-sm" id="auditPrevBtn" ${auditPage <= 1 ? "disabled" : ""}>‹ Prev</button>
          <span style="padding:6px 8px;">Page ${auditPage} / ${totalPages}</span>
          <button type="button" class="btn btn-outline btn-sm" id="auditNextBtn" ${auditPage >= totalPages ? "disabled" : ""}>Next ›</button>
        </div>
      `;
      document.getElementById("auditPrevBtn")?.addEventListener("click", () => { auditPage--; renderAuditTable(); });
      document.getElementById("auditNextBtn")?.addEventListener("click", () => { auditPage++; renderAuditTable(); });
    }
  }

  /* ========================================================================
   * 5. 3D MAP TOGGLE (Preserved)
   * ======================================================================== */
  async function toggleAdmin3DMap() {
    const vp2d = document.getElementById("admMapViewport");
    const box3d = document.getElementById("adminMap3DContainer");
    const ctrl2d = document.getElementById("adm2DControls");
    const btn = document.getElementById("adminMapModeBtn");
    if (!vp2d || !box3d) return;

    is3DActive = !is3DActive;
    vp2d.style.display = is3DActive ? "none" : "block";
    if (ctrl2d) ctrl2d.style.display = is3DActive ? "none" : "flex";
    box3d.style.display = is3DActive ? "block" : "none";
    const tb = document.getElementById("adminMap3DToolbar");
    if (tb) tb.style.display = is3DActive ? "flex" : "none";
    btn.textContent = is3DActive ? "Switch to 2D Map" : "Switch to 3D Map";

    if (is3DActive) {
      const slotsData = await API.getSlots();
      if (!adminMap3D) {
        adminMap3D = ParkMap3D.create(box3d, {
          onSelectSlot(slot) {
            if (window.adminOpenSlotDrawer) window.adminOpenSlotDrawer(slot);
          },
        });
      }
      adminMap3D.updateSlots(slotsData.slots || []);
    }
  }

  /* ========================================================================
   * 6. EXT PAGE SWITCHER
   * ======================================================================== */
  async function openExtPage(target) {
    if (window.adminSetCurrentPage) window.adminSetCurrentPage(target);
    window.AdminDrawer?.close();
    document.querySelectorAll(".nav-item").forEach((b) => b.classList.toggle("active", b.dataset.extPage === target));
    document.querySelectorAll(".page-view").forEach((v) => v.classList.toggle("active", v.id === `page-${target}`));
    const titles = {
      "live-vehicles": "Live Vehicles",
      users: "User Management",
      payments: "Payments",
      audit: "Audit Logs",
      settings: "System Settings",
    };
    document.getElementById("pageTitle").textContent = titles[target] || "Admin Console";
    document.getElementById("sidebar").classList.remove("mobile-open");

    if (target === "live-vehicles") await loadLiveVehicles();
    if (target === "users") await loadAdminUsers();
    if (target === "payments") await loadAdminPayments();
    if (target === "audit") await loadAuditLog();
  }
  window.openAdminExtPage = openExtPage;
  window.AdminExt = { loadLiveVehicles, loadUsers: loadAdminUsers, loadPayments: loadAdminPayments, loadAudit: loadAuditLog };

  /* ========================================================================
   * 7. BOOTSTRAP
   * ======================================================================== */
  document.addEventListener("DOMContentLoaded", async () => {
    try {
      const me = await API.getMe();
      if (me.session.role !== "ADMIN") {
        window.location.href = "/user/dashboard";
        return;
      }
      sessionStorage.setItem("ps_csrf", me.session.csrfToken || "");
      window.__psAdminLabel = `Connected · ${me.user.email}`;
      const statusTxt = document.getElementById("serverStatusText");
      if (statusTxt) statusTxt.textContent = window.__psAdminLabel;
    } catch (_) {
      return;
    }

    document.getElementById("adminLogoutBtn")?.addEventListener("click", async () => {
      await fetch("/api/auth/logout", { method: "POST" });
      sessionStorage.removeItem("ps_csrf");
      window.location.href = "/login";
    });

    // Live Vehicles filters
    ["liveVehSearch", "liveVehCat", "liveVehZone", "liveVehSort"].forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.addEventListener(id === "liveVehSearch" ? "input" : "change", renderLiveVehiclesTable);
    });

    // Live 1-second duration & estimate tick for Live Vehicles table
    setInterval(() => {
      const page = document.getElementById("page-live-vehicles");
      if (!page || !page.classList.contains("active")) return;
      const { symbol } = window.adminGetRates ? window.adminGetRates() : { symbol: "₹" };
      document.querySelectorAll(".live-lv-dur").forEach((el) => {
        const est = window.adminComputeBillEstimate(Number(el.dataset.entry), el.dataset.type);
        el.textContent = fmtDur(est.parkedSec);
      });
      document.querySelectorAll(".live-lv-est").forEach((el) => {
        const est = window.adminComputeBillEstimate(Number(el.dataset.entry), el.dataset.type);
        el.innerHTML = `<strong>${symbol}${est.total}</strong>`;
      });
    }, 1000);

    // 3D Map controls
    document.getElementById("adminMapModeBtn")?.addEventListener("click", toggleAdmin3DMap);
    document.getElementById("adm3DTopBtn")?.addEventListener("click", () => adminMap3D?.setView("top"));
    document.getElementById("adm3DPerspBtn")?.addEventListener("click", () => adminMap3D?.setView("perspective"));
    document.getElementById("adm3DResetBtn")?.addEventListener("click", () => adminMap3D?.setView("reset"));
    document.getElementById("adm3DFullBtn")?.addEventListener("click", () => adminMap3D?.toggleFullscreen());

    // Users & Payments
    document.getElementById("admUserSearchBtn")?.addEventListener("click", loadAdminUsers);
    document.getElementById("admPayApplyBtn")?.addEventListener("click", loadAdminPayments);

    // Audit filters
    document.getElementById("admAuditSearch")?.addEventListener("input", () => { auditPage = 1; renderAuditTable(); });
    document.getElementById("admAuditActionFilter")?.addEventListener("change", () => { auditPage = 1; renderAuditTable(); });
    document.getElementById("admAuditFrom")?.addEventListener("change", () => { auditPage = 1; renderAuditTable(); });
    document.getElementById("admAuditTo")?.addEventListener("change", () => { auditPage = 1; renderAuditTable(); });
    document.getElementById("admAuditClearBtn")?.addEventListener("click", () => {
      document.getElementById("admAuditSearch").value = "";
      document.getElementById("admAuditActionFilter").value = "ALL";
      document.getElementById("admAuditFrom").value = "";
      document.getElementById("admAuditTo").value = "";
      auditPage = 1;
      renderAuditTable();
    });

    // Verify Digital Receipt
    document.getElementById("admQrVerifyBtn")?.addEventListener("click", async () => {
      const ref = (document.getElementById("admQrInput")?.value || "").trim();
      const out = document.getElementById("admQrResult");
      if (!ref) { out.innerHTML = ""; return; }
      try {
        const res = await fetch(`/api/receipts/verify/${encodeURIComponent(ref)}`);
        const data = await res.json();
        if (!res.ok || !data.verified) {
          out.innerHTML = `<div class="result-banner danger"><strong>Invalid Receipt:</strong> ${esc(data.error || "Not found.")}</div>`;
          return;
        }
        out.innerHTML = `<div class="result-banner success"><strong>Verified Authentic Receipt</strong> — ${esc(data.receiptId)} · ${esc(data.transactionRef)} · <span class="mono">${esc(data.registrationNumber)}</span> (${esc(data.slotId)}) · <strong>₹${Number(data.totalCharges).toFixed(2)}</strong> via ${esc(methodLabel(data.paymentMethod))}</div>`;
      } catch (e) {
        out.innerHTML = `<div class="result-banner danger">${esc(e.message)}</div>`;
      }
    });

    // Staff-Authorized Exit Override WITH Confirmation Dialog showing financial consequence
    document.getElementById("admOverrideForm")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const reg = document.getElementById("admOverrideReg").value.trim().toUpperCase();
      const reason = document.getElementById("admOverrideReason").value.trim();
      if (reason.length < 5) {
        toast("Please enter a documented reason (at least 5 characters).", "error");
        return;
      }
      let extraHtml = `No active online payment record will be created for this override.`;
      try {
        const slotsRes = await API.getSlots();
        const found = (slotsRes.slots || []).find((s) => s.occupied && s.assignedVehicle === reg);
        if (found && found.vehicle) {
          const est = window.adminComputeBillEstimate(found.vehicle.entryTime, found.vehicle.vehicleType);
          extraHtml = `Slot: <strong class="mono">${esc(found.id)}</strong> · Estimated uncollected charge: <strong>₹${est.total.toFixed(2)}</strong> (${est.billedHours} hr × ₹${est.rate}/hr).<br/>This bypasses normal checkout payment verification and will be permanently recorded in Audit Logs.`;
        }
      } catch (_) {}

      window.adminConfirmAction(
        "Confirm Staff Exit Override",
        `Execute authorized override exit for <strong class="mono">${esc(reg)}</strong>?<br/><br/><strong>Reason:</strong> ${esc(reason)}<br/><br/><span style="font-size:12px;color:var(--text-muted);">${extraHtml}</span>`,
        async () => {
          try {
            const res = await API.exitOverride(reg, reason);
            toast(`Override completed: released ${res.releasedSlot}.`, "warning");
            document.getElementById("admOverrideForm").reset();
            await loadAuditLog();
          } catch (err) {
            toast(err.message, "error");
          }
        },
        "Execute Override",
        "btn-danger"
      );
    });

    // Wire extension nav items
    document.querySelectorAll("[data-ext-page]").forEach((btn) => {
      btn.addEventListener("click", () => openExtPage(btn.dataset.extPage));
    });
    document.querySelectorAll(".nav-item[data-page]").forEach((btn) => {
      btn.addEventListener("click", () => {
        document.querySelectorAll("[data-ext-page]").forEach((b) => b.classList.remove("active"));
      });
    });
  });
})();
