/* ==========================================================================
   Park-Smart Landing Page Interactive Controller
   - Session-once <=2s intro animation (skippable + reduced-motion safe)
   - Navbar glass scroll + active section spy + mobile drawer
   - Real backend data fetch (/api/public/availability & /api/public/pricing)
     with skeleton loaders, Render cold-start retry, and animated counters
   - Interactive anonymous Parking Map preview (filters, iso/top-down, zoom, tooltip)
   - Scroll-triggered reveals & animated road timeline car
   ========================================================================== */
(() => {
  const reducedMotion = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  let lastAvailability = null;
  let lastPricing = null;
  let mapFilter = "ALL";
  let mapMode = "isometric";
  let mapZoom = 1;
  let hero3D = null;

  const tooltip = document.getElementById("slotTooltip");

  function esc(s) {
    return String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }

  function catLabel(cat) {
    if (cat === "BIKE") return "Two-Wheeler";
    if (cat === "EV_CHARGING") return "Electric Vehicle";
    if (cat === "ACCESSIBLE_CAR") return "Accessible Car";
    return "Standard Car";
  }

  function catShort(cat) {
    if (cat === "BIKE") return "BIKE";
    if (cat === "EV_CHARGING") return "EV";
    if (cat === "ACCESSIBLE_CAR") return "ACC";
    return "CAR";
  }

  function catRate(cat) {
    const r = lastPricing?.ratesPerHour || {};
    const sym = lastPricing?.symbol || "₹";
    if (cat === "BIKE") return `${sym}${r.BIKE ?? 10}/hr`;
    if (cat === "EV_CHARGING") return `${sym}${r.EV ?? 40}/hr`;
    if (cat === "ACCESSIBLE_CAR") return `${sym}${r.ACCESSIBLE_CAR ?? 30}/hr`;
    return `${sym}${r.CAR ?? 30}/hr`;
  }

  /* ---------- 1. Cinematic Intro (max 2s, once per browser session) ---------- */
  function initIntro() {
    const overlay = document.getElementById("introOverlay");
    if (!overlay) return;
    if (reducedMotion || sessionStorage.getItem("ps_intro_seen") === "1") {
      overlay.remove();
      return;
    }
    const dismiss = () => {
      sessionStorage.setItem("ps_intro_seen", "1");
      overlay.classList.add("hidden");
      setTimeout(() => overlay.remove(), 500);
    };
    document.getElementById("introSkipBtn")?.addEventListener("click", dismiss);
    setTimeout(dismiss, 1850);
  }

  /* ---------- 2. Navbar Scroll Glass + Active Spy + Mobile Drawer ---------- */
  function initNavbar() {
    const nav = document.getElementById("navbar");
    const burger = document.getElementById("navBurger");
    const drawer = document.getElementById("mobileDrawer");

    const onScroll = () => {
      nav.classList.toggle("scrolled", window.scrollY > 28);
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    onScroll();

    burger?.addEventListener("click", () => {
      const open = drawer.classList.toggle("open");
      burger.setAttribute("aria-expanded", String(open));
    });
    drawer?.querySelectorAll("a").forEach((a) => {
      a.addEventListener("click", () => {
        drawer.classList.remove("open");
        burger?.setAttribute("aria-expanded", "false");
      });
    });

    // Active section indicator
    const sections = ["home", "features", "how", "parking-map", "technology"]
      .map((id) => document.getElementById(id))
      .filter(Boolean);
    const links = Array.from(document.querySelectorAll(".nav-link"));

    if ("IntersectionObserver" in window) {
      const spy = new IntersectionObserver((entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            const id = entry.target.id;
            links.forEach((l) => l.classList.toggle("active", l.getAttribute("href") === `#${id}`));
          }
        });
      }, { rootMargin: "-40% 0px -50% 0px" });
      sections.forEach((s) => spy.observe(s));
    }
  }

  /* ---------- 3. Scroll-Triggered Reveals ---------- */
  function initReveals() {
    const els = document.querySelectorAll(".reveal");
    if (reducedMotion || !("IntersectionObserver" in window)) {
      els.forEach((el) => el.classList.add("visible"));
      return;
    }
    const io = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting) {
          entry.target.classList.add("visible");
          io.unobserve(entry.target);
        }
      });
    }, { threshold: 0.12 });
    els.forEach((el) => io.observe(el));
  }

  /* ---------- 4. Animated Number Counters ---------- */
  function animateCounter(el, target) {
    if (!el) return;
    const end = Number(target) || 0;
    const start = Number(el.dataset.val || 0);
    el.dataset.val = String(end);
    if (reducedMotion || start === end) {
      el.textContent = String(end);
      return;
    }
    const dur = 680;
    const t0 = performance.now();
    function step(now) {
      const p = Math.min(1, (now - t0) / dur);
      const eased = 1 - Math.pow(1 - p, 3);
      el.textContent = String(Math.round(start + (end - start) * eased));
      if (p < 1) requestAnimationFrame(step);
    }
    requestAnimationFrame(step);
  }

  /* ---------- 5. How It Works Timeline Animated Car ---------- */
  function initTimeline() {
    const items = Array.from(document.querySelectorAll(".step-item"));
    const car = document.getElementById("roadCar");
    const prog = document.getElementById("roadProgress");
    const positions = [12.5, 37.5, 62.5, 87.5];

    function activate(idx) {
      items.forEach((it, i) => it.classList.toggle("active", i === idx));
      if (car) car.style.left = `${positions[idx]}%`;
      if (prog) prog.style.width = `${positions[idx]}%`;
    }

    items.forEach((item, idx) => {
      item.addEventListener("mouseenter", () => activate(idx));
      item.addEventListener("click", () => activate(idx));
      item.addEventListener("focus", () => activate(idx));
    });

    // Subtle auto-progression when section enters view
    const section = document.getElementById("how");
    let stepIdx = 0;
    let started = false;
    if (section && !reducedMotion && "IntersectionObserver" in window) {
      const io = new IntersectionObserver((entries) => {
        if (entries[0].isIntersecting && !started) {
          started = true;
          const timer = setInterval(() => {
            stepIdx = (stepIdx + 1) % 4;
            activate(stepIdx);
            if (stepIdx === 3) clearInterval(timer);
          }, 1500);
        }
      }, { threshold: 0.35 });
      io.observe(section);
    }
  }

  /* ---------- 6. Interactive Anonymous Parking Map Preview ---------- */
  function showSlotTooltip(e, slot) {
    if (!tooltip) return;
    tooltip.innerHTML = `
      <div class="tt-top">
        <span class="tt-id">${esc(slot.id)}</span>
        <span class="tt-status ${esc(slot.status)}">${esc(slot.status)}</span>
      </div>
      <div class="tt-row"><span>Category</span><strong>${esc(catLabel(slot.category))}</strong></div>
      <div class="tt-row"><span>Distance</span><strong class="mono">${slot.distanceFromEntrance ?? "-"}m</strong></div>
      <div class="tt-row"><span>Rate</span><strong class="mono">${esc(catRate(slot.category))}</strong></div>
    `;
    tooltip.style.left = `${e.clientX}px`;
    tooltip.style.top = `${e.clientY}px`;
    tooltip.classList.add("show");
  }

  function hideSlotTooltip() {
    tooltip?.classList.remove("show");
  }

  function renderMapPreview() {
    const lotEl = document.getElementById("previewMapLot");
    if (!lotEl) return;
    const slots = lastAvailability?.slots || [];
    if (!slots.length) {
      lotEl.innerHTML = `<div style="text-align:center;color:var(--muted);padding:44px 16px;font-size:13.5px;">Waiting for live parking bay data from backend…</div>`;
      return;
    }

    const isDemo6 = lastAvailability.activeConfig === "demo6";
    const zones = {};
    slots.forEach((s) => {
      if (!zones[s.zone]) zones[s.zone] = [];
      zones[s.zone].push(s);
    });

    const zoneKeys = Object.keys(zones).sort();
    let html = `
      <div class="map-gate-bar">
        <span>↓ Entrance</span>
        <span>${esc(lastAvailability.lotName || "Park-Smart Plaza")}</span>
        <span>Exit ↑</span>
      </div>
    `;

    zoneKeys.forEach((z, idx) => {
      const zSlots = zones[z];
      html += `
        <div>
          <div class="map-zone-lbl">Zone ${esc(z)} · ${esc(catLabel(zSlots[0].category))}</div>
          <div class="map-row-grid ${isDemo6 ? "demo6" : ""}">
            ${zSlots.map((s) => {
              const dim = mapFilter !== "ALL" && s.category !== mapFilter ? "dimmed" : "";
              return `
                <button type="button" class="map-slot ${esc(s.status)} ${dim}"
                        data-slot-id="${esc(s.id)}"
                        aria-label="Slot ${esc(s.id)}, ${esc(catLabel(s.category))}, ${esc(s.status)}">
                  <span class="map-slot-id">${esc(s.id)}</span>
                  <span class="map-slot-cat">${esc(catShort(s.category))}</span>
                </button>
              `;
            }).join("")}
          </div>
        </div>
      `;
      if (idx < zoneKeys.length - 1) {
        html += `<div class="map-aisle">← DRIVE AISLE →</div>`;
      }
    });

    lotEl.innerHTML = html;
    lotEl.querySelectorAll(".map-slot").forEach((btn) => {
      const slot = slots.find((x) => x.id === btn.dataset.slotId);
      if (!slot) return;
      btn.addEventListener("pointermove", (e) => showSlotTooltip(e, slot));
      btn.addEventListener("pointerleave", hideSlotTooltip);
      btn.addEventListener("focus", (e) => {
        const r = btn.getBoundingClientRect();
        showSlotTooltip({ clientX: r.left + r.width / 2, clientY: r.top }, slot);
      });
      btn.addEventListener("blur", hideSlotTooltip);
    });
  }

  function initMapControls() {
    const stage = document.getElementById("previewMapStage");
    document.querySelectorAll("[data-map-filter]").forEach((btn) => {
      btn.addEventListener("click", () => {
        document.querySelectorAll("[data-map-filter]").forEach((b) => b.classList.remove("active"));
        btn.classList.add("active");
        mapFilter = btn.dataset.mapFilter;
        renderMapPreview();
      });
    });

    const viewBtn = document.getElementById("mapViewToggleBtn");
    viewBtn?.addEventListener("click", () => {
      mapMode = mapMode === "isometric" ? "topdown" : "isometric";
      stage.classList.toggle("isometric", mapMode === "isometric");
      stage.classList.toggle("topdown", mapMode === "topdown");
      viewBtn.textContent = mapMode === "isometric" ? "Top-Down" : "Isometric";
    });

    const applyZoom = () => stage?.style.setProperty("--map-zoom", String(mapZoom.toFixed(2)));
    document.getElementById("mapZoomInBtn")?.addEventListener("click", () => { mapZoom = Math.min(1.4, mapZoom + 0.15); applyZoom(); });
    document.getElementById("mapZoomOutBtn")?.addEventListener("click", () => { mapZoom = Math.max(0.65, mapZoom - 0.15); applyZoom(); });
    document.getElementById("mapZoomResetBtn")?.addEventListener("click", () => { mapZoom = 1; applyZoom(); });
  }

  /* ---------- 7. Pricing Renderer ---------- */
  function renderPricing() {
    const rates = lastPricing?.ratesPerHour || {};
    const sym = lastPricing?.symbol || "₹";
    const bikeEl = document.getElementById("rateBike");
    const carEl = document.getElementById("rateCar");
    const evEl = document.getElementById("rateEv");
    const accEl = document.getElementById("rateAcc");
    if (bikeEl) bikeEl.innerHTML = `${esc(sym)}${rates.BIKE ?? 10} <span>/ hr</span>`;
    if (carEl) carEl.innerHTML = `${esc(sym)}${rates.CAR ?? 30} <span>/ hr</span>`;
    if (evEl) evEl.innerHTML = `${esc(sym)}${rates.EV ?? 40} <span>/ hr</span>`;
    if (accEl) accEl.innerHTML = `${esc(sym)}${rates.ACCESSIBLE_CAR ?? 30} <span>/ hr</span>`;
  }

  /* ---------- 8. Fetch Real Backend Data (with Skeleton + Cold-Start Retry) ---------- */
  async function fetchLiveData() {
    const conn = document.getElementById("statsConn");
    try {
      const [availRes, priceRes] = await Promise.all([
        fetch("/api/public/availability", { cache: "no-store" }),
        fetch("/api/public/pricing", { cache: "no-store" }),
      ]);
      if (!availRes.ok) throw new Error(`HTTP ${availRes.status}`);
      lastAvailability = await availRes.json();
      if (priceRes.ok) lastPricing = await priceRes.json();

      animateCounter(document.getElementById("statTotal"), lastAvailability.totalSlots);
      animateCounter(document.getElementById("statAvail"), lastAvailability.availableSlots);
      animateCounter(document.getElementById("statOcc"), lastAvailability.occupiedSlots);
      animateCounter(document.getElementById("statRes"), lastAvailability.reservedSlots);

      if (conn) {
        conn.className = "stats-conn online";
        conn.innerHTML = `<span class="live-dot"></span> Live · ${esc(lastAvailability.lotName || "Connected")}`;
      }

      const heroBadge = document.getElementById("hero3DBadge");
      if (heroBadge) heroBadge.textContent = "Live backend synced · Hover a slot";

      renderPricing();
      renderMapPreview();
      hero3D?.updateData(lastAvailability.slots, lastPricing);
    } catch (err) {
      if (conn) {
        conn.className = "stats-conn error";
        conn.innerHTML = `Backend waking up (Render cold start) <button type="button" class="retry-btn" id="statsRetryBtn">Retry</button>`;
        document.getElementById("statsRetryBtn")?.addEventListener("click", fetchLiveData);
      }
      const heroBadge = document.getElementById("hero3DBadge");
      if (heroBadge) heroBadge.textContent = "Illustrative 3D preview · Reconnecting…";
    }
  }

  /* ---------- Bootstrap ---------- */
  document.addEventListener("DOMContentLoaded", () => {
    initIntro();
    initNavbar();
    initReveals();
    initTimeline();
    initMapControls();

    hero3D = LandingHero3D.create(document.getElementById("hero3DCanvas"), tooltip);
    fetchLiveData();
    setInterval(() => {
      if (!document.hidden) fetchLiveData();
    }, 15000);
  });
})();
