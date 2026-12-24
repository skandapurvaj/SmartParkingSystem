/* ==========================================================================
   Park-Smart — Minimal Public Landing Page Script
   - Fetches real anonymous availability & pricing from the C++ backend
   - Animated counters, smooth scroll reveals, mobile menu
   - Interactive top-down parking map with realistic vehicle graphics,
     category filters, zoom, fullscreen, and hover tooltips
   ========================================================================== */
(() => {
  const reducedMotion = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  let availability = null;
  let pricing = null;
  let activeFilter = "ALL";
  let zoom = 1;

  const tooltip = document.getElementById("slotTooltip");

  function esc(s) {
    return String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }

  function categoryName(cat) {
    if (cat === "BIKE") return "Two-Wheeler";
    if (cat === "EV_CHARGING") return "Electric Vehicle";
    if (cat === "ACCESSIBLE_CAR") return "Accessible Car";
    return "Standard Car";
  }

  function rateForCategory(cat) {
    const r = pricing?.ratesPerHour || {};
    const sym = pricing?.symbol || "₹";
    if (cat === "BIKE") return `${sym}${r.BIKE ?? 10}/hr`;
    if (cat === "EV_CHARGING") return `${sym}${r.EV ?? 40}/hr`;
    if (cat === "ACCESSIBLE_CAR") return `${sym}${r.ACCESSIBLE_CAR ?? 30}/hr`;
    return `${sym}${r.CAR ?? 30}/hr`;
  }

  // Clean, realistic top-view SVG vehicle silhouettes
  function topViewVehicle(cat, status) {
    if (status === "AVAILABLE") {
      if (cat === "EV_CHARGING") {
        return `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="#16a34a" stroke-width="2" aria-hidden="true"><path d="M13 2L4 14h7l-1 8 9-12h-7l1-8z"/></svg>`;
      }
      if (cat === "ACCESSIBLE_CAR") {
        return `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="#16a34a" stroke-width="1.9" aria-hidden="true"><circle cx="12" cy="5" r="2"/><path d="M12 8v5h4l2 4.5"/><path d="M9.5 11.5a5 5 0 1 0 6 7"/></svg>`;
      }
      return "";
    }

    if (status === "RESERVED") {
      return `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="#d97706" stroke-width="2" aria-hidden="true"><circle cx="12" cy="12" r="8"/><polyline points="12 7.5 12 12 15 13.8"/></svg>`;
    }

    // Occupied: realistic top-view vehicle silhouette
    if (cat === "BIKE") {
      return `
        <svg viewBox="0 0 28 54" width="22" height="42" aria-hidden="true">
          <rect x="10" y="3" width="8" height="12" rx="4" fill="#1e293b"/>
          <rect x="10" y="39" width="8" height="12" rx="4" fill="#1e293b"/>
          <line x1="4" y1="13" x2="24" y2="13" stroke="#475569" stroke-width="2.5" stroke-linecap="round"/>
          <rect x="8" y="12" width="12" height="28" rx="6" fill="#0b1f3a"/>
          <rect x="10" y="22" width="8" height="13" rx="3" fill="#334155"/>
        </svg>`;
    }

    const bodyFill = cat === "EV_CHARGING" ? "#0b1f3a" : (cat === "ACCESSIBLE_CAR" ? "#1e3a8a" : "#334155");
    const roofFill = cat === "EV_CHARGING" ? "#1e3a5f" : (cat === "ACCESSIBLE_CAR" ? "#2563eb" : "#475569");
    return `
      <svg viewBox="0 0 38 66" width="28" height="48" aria-hidden="true">
        <rect x="1" y="11" width="4" height="11" rx="2" fill="#0f172a"/>
        <rect x="33" y="11" width="4" height="11" rx="2" fill="#0f172a"/>
        <rect x="1" y="44" width="4" height="11" rx="2" fill="#0f172a"/>
        <rect x="33" y="44" width="4" height="11" rx="2" fill="#0f172a"/>
        <rect x="4" y="3" width="30" height="60" rx="10" fill="${bodyFill}"/>
        <rect x="7" y="15" width="24" height="10" rx="3" fill="#94a3b8" opacity="0.55"/>
        <rect x="8" y="25" width="22" height="20" rx="4" fill="${roofFill}"/>
        <rect x="8" y="45" width="22" height="7" rx="2.5" fill="#94a3b8" opacity="0.45"/>
        <rect x="7" y="3.5" width="7" height="2.2" rx="1" fill="#fef08a"/>
        <rect x="24" y="3.5" width="7" height="2.2" rx="1" fill="#fef08a"/>
        <rect x="8" y="60.5" width="6" height="2" rx="1" fill="#ef4444"/>
        <rect x="24" y="60.5" width="6" height="2" rx="1" fill="#ef4444"/>
      </svg>`;
  }

  function animateNumber(el, target) {
    if (!el) return;
    const end = Number(target) || 0;
    const start = Number(el.dataset.val || 0);
    el.dataset.val = String(end);
    if (reducedMotion || start === end) {
      el.textContent = String(end);
      return;
    }
    const t0 = performance.now();
    const dur = 600;
    const tick = (now) => {
      const p = Math.min(1, (now - t0) / dur);
      const eased = 1 - Math.pow(1 - p, 3);
      el.textContent = String(Math.round(start + (end - start) * eased));
      if (p < 1) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }

  function showTooltip(e, slot) {
    if (!tooltip) return;
    tooltip.innerHTML = `
      <div class="tt-head">
        <span>${esc(slot.id)}</span>
        <span>${esc(slot.status)}</span>
      </div>
      <div class="tt-row"><span>Category</span><strong>${esc(categoryName(slot.category))}</strong></div>
      <div class="tt-row"><span>Rate</span><strong>${esc(rateForCategory(slot.category))}</strong></div>
    `;
    tooltip.style.left = `${e.clientX}px`;
    tooltip.style.top = `${e.clientY}px`;
    tooltip.classList.add("show");
  }

  function hideTooltip() {
    tooltip?.classList.remove("show");
  }

  function renderMap() {
    const surface = document.getElementById("lotSurface");
    if (!surface) return;
    const slots = availability?.slots || [];
    if (!slots.length) {
      surface.innerHTML = `<div style="text-align:center;padding:48px 16px;color:#64748b;font-size:14px;">Loading parking layout…</div>`;
      return;
    }

    const isDemo6 = availability.activeConfig === "demo6";
    const zones = {};
    slots.forEach((s) => {
      if (!zones[s.zone]) zones[s.zone] = [];
      zones[s.zone].push(s);
    });

    const zoneKeys = Object.keys(zones).sort();
    let html = `
      <div class="gate-strip">
        <span>↓ Entry</span>
        <span>${esc(availability.lotName || "Park-Smart Facility")}</span>
        <span>Exit ↑</span>
      </div>
    `;

    zoneKeys.forEach((z, idx) => {
      const zSlots = zones[z];
      const freeCount = zSlots.filter((x) => x.status === "AVAILABLE").length;
      html += `
        <div>
          <div class="zone-title">
            <span>Zone ${esc(z)} · ${esc(categoryName(zSlots[0].category))}</span>
            <span>${freeCount} of ${zSlots.length} available</span>
          </div>
          <div class="slot-row ${isDemo6 ? "demo6" : ""}">
            ${zSlots.map((s) => {
              const dim = activeFilter !== "ALL" && s.category !== activeFilter ? "dimmed" : "";
              const lbl = s.status === "AVAILABLE" ? "Open" : (s.status === "RESERVED" ? "Reserved" : "Occupied");
              return `
                <button type="button" class="bay ${esc(s.status)} ${dim}"
                        data-slot="${esc(s.id)}"
                        aria-label="Slot ${esc(s.id)}, ${esc(categoryName(s.category))}, ${esc(lbl)}">
                  <span class="bay-id">${esc(s.id)}</span>
                  <span class="bay-graphic">${topViewVehicle(s.category, s.status)}</span>
                  <span class="bay-tag">${esc(lbl)}</span>
                </button>
              `;
            }).join("")}
          </div>
        </div>
      `;
      if (idx === 0 || idx === 2 || (isDemo6 && idx === 0)) {
        html += `<div class="drive-lane"><span>← Driving Lane</span><span>→</span></div>`;
      }
    });

    surface.innerHTML = html;
    surface.querySelectorAll(".bay").forEach((btn) => {
      const slot = slots.find((x) => x.id === btn.dataset.slot);
      if (!slot) return;
      btn.addEventListener("pointermove", (e) => showTooltip(e, slot));
      btn.addEventListener("pointerleave", hideTooltip);
      btn.addEventListener("focus", () => {
        const r = btn.getBoundingClientRect();
        showTooltip({ clientX: r.left + r.width / 2, clientY: r.top }, slot);
      });
      btn.addEventListener("blur", hideTooltip);
    });
  }

  function renderRates() {
    const r = pricing?.ratesPerHour || {};
    const sym = pricing?.symbol || "₹";
    document.getElementById("rateBike").innerHTML = `${esc(sym)}${r.BIKE ?? 10}<span>/hr</span>`;
    document.getElementById("rateCar").innerHTML = `${esc(sym)}${r.CAR ?? 30}<span>/hr</span>`;
    document.getElementById("rateEv").innerHTML = `${esc(sym)}${r.EV ?? 40}<span>/hr</span>`;
    document.getElementById("rateAcc").innerHTML = `${esc(sym)}${r.ACCESSIBLE_CAR ?? 30}<span>/hr</span>`;
  }

  async function loadData() {
    try {
      const [availRes, priceRes] = await Promise.all([
        fetch("/api/public/availability", { cache: "no-store" }),
        fetch("/api/public/pricing", { cache: "no-store" }),
      ]);
      if (availRes.ok) {
        availability = await availRes.json();
        animateNumber(document.getElementById("countTotal"), availability.totalSlots);
        animateNumber(document.getElementById("countAvailable"), availability.availableSlots);
        animateNumber(document.getElementById("countOccupied"), availability.occupiedSlots);
        animateNumber(document.getElementById("countReserved"), availability.reservedSlots);
      }
      if (priceRes.ok) {
        pricing = await priceRes.json();
        renderRates();
      }
      renderMap();
    } catch (_) {
      renderMap();
    }
  }

  document.addEventListener("DOMContentLoaded", () => {
    // Navbar scroll border
    const nav = document.getElementById("navbar");
    const onScroll = () => nav?.classList.toggle("scrolled", window.scrollY > 12);
    window.addEventListener("scroll", onScroll, { passive: true });
    onScroll();

    // Mobile drawer
    const burger = document.getElementById("navBurger");
    const menu = document.getElementById("mobileMenu");
    burger?.addEventListener("click", () => {
      const open = menu.classList.toggle("open");
      burger.setAttribute("aria-expanded", String(open));
    });
    menu?.querySelectorAll("a").forEach((a) => {
      a.addEventListener("click", () => {
        menu.classList.remove("open");
        burger?.setAttribute("aria-expanded", "false");
      });
    });

    // Gentle fade-in reveals
    const fades = document.querySelectorAll(".fade-in");
    if (reducedMotion || !("IntersectionObserver" in window)) {
      fades.forEach((f) => f.classList.add("visible"));
    } else {
      const io = new IntersectionObserver((entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.classList.add("visible");
            io.unobserve(entry.target);
          }
        });
      }, { threshold: 0.12 });
      fades.forEach((f) => io.observe(f));
    }

    // Category filters
    document.querySelectorAll("[data-filter]").forEach((btn) => {
      btn.addEventListener("click", () => {
        document.querySelectorAll("[data-filter]").forEach((b) => b.classList.remove("active"));
        btn.classList.add("active");
        activeFilter = btn.dataset.filter;
        renderMap();
      });
    });

    // Zoom & Fullscreen controls
    const wrap = document.getElementById("mapScaleWrap");
    const applyZoom = () => { if (wrap) wrap.style.transform = `scale(${zoom.toFixed(2)})`; };
    document.getElementById("zoomInBtn")?.addEventListener("click", () => { zoom = Math.min(1.25, zoom + 0.1); applyZoom(); });
    document.getElementById("zoomOutBtn")?.addEventListener("click", () => { zoom = Math.max(0.75, zoom - 0.1); applyZoom(); });
    document.getElementById("zoomResetBtn")?.addEventListener("click", () => { zoom = 1; applyZoom(); });

    const card = document.getElementById("mapCard");
    const fsBtn = document.getElementById("fullscreenBtn");
    fsBtn?.addEventListener("click", () => {
      if (!document.fullscreenElement) card?.requestFullscreen?.();
      else document.exitFullscreen?.();
    });
    document.addEventListener("fullscreenchange", () => {
      if (fsBtn) fsBtn.textContent = document.fullscreenElement ? "Exit Fullscreen" : "Fullscreen";
    });

    loadData();
    setInterval(() => {
      if (!document.hidden) loadData();
    }, 15000);
  });
})();
