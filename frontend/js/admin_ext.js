/* Park-Smart 2.0 Admin Portal Extensions
 * - Enforces admin auth check & refreshes CSRF token on load.
 * - Adds Users & Eligibility Verification, Payments, Audit Log, 3D Map toggle, and Logout.
 */
(() => {
  let adminMap3D = null;
  let is3DActive = false;

  function esc(s) {
    return String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }

  function showMsg(msg, type = "info") {
    const c = document.getElementById("toastContainer");
    if (!c) return;
    const t = document.createElement("div");
    t.className = `toast ${type}`;
    t.textContent = msg;
    c.appendChild(t);
    setTimeout(() => t.remove(), 3600);
  }

  async function loadAdminUsers() {
    const q = (document.getElementById("admUserSearch")?.value || "").trim();
    const data = await API.getAdminUsers(q);
    document.getElementById("admUsersSummary").textContent = `${data.totalUsers} users · ${data.totalVehicles} registered vehicles`;
    const body = document.getElementById("admUsersBody");
    const users = data.users || [];
    if (!users.length) {
      body.innerHTML = `<tr><td colspan="6" style="text-align:center;color:var(--text-muted);padding:24px;">No users match search.</td></tr>`;
      return;
    }
    body.innerHTML = users.map(u => `
      <tr>
        <td class="mono">${esc(u.id)}</td>
        <td><strong>${esc(u.fullName)}</strong><div style="font-size:11.5px;color:var(--text-muted);">${esc(u.email)}</div></td>
        <td><span class="badge ${u.role === "ADMIN" ? "badge-purple" : "badge-blue"}">${esc(u.role)}</span></td>
        <td>
          ${(u.vehicles || []).length ? u.vehicles.map(v => `
            <div style="font-size:11.5px;margin-bottom:3px;">
              <span class="mono"><strong>${esc(v.registrationNumber)}</strong></span> (${esc(v.vehicleType)})
              ${v.accessibleVerified ? `<span class="badge badge-purple">ACC✓</span>` : ""}
              ${v.emergencyVerified ? `<span class="badge badge-red">EM✓</span>` : ""}
              <button class="btn btn-outline btn-sm" style="padding:1px 6px;font-size:10px;" data-verify-reg="${esc(v.registrationNumber)}" data-acc="${v.accessibleVerified}" data-em="${v.emergencyVerified}">Verify</button>
            </div>
          `).join("") : `<span style="color:var(--text-muted);font-size:12px;">None</span>`}
        </td>
        <td><span class="badge ${u.active ? "badge-green" : "badge-red"}">${u.active ? "ACTIVE" : "DISABLED"}</span></td>
        <td>
          ${u.role !== "ADMIN" ? `<button class="btn ${u.active ? "btn-soft-danger" : "btn-success"} btn-sm" data-toggle-user="${esc(u.id)}" data-next-active="${!u.active}">${u.active ? "Deactivate" : "Activate"}</button>` : `<span style="font-size:11.5px;color:var(--text-muted);">Protected</span>`}
        </td>
      </tr>
    `).join("");

    body.querySelectorAll("[data-toggle-user]").forEach(btn => {
      btn.addEventListener("click", async () => {
        try {
          await API.setUserStatus(btn.dataset.toggleUser, btn.dataset.nextActive === "true", "Updated from Admin Users console");
          showMsg("User status updated.", "success");
          await loadAdminUsers();
        } catch (e) { showMsg(e.message, "error"); }
      });
    });

    body.querySelectorAll("[data-verify-reg]").forEach(btn => {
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
            showMsg(`Updated eligibility for ${reg}.`, "success");
            await loadAdminUsers();
          } catch (e) { showMsg(e.message, "error"); }
        };
      });
    });
  }

  async function loadAdminPayments() {
    const status = document.getElementById("admPayStatus")?.value || "ALL";
    const search = (document.getElementById("admPaySearch")?.value || "").trim();
    const data = await API.getAdminPayments(status, search);
    document.getElementById("admPayTotal").textContent = `Collected: ₹${Number(data.totalCollected || 0).toFixed(2)} · Pending Quotes: ${data.pendingCheckoutCount || 0}`;
    const body = document.getElementById("admPaymentsBody");
    const items = data.payments || [];
    if (!items.length) {
      body.innerHTML = `<tr><td colspan="7" style="text-align:center;color:var(--text-muted);padding:24px;">No payment records yet.</td></tr>`;
      return;
    }
    body.innerHTML = items.map(p => `
      <tr>
        <td class="mono"><strong>${esc(p.transactionRef)}</strong></td>
        <td>${esc(p.customerName)}<div style="font-size:11px;color:var(--text-muted);">${esc(p.customerEmail)}</div></td>
        <td class="mono">${esc(p.registrationNumber)} · ${esc(p.slotId)}</td>
        <td class="mono"><strong>₹${Number(p.amount).toFixed(2)}</strong></td>
        <td>${esc(p.method)}</td>
        <td><span class="badge ${p.status === "SUCCESS" ? "badge-green" : (p.status === "FAILED" ? "badge-red" : "badge-amber")}">${esc(p.status)}</span></td>
        <td class="mono" style="font-size:11.5px;">${esc(p.timestampFormatted)}</td>
      </tr>
    `).join("");
  }

  async function loadAuditLog() {
    const data = await API.getAuditLog();
    const body = document.getElementById("admAuditBody");
    const items = data.entries || [];
    if (!items.length) {
      body.innerHTML = `<tr><td colspan="6" style="text-align:center;color:var(--text-muted);padding:24px;">No audit events recorded yet.</td></tr>`;
      return;
    }
    body.innerHTML = items.map(e => `
      <tr>
        <td class="mono">#${e.id}</td>
        <td><span class="badge badge-blue">${esc(e.action)}</span></td>
        <td>${esc(e.actorEmail || "system")}<div style="font-size:10.5px;color:var(--text-muted);">${esc(e.actorRole)}</div></td>
        <td class="mono">${esc(e.target || "-")}</td>
        <td style="font-size:12px;">${esc(e.reason || e.details || "-")}</td>
        <td class="mono" style="font-size:11.5px;">${esc(e.timestampFormatted)}</td>
      </tr>
    `).join("");
  }

  async function toggleAdmin3DMap() {
    const box2d = document.getElementById("parkingMapContainer");
    const box3d = document.getElementById("adminMap3DContainer");
    const btn = document.getElementById("adminMapModeBtn");
    if (!box2d || !box3d) return;

    is3DActive = !is3DActive;
    box2d.style.display = is3DActive ? "none" : "block";
    box3d.style.display = is3DActive ? "block" : "none";
    const tb = document.getElementById("adminMap3DToolbar");
    if (tb) tb.style.display = is3DActive ? "flex" : "none";
    btn.textContent = is3DActive ? "Switch to 2D Map" : "Switch to 3D Map";

    if (is3DActive) {
      const slotsData = await API.getSlots();
      if (!adminMap3D) {
        adminMap3D = ParkMap3D.create(box3d, {
          onSelectSlot(slot) {
            showMsg(`Slot ${slot.id} (${slot.categoryLabel}) — ${slot.status}${slot.assignedVehicle ? " · " + slot.assignedVehicle : ""}`, "info");
          },
        });
      }
      adminMap3D.updateSlots(slotsData.slots || []);
    }
  }

  document.addEventListener("DOMContentLoaded", async () => {
    // Enforce ADMIN session before letting admin console operate
    try {
      const me = await API.getMe();
      if (me.session.role !== "ADMIN") {
        window.location.href = "/user/dashboard";
        return;
      }
      sessionStorage.setItem("ps_csrf", me.session.csrfToken || "");
      const statusTxt = document.getElementById("serverStatusText");
      if (statusTxt) statusTxt.textContent = `Admin: ${me.user.email}`;
    } catch (_) {
      return;
    }

    document.getElementById("adminLogoutBtn")?.addEventListener("click", async () => {
      await fetch("/api/auth/logout", { method: "POST" });
      sessionStorage.removeItem("ps_csrf");
      window.location.href = "/login";
    });

    document.getElementById("adminMapModeBtn")?.addEventListener("click", toggleAdmin3DMap);
    document.getElementById("adm3DTopBtn")?.addEventListener("click", () => adminMap3D?.setView("top"));
    document.getElementById("adm3DPerspBtn")?.addEventListener("click", () => adminMap3D?.setView("perspective"));
    document.getElementById("adm3DResetBtn")?.addEventListener("click", () => adminMap3D?.setView("reset"));
    document.getElementById("adm3DFullBtn")?.addEventListener("click", () => adminMap3D?.toggleFullscreen());
    document.getElementById("admUserSearchBtn")?.addEventListener("click", loadAdminUsers);
    document.getElementById("admPayApplyBtn")?.addEventListener("click", loadAdminPayments);

    document.getElementById("admQrVerifyBtn")?.addEventListener("click", async () => {
      const ref = (document.getElementById("admQrInput")?.value || "").trim();
      const out = document.getElementById("admQrResult");
      if (!ref) { out.innerHTML = ""; return; }
      try {
        const res = await fetch(`/api/receipts/verify/${encodeURIComponent(ref)}`);
        const data = await res.json();
        if (!res.ok || !data.verified) {
          out.innerHTML = `<div class="result-banner danger"><strong>✕ Invalid Receipt:</strong> ${esc(data.error || "Not found.")}</div>`;
          return;
        }
        out.innerHTML = `<div class="result-banner success"><strong>✓ Verified Authentic Receipt</strong> — ${esc(data.receiptId)} · ${esc(data.transactionRef)} · <span class="mono">${esc(data.registrationNumber)}</span> (${esc(data.slotId)}) · Paid <strong>₹${Number(data.totalCharges).toFixed(2)}</strong> via ${esc(data.paymentMethod)}</div>`;
      } catch (e) {
        out.innerHTML = `<div class="result-banner danger">${esc(e.message)}</div>`;
      }
    });

    document.getElementById("admOverrideForm")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const reg = document.getElementById("admOverrideReg").value.trim();
      const reason = document.getElementById("admOverrideReason").value.trim();
      try {
        const res = await API.exitOverride(reg, reason);
        showMsg(`Override completed: released ${res.releasedSlot}.`, "warning");
        document.getElementById("admOverrideForm").reset();
        await loadAuditLog();
      } catch (err) {
        showMsg(err.message, "error");
      }
    });

    // Activate new admin extension pages cleanly alongside existing app.js pages
    document.querySelectorAll("[data-ext-page]").forEach(btn => {
      btn.addEventListener("click", async () => {
        const target = btn.dataset.extPage;
        document.querySelectorAll(".nav-item").forEach(b => b.classList.toggle("active", b === btn));
        document.querySelectorAll(".page-view").forEach(v => v.classList.toggle("active", v.id === `page-${target}`));
        const titles = { users: "User Management", payments: "Payment Management", audit: "Security Audit Log" };
        document.getElementById("pageTitle").textContent = titles[target] || "Admin";
        if (target === "users") await loadAdminUsers();
        if (target === "payments") await loadAdminPayments();
        if (target === "audit") await loadAuditLog();
      });
    });

    // Clear ext-page highlight when clicking original nav items
    document.querySelectorAll(".nav-item[data-page]").forEach(btn => {
      btn.addEventListener("click", () => {
        document.querySelectorAll("[data-ext-page]").forEach(b => b.classList.remove("active"));
      });
    });
  });
})();
