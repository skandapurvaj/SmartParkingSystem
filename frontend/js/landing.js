/* ==========================================================================
   Park-Smart — Minimal Public Landing Page Script
   - Fetches real anonymous availability & pricing from the C++ backend
   - Renders an architectural CAD-style double-loaded garage floorplan
   - Realistic metallic overhead vehicle silhouettes with varied paint tones
   - Category filters, zoom, fullscreen, hover tooltips & quick-reserve popover
   ========================================================================== */
(() => {
  const reducedMotion = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  let availability = null;
  let pricing = null;
  let activeFilter = "ALL";
  let selectedSlotId = null;
  let zoom = 1;

  const tooltip = document.getElementById("slotTooltip");
  const popover = document.getElementById("slotPopover");

  // Realistic automotive paint palette (base, highlight, shade)
  const CAR_PAINTS = [
    ["#eef1f5", "#ffffff", "#c5ccd6"], // Pearl White
    ["#c2c9d2", "#e2e7ee", "#8e98a6"], // Metallic Silver
    ["#3b4654", "#647284", "#1f2731"], // Graphite
    ["#1e334d", "#36567e", "#101d2e"], // Midnight Navy
    ["#5e6d7d", "#8796a6", "#3d4955"], // Slate Steel
    ["#5c2d35", "#864652", "#391a20"], // Deep Burgundy
    ["#232830", "#454e5c", "#111419"], // Obsidian Black
  ];

  function esc(s) {
    return String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }

  function hashSlotId(id) {
    let h = 0;
    const str = String(id || "");
    for (let i = 0; i < str.length; i++) h = (h * 31 + str.charCodeAt(i)) >>> 0;
    return h;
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

  // Sculpted, realistic overhead vehicle SVG (metallic sheen, mirrors, glass canopy)
  function topViewGraphic(slot) {
    const { id, category: cat, status } = slot;

    if (status === "AVAILABLE") {
      if (cat === "EV_CHARGING") {
        return `<span class="bay-mark" title="EV Charging Bay">
          <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M13 2L4 14h7l-1 8 9-12h-7l1-8z"/></svg>
        </span>`;
      }
      if (cat === "ACCESSIBLE_CAR") {
        return `<span class="bay-mark" title="Accessible Bay">
          <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="5" r="2"/><path d="M12 8v5h4l2 4.5"/><path d="M9.5 11.5a5 5 0 1 0 6 7"/></svg>
        </span>`;
      }
      return "";
    }

    if (status === "RESERVED") {
      return `<span class="bay-rsv-badge">RSV</span>`;
    }

    const paintIdx = hashSlotId(id) % CAR_PAINTS.length;
    const [base, hi, dark] = cat === "EV_CHARGING" ? ["#e6edf5", "#ffffff", "#b8c7d8"] : CAR_PAINTS[paintIdx];
    const gid = `cg_${esc(id).replace(/[^a-zA-Z0-9]/g, "")}`;

    if (cat === "BIKE") {
      return `
        <svg class="bay-bike-svg" viewBox="0 0 36 74" aria-hidden="true">
          <defs>
            <linearGradient id="${gid}" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" stop-color="${dark}"/>
              <stop offset="45%" stop-color="${hi}"/>
              <stop offset="100%" stop-color="${dark}"/>
            </linearGradient>
          </defs>
          <rect x="14" y="4" width="8" height="15" rx="4" fill="#181d24"/>
          <rect x="14" y="55" width="8" height="15" rx="4" fill="#181d24"/>
          <path d="M4 21 Q18 16 32 21" stroke="#334155" stroke-width="3" stroke-linecap="round" fill="none"/>
          <circle cx="4" cy="21" r="2" fill="#0f172a"/>
          <circle cx="32" cy="21" r="2" fill="#0f172a"/>
          <path d="M12 17 Q18 12 24 17 L25 38 Q24 54 18 58 Q12 54 11 38 Z" fill="url(#${gid})" stroke="${dark}" stroke-width="0.8"/>
          <rect x="13" y="34" width="10" height="16" rx="4" fill="#1e242d"/>
          <rect x="15" y="13" width="6" height="3" rx="1.5" fill="#fef3c7" opacity="0.9"/>
        </svg>`;
    }

    // Sleek overhead sedan / coupe proportions
    return `
      <svg class="bay-car-svg" viewBox="0 0 48 92" aria-hidden="true">
        <defs>
          <linearGradient id="${gid}" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stop-color="${dark}"/>
            <stop offset="28%" stop-color="${base}"/>
            <stop offset="50%" stop-color="${hi}"/>
            <stop offset="75%" stop-color="${base}"/>
            <stop offset="100%" stop-color="${dark}"/>
          </linearGradient>
          <linearGradient id="${gid}_g" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#334155"/>
            <stop offset="35%" stop-color="#111827"/>
            <stop offset="100%" stop-color="#0b1220"/>
          </linearGradient>
        </defs>
        <!-- Wing mirrors -->
        <path d="M6 31 L2 33.5 L3 36.5 L7.5 35 Z" fill="${dark}"/>
        <path d="M42 31 L46 33.5 L45 36.5 L40.5 35 Z" fill="${dark}"/>
        <!-- Sculpted body shell -->
        <path d="M12 4 Q24 1.5 36 4 Q42 6 42.5 14 L43 74 Q42.5 85 35 87.5 Q24 89.5 13 87.5 Q5.5 85 5 74 L5.5 14 Q6 6 12 4 Z"
              fill="url(#${gid})" stroke="rgba(15,23,42,0.28)" stroke-width="0.9"/>
        <!-- Hood character creases -->
        <path d="M14 10 Q14 20 12.5 29" stroke="rgba(255,255,255,0.45)" stroke-width="0.9" fill="none"/>
        <path d="M34 10 Q34 20 35.5 29" stroke="rgba(255,255,255,0.45)" stroke-width="0.9" fill="none"/>
        <!-- Panoramic glass windshield + roof + rear glass -->
        <path d="M10.5 29 Q24 23.5 37.5 29 L36 67 Q24 72 12 67 Z" fill="url(#${gid}_g)"/>
        <!-- Painted roof panel -->
        <path d="M13 38.5 Q24 36.5 35 38.5 L34.5 58 Q24 60 13.5 58 Z" fill="url(#${gid})" opacity="0.96"/>
        <!-- Subtle windshield sky glint -->
        <path d="M13 29.5 Q24 25.5 33 28.5 L30 33.5 Q22 31.5 14.5 33.5 Z" fill="#e2e8f0" opacity="0.22"/>
        <!-- Slim LED headlamps & taillamps -->
        <path d="M9 7.5 Q14 5.5 18 7" stroke="#f8fafc" stroke-width="1.6" stroke-linecap="round" fill="none" opacity="0.88"/>
        <path d="M30 7 Q34 5.5 39 7.5" stroke="#f8fafc" stroke-width="1.6" stroke-linecap="round" fill="none" opacity="0.88"/>
        <path d="M9.5 84.5 Q14 86.2 18.5 85.2" stroke="#dc2626" stroke-width="1.6" stroke-linecap="round" fill="none" opacity="0.82"/>
        <path d="M29.5 85.2 Q34 86.2 38.5 84.5" stroke="#dc2626" stroke-width="1.6" stroke-linecap="round" fill="none" opacity="0.82"/>
        ${cat === "EV_CHARGING" ? `<circle cx="38" cy="21" r="2.2" fill="#0ea5e9"/>` : ""}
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
        <span>${esc(slot.status === "AVAILABLE" ? "Available" : slot.status === "RESERVED" ? "Reserved" : "Occupied")}</span>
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

  function openPopover(slot) {
    if (!popover) return;
    selectedSlotId = slot.id;
    const statusLabel = slot.status === "AVAILABLE" ? "Available" : slot.status === "RESERVED" ? "Reserved" : "Occupied";
    const cta = slot.status === "AVAILABLE"
      ? `<a href="/login" class="btn btn-navy btn-sm pop-cta">Sign In to Reserve →</a>`
      : `<button type="button" class="tool-btn pop-cta" id="popDismissBtn">Close</button>`;

    popover.innerHTML = `
      <div class="pop-head">
        <strong>Space ${esc(slot.id)}</strong>
        <button type="button" class="pop-close" id="popCloseBtn" aria-label="Close">×</button>
      </div>
      <div class="pop-meta"><span>Status</span><strong>${esc(statusLabel)}</strong></div>
      <div class="pop-meta"><span>Category</span><strong>${esc(categoryName(slot.category))}</strong></div>
      <div class="pop-meta"><span>Rate</span><strong>${esc(rateForCategory(slot.category))}</strong></div>
      ${cta}
    `;
    popover.classList.add("open");
    popover.setAttribute("aria-hidden", "false");
    document.getElementById("popCloseBtn")?.addEventListener("click", closePopover);
    document.getElementById("popDismissBtn")?.addEventListener("click", closePopover);
    document.querySelectorAll(".bay").forEach((b) => b.classList.toggle("selected", b.dataset.slot === slot.id));
  }

  function closePopover() {
    selectedSlotId = null;
    if (popover) {
      popover.classList.remove("open");
      popover.setAttribute("aria-hidden", "true");
    }
    document.querySelectorAll(".bay.selected").forEach((b) => b.classList.remove("selected"));
  }

  function renderBayHtml(s, isDemo6) {
    const dim = activeFilter !== "ALL" && s.category !== activeFilter ? "dimmed" : "";
    const sel = selectedSlotId === s.id ? "selected" : "";
    const lbl = s.status === "AVAILABLE" ? "Available" : (s.status === "RESERVED" ? "Reserved" : "Occupied");
    return `
      <button type="button" class="bay ${esc(s.status)} ${dim} ${sel}"
              data-slot="${esc(s.id)}"
              aria-label="Space ${esc(s.id)}, ${esc(categoryName(s.category))}, ${esc(lbl)}">
        <span class="bay-id">${esc(s.id)}</span>
        <span class="bay-graphic">${topViewGraphic(s)}</span>
      </button>
    `;
  }

  function renderMap() {
    const surface = document.getElementById("lotSurface");
    if (!surface) return;
    const slots = availability?.slots || [];
    if (!slots.length) {
      surface.innerHTML = `<div style="text-align:center;padding:48px 16px;color:#475569;font-size:14px;">Loading parking layout…</div>`;
      return;
    }

    const isDemo6 = availability.activeConfig === "demo6";
    const totalCount = availability.totalSlots || slots.length;
    const cleanTitle = `Smart Parking Plaza · ${totalCount} ${totalCount === 1 ? "Space" : "Spaces"}`;

    const zones = {};
    slots.forEach((s) => {
      if (!zones[s.zone]) zones[s.zone] = [];
      zones[s.zone].push(s);
    });
    const zoneKeys = Object.keys(zones).sort();

    let html = `
      <div class="gate-strip">
        <span class="gate-marker entry">↓ Entry</span>
        <span>${esc(cleanTitle)}</span>
        <span class="gate-marker exit">Exit ↑</span>
      </div>
    `;

    // Pair facing zones across one shared asphalt driving aisle (double-loaded garage)
    for (let i = 0; i < zoneKeys.length; i += 2) {
      const zTop = zoneKeys[i];
      const topSlots = zones[zTop];
      const topFree = topSlots.filter((x) => x.status === "AVAILABLE").length;

      const zBot = zoneKeys[i + 1];
      const botSlots = zBot ? zones[zBot] : null;
      const botFree = botSlots ? botSlots.filter((x) => x.status === "AVAILABLE").length : 0;

      html += `
        <div class="deck-block">
          <div class="zone-strip">
            <span>Zone ${esc(zTop)} · ${esc(categoryName(topSlots[0].category))}</span>
            <span class="zone-count">${topFree} / ${topSlots.length} open</span>
          </div>
          <div class="stall-row face-down ${isDemo6 ? "demo6" : ""}" style="--cols:${topSlots.length};">
            ${topSlots.map((s) => renderBayHtml(s, isDemo6)).join("")}
          </div>
          <div class="drive-aisle">
            <span class="aisle-arrow">← Driving Lane</span>
            <span class="aisle-arrow">Driving Lane →</span>
          </div>
          ${botSlots ? `
            <div class="stall-row face-up ${isDemo6 ? "demo6" : ""}" style="--cols:${botSlots.length};">
              ${botSlots.map((s) => renderBayHtml(s, isDemo6)).join("")}
            </div>
            <div class="zone-strip bottom">
              <span>Zone ${esc(zBot)} · ${esc(categoryName(botSlots[0].category))}</span>
              <span class="zone-count">${botFree} / ${botSlots.length} open</span>
            </div>
          ` : ""}
        </div>
      `;
    }

    surface.innerHTML = html;
    surface.querySelectorAll(".bay").forEach((btn) => {
      const slot = slots.find((x) => x.id === btn.dataset.slot);
      if (!slot) return;
      btn.addEventListener("pointermove", (e) => showTooltip(e, slot));
      btn.addEventListener("pointerleave", hideTooltip);
      btn.addEventListener("click", () => {
        hideTooltip();
        openPopover(slot);
      });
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
    const nav = document.getElementById("navbar");
    const onScroll = () => nav?.classList.toggle("scrolled", window.scrollY > 12);
    window.addEventListener("scroll", onScroll, { passive: true });
    onScroll();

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

    document.querySelectorAll("[data-filter]").forEach((btn) => {
      btn.addEventListener("click", () => {
        document.querySelectorAll("[data-filter]").forEach((b) => b.classList.remove("active"));
        btn.classList.add("active");
        activeFilter = btn.dataset.filter;
        closePopover();
        renderMap();
      });
    });

    const wrap = document.getElementById("mapScaleWrap");
    const applyZoom = () => { if (wrap) wrap.style.transform = `scale(${zoom.toFixed(2)})`; };
    document.getElementById("zoomInBtn")?.addEventListener("click", () => { zoom = Math.min(1.25, zoom + 0.1); applyZoom(); });
    document.getElementById("zoomOutBtn")?.addEventListener("click", () => { zoom = Math.max(0.75, zoom - 0.1); applyZoom(); });
    document.getElementById("zoomResetBtn")?.addEventListener("click", () => { zoom = 1; applyZoom(); closePopover(); });

    const card = document.getElementById("mapCard");
    const fsBtn = document.getElementById("fullscreenBtn");
    fsBtn?.addEventListener("click", () => {
      if (!document.fullscreenElement) card?.requestFullscreen?.();
      else document.exitFullscreen?.();
    });
    document.addEventListener("fullscreenchange", () => {
      if (fsBtn) fsBtn.textContent = document.fullscreenElement ? "Exit Fullscreen" : "Fullscreen";
    });

    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") closePopover();
    });

    loadData();
    setInterval(() => {
      if (!document.hidden) loadData();
    }, 15000);
  });
})();
