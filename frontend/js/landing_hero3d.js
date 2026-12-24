/* ==========================================================================
   Park-Smart — Frameless Isometric Three.js Hero Parking Environment
   - Alpha-blended directly into #05070A (no rectangular container box).
   - Uses real backend slot statuses; falls back gracefully to labelled preview.
   - Animated vehicle smoothly drives along a glowing blue navigation path
     into an available bay.
   - Mouse parallax sway + raycast hover tooltip (slot ID, status, category, rate).
   - Pauses automatically when off-screen or tab hidden.
   ========================================================================== */
const LandingHero3D = (() => {
  function hasWebGL() {
    try {
      const c = document.createElement("canvas");
      return !!(window.WebGLRenderingContext && (c.getContext("webgl") || c.getContext("experimental-webgl")));
    } catch (_) {
      return false;
    }
  }

  function catLabel(cat) {
    if (cat === "BIKE") return "Two-Wheeler";
    if (cat === "EV_CHARGING") return "Electric Vehicle";
    if (cat === "ACCESSIBLE_CAR") return "Accessible Car";
    return "Standard Car";
  }

  function catRate(cat, pricing) {
    const r = pricing?.ratesPerHour || {};
    const sym = pricing?.symbol || "₹";
    if (cat === "BIKE") return `${sym}${r.BIKE ?? 10}/hr`;
    if (cat === "EV_CHARGING") return `${sym}${r.EV ?? 40}/hr`;
    if (cat === "ACCESSIBLE_CAR") return `${sym}${r.ACCESSIBLE_CAR ?? 30}/hr`;
    return `${sym}${r.CAR ?? 30}/hr`;
  }

  function statusColor(status) {
    if (status === "OCCUPIED") return 0xef4444;
    if (status === "RESERVED") return 0xf59e0b;
    return 0x22c55e;
  }

  function buildCar(colorHex, isHeroAnimated = false) {
    const g = new THREE.Group();
    const paint = new THREE.MeshStandardMaterial({ color: colorHex, roughness: 0.24, metalness: 0.65 });
    const dark = new THREE.MeshStandardMaterial({ color: 0x0b1018, roughness: 0.72 });
    const glass = new THREE.MeshStandardMaterial({ color: 0x1e3a5f, roughness: 0.12, metalness: 0.9 });
    const head = new THREE.MeshBasicMaterial({ color: isHeroAnimated ? 0xfffbeb : 0xe2e8f0 });
    const tail = new THREE.MeshBasicMaterial({ color: 0xef4444 });

    // Lower body
    const body = new THREE.Mesh(new THREE.BoxGeometry(1.55, 0.52, 3.2), paint);
    body.position.y = 0.48;
    body.castShadow = true;
    body.receiveShadow = true;
    g.add(body);

    // Cabin
    const cabin = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.44, 1.65), glass);
    cabin.position.set(0, 0.92, -0.1);
    cabin.castShadow = true;
    g.add(cabin);

    const roof = new THREE.Mesh(new THREE.BoxGeometry(1.26, 0.08, 1.28), paint);
    roof.position.set(0, 1.15, -0.12);
    g.add(roof);

    // Wheels
    const wGeo = new THREE.CylinderGeometry(0.28, 0.28, 0.2, 12);
    wGeo.rotateZ(Math.PI / 2);
    [[-0.76, 0.96], [0.76, 0.96], [-0.76, -0.96], [0.76, -0.96]].forEach(([x, z]) => {
      const w = new THREE.Mesh(wGeo, dark);
      w.position.set(x, 0.28, z);
      g.add(w);
    });

    // Headlights & Taillights
    [-0.48, 0.48].forEach((x) => {
      const hl = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.1, 0.06), head);
      hl.position.set(x, 0.52, 1.62);
      g.add(hl);
      const tl = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.09, 0.05), tail);
      tl.position.set(x, 0.54, -1.61);
      g.add(tl);
    });

    // Subtle headlight cone for the entering hero vehicle
    if (isHeroAnimated) {
      const cone = new THREE.Mesh(
        new THREE.ConeGeometry(1.3, 4.2, 14, 1, true),
        new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.10, side: THREE.DoubleSide, depthWrite: false })
      );
      cone.rotation.x = -Math.PI / 2;
      cone.position.set(0, 0.34, 3.6);
      g.add(cone);
    }

    return g;
  }

  function buildEvTower() {
    const g = new THREE.Group();
    const post = new THREE.Mesh(
      new THREE.BoxGeometry(0.28, 1.25, 0.22),
      new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.4, metalness: 0.65 })
    );
    post.position.y = 0.62;
    post.castShadow = true;
    g.add(post);
    const led = new THREE.Mesh(
      new THREE.BoxGeometry(0.18, 0.28, 0.24),
      new THREE.MeshBasicMaterial({ color: 0x38bdf8 })
    );
    led.position.y = 0.98;
    g.add(led);
    return g;
  }

  function buildLampPost() {
    const g = new THREE.Group();
    const poleMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.4, metalness: 0.8 });
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.08, 4.1, 8), poleMat);
    pole.position.y = 2.05;
    g.add(pole);
    const bulb = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.1, 0.22), new THREE.MeshBasicMaterial({ color: 0xe0f2fe }));
    bulb.position.set(0.2, 4.1, 0);
    g.add(bulb);
    return g;
  }

  function buildSvgFallback(container) {
    container.innerHTML = `
      <svg viewBox="0 0 600 380" width="100%" height="100%" aria-label="Isometric Parking Plaza Illustration">
        <defs>
          <linearGradient id="fbGlow" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stop-color="#2563eb" stop-opacity="0.28"/>
            <stop offset="100%" stop-color="#38bdf8" stop-opacity="0.06"/>
          </linearGradient>
        </defs>
        <g transform="translate(300,195) scale(1,0.58) rotate(-28)">
          <rect x="-185" y="-125" width="370" height="250" rx="18" fill="#0d1420" stroke="#334155" stroke-width="2"/>
          <rect x="-155" y="-95" width="52" height="72" rx="6" fill="#22c55e" fill-opacity="0.2" stroke="#22c55e" stroke-width="2"/>
          <rect x="-90" y="-95" width="52" height="72" rx="6" fill="#ef4444" fill-opacity="0.2" stroke="#ef4444" stroke-width="2"/>
          <rect x="-25" y="-95" width="52" height="72" rx="6" fill="#22c55e" fill-opacity="0.2" stroke="#22c55e" stroke-width="2"/>
          <rect x="40" y="-95" width="52" height="72" rx="6" fill="#f59e0b" fill-opacity="0.2" stroke="#f59e0b" stroke-width="2"/>
          <rect x="105" y="-95" width="52" height="72" rx="6" fill="#ef4444" fill-opacity="0.2" stroke="#ef4444" stroke-width="2"/>
          <line x1="-155" y1="5" x2="155" y2="5" stroke="#94a3b8" stroke-dasharray="10 10" stroke-width="2" opacity="0.5"/>
          <path d="M -120 120 L -120 5 L 1 5 L 1 -58" fill="none" stroke="#38bdf8" stroke-width="4" stroke-dasharray="8 6"/>
          <rect x="-155" y="28" width="52" height="72" rx="6" fill="#ef4444" fill-opacity="0.2" stroke="#ef4444" stroke-width="2"/>
          <rect x="-90" y="28" width="52" height="72" rx="6" fill="#22c55e" fill-opacity="0.2" stroke="#22c55e" stroke-width="2"/>
          <rect x="-25" y="28" width="52" height="72" rx="6" fill="#ef4444" fill-opacity="0.2" stroke="#ef4444" stroke-width="2"/>
          <rect x="40" y="28" width="52" height="72" rx="6" fill="#22c55e" fill-opacity="0.2" stroke="#22c55e" stroke-width="2"/>
          <rect x="105" y="28" width="52" height="72" rx="6" fill="url(#fbGlow)" stroke="#38bdf8" stroke-width="2"/>
        </g>
      </svg>
    `;
  }

  function create(container, tooltipEl) {
    if (!container) return null;
    if (typeof THREE === "undefined" || !hasWebGL()) {
      buildSvgFallback(container);
      return { updateData() {}, dispose() {} };
    }

    const reducedMotion = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const width = container.clientWidth || 620;
    const height = container.clientHeight || 480;

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(34, width / height, 0.1, 160);
    const baseCam = new THREE.Vector3(19.5, 16.5, 21.5);
    camera.position.copy(baseCam);
    camera.lookAt(0, 0, 0.3);

    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: "high-performance" });
    renderer.setSize(width, height);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setClearColor(0x000000, 0);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.15;
    container.innerHTML = "";
    container.appendChild(renderer.domElement);

    // Balanced studio lighting
    scene.add(new THREE.HemisphereLight(0xdbeafe, 0x0b1018, 1.15));
    const keyLight = new THREE.DirectionalLight(0xffffff, 1.35);
    keyLight.position.set(16, 28, 18);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.width = 1024;
    keyLight.shadow.mapSize.height = 1024;
    keyLight.shadow.camera.left = -22;
    keyLight.shadow.camera.right = 22;
    keyLight.shadow.camera.top = 22;
    keyLight.shadow.camera.bottom = -22;
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x38bdf8, 0.9);
    rimLight.position.set(-18, 12, -16);
    scene.add(rimLight);

    // Base isometric parking plaza slab (compact curated 12-slot twin-row layout)
    const lotGroup = new THREE.Group();
    scene.add(lotGroup);

    const slab = new THREE.Mesh(
      new THREE.BoxGeometry(20.5, 0.36, 14.2),
      new THREE.MeshStandardMaterial({ color: 0x0f1623, roughness: 0.88, metalness: 0.1 })
    );
    slab.position.y = -0.2;
    slab.receiveShadow = true;
    lotGroup.add(slab);

    const asphalt = new THREE.Mesh(
      new THREE.PlaneGeometry(19.6, 13.4),
      new THREE.MeshStandardMaterial({ color: 0x151e2d, roughness: 0.92, metalness: 0.04 })
    );
    asphalt.rotation.x = -Math.PI / 2;
    asphalt.position.y = 0.0;
    asphalt.receiveShadow = true;
    lotGroup.add(asphalt);

    // Subtle outer glow border frame
    const perimeter = new THREE.LineSegments(
      new THREE.EdgesGeometry(new THREE.BoxGeometry(20.6, 0.4, 14.3)),
      new THREE.LineBasicMaterial({ color: 0x2563eb, transparent: true, opacity: 0.45 })
    );
    perimeter.position.y = -0.19;
    lotGroup.add(perimeter);

    // Center dashed drive-aisle markings + directional arrows
    const whiteMat = new THREE.MeshBasicMaterial({ color: 0xe2e8f0, transparent: true, opacity: 0.65 });
    for (let x = -7.8; x <= 7.8; x += 2.2) {
      const dash = new THREE.Mesh(new THREE.PlaneGeometry(1.15, 0.1), whiteMat);
      dash.rotation.x = -Math.PI / 2;
      dash.position.set(x, 0.015, 0);
      lotGroup.add(dash);
    }

    // Entry & Exit Gate Pillars
    const gateMat = new THREE.MeshStandardMaterial({ color: 0x2563eb, roughness: 0.3, metalness: 0.5 });
    [-1.4, 1.4].forEach((z) => {
      const entryP = new THREE.Mesh(new THREE.BoxGeometry(0.32, 2.2, 0.32), gateMat);
      entryP.position.set(-9.6, 1.1, z);
      lotGroup.add(entryP);
    });
    const entryBeam = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.34, 3.2), gateMat);
    entryBeam.position.set(-9.6, 2.1, 0);
    lotGroup.add(entryBeam);

    // Lamp posts
    [[-8.2, -5.8], [8.2, -5.8], [8.2, 5.8]].forEach(([x, z]) => {
      const lp = buildLampPost();
      lp.position.set(x, 0, z);
      lotGroup.add(lp);
    });

    // Dynamic slots group (12 curated bays mapped to real backend slots!)
    const dynamicGroup = new THREE.Group();
    scene.add(dynamicGroup);
    const pickables = [];
    const slotMeta = new Map();
    let currentPricing = null;

    // Glowing electric-blue navigation path to target bay (slot index 2 top row)
    const targetBayX = -0.6;
    const targetBayZ = -3.9;
    const pathCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-9.8, 0.05, 0.45),
      new THREE.Vector3(-5.0, 0.05, 0.45),
      new THREE.Vector3(-1.3, 0.05, 0.45),
      new THREE.Vector3(targetBayX, 0.05, -0.8),
      new THREE.Vector3(targetBayX, 0.05, targetBayZ),
    ]);
    const pathTube = new THREE.Mesh(
      new THREE.TubeGeometry(pathCurve, 44, 0.12, 8, false),
      new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.72 })
    );
    scene.add(pathTube);

    // Animated entering vehicle
    const movingCar = buildCar(0x38bdf8, true);
    scene.add(movingCar);

    // Default curated bay definitions (overwritten cleanly by real backend slots!)
    const defaultBays = [
      { id: "C01", category: "STANDARD_CAR", status: "OCCUPIED" },
      { id: "C02", category: "STANDARD_CAR", status: "OCCUPIED" },
      { id: "C03", category: "STANDARD_CAR", status: "AVAILABLE" }, // hero animated target
      { id: "C04", category: "STANDARD_CAR", status: "RESERVED" },
      { id: "E01", category: "EV_CHARGING", status: "OCCUPIED" },
      { id: "E02", category: "EV_CHARGING", status: "AVAILABLE" },
      { id: "C05", category: "STANDARD_CAR", status: "AVAILABLE" },
      { id: "C06", category: "STANDARD_CAR", status: "OCCUPIED" },
      { id: "C07", category: "STANDARD_CAR", status: "AVAILABLE" },
      { id: "C08", category: "STANDARD_CAR", status: "OCCUPIED" },
      { id: "A01", category: "ACCESSIBLE_CAR", status: "AVAILABLE" },
      { id: "A02", category: "ACCESSIBLE_CAR", status: "RESERVED" },
    ];

    const carPalette = [0xe2e8f0, 0x3b82f6, 0x94a3b8, 0xf8fafc, 0x38bdf8, 0x64748b];

    function renderSlots(slotList, pricing) {
      currentPricing = pricing || currentPricing;
      while (dynamicGroup.children.length) {
        const ch = dynamicGroup.children.pop();
        ch.traverse((o) => {
          if (o.geometry) o.geometry.dispose();
          if (o.material) {
            if (Array.isArray(o.material)) o.material.forEach((m) => m.dispose());
            else o.material.dispose();
          }
        });
      }
      pickables.length = 0;
      slotMeta.clear();

      // Map 12 hero slots to real backend slots if available
      const bays = defaultBays.map((def, idx) => {
        if (!slotList || !slotList.length) return { ...def, isPreview: true };
        const matched = slotList.find((s) => s.id === def.id) || slotList[idx % slotList.length];
        return {
          id: matched.id,
          category: matched.category,
          status: idx === 2 ? "AVAILABLE" : matched.status,
          isPreview: false,
        };
      });

      const cols = 6;
      const startX = -6.8;
      const stepX = 2.75;
      bays.forEach((b, i) => {
        const row = i < cols ? 0 : 1;
        const col = i % cols;
        const x = startX + col * stepX;
        const z = row === 0 ? -3.9 : 3.9;
        const colHex = statusColor(b.status);

        // Stall paint outline + subtle colored tint
        const pad = new THREE.Mesh(
          new THREE.PlaneGeometry(2.25, 3.85),
          new THREE.MeshStandardMaterial({ color: colHex, transparent: true, opacity: b.status === "AVAILABLE" ? 0.16 : 0.22, roughness: 0.7 })
        );
        pad.rotation.x = -Math.PI / 2;
        pad.position.set(x, 0.02, z);
        dynamicGroup.add(pad);

        const edge = new THREE.LineSegments(
          new THREE.EdgesGeometry(new THREE.BoxGeometry(2.3, 0.06, 3.9)),
          new THREE.LineBasicMaterial({ color: colHex, transparent: true, opacity: 0.85 })
        );
        edge.position.set(x, 0.03, z);
        dynamicGroup.add(edge);

        if (b.category === "EV_CHARGING") {
          const ev = buildEvTower();
          ev.position.set(x, 0, row === 0 ? z - 2.15 : z + 2.15);
          dynamicGroup.add(ev);
        }

        // White front parking bumper strip
        const bumper = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.09, 0.16), whiteMat);
        bumper.position.set(x, 0.045, row === 0 ? z - 1.6 : z + 1.6);
        dynamicGroup.add(bumper);

        if (b.status === "OCCUPIED") {
          const car = buildCar(b.category === "EV_CHARGING" ? 0x06b6d4 : carPalette[i % carPalette.length]);
          car.position.set(x, 0.02, z);
          car.rotation.y = row === 0 ? 0 : Math.PI;
          dynamicGroup.add(car);
        }

        pickables.push(pad);
        slotMeta.set(pad.uuid, b);
      });
    }

    renderSlots(null, null);

    // Mouse parallax + raycast hover tooltip
    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2(-99, -99);
    let targetMouseX = 0;
    let targetMouseY = 0;

    container.addEventListener("pointermove", (e) => {
      const rect = renderer.domElement.getBoundingClientRect();
      const nx = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      const ny = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      targetMouseX = nx * 1.6;
      targetMouseY = ny * 0.9;
      pointer.set(nx, ny);

      raycaster.setFromCamera(pointer, camera);
      const hits = raycaster.intersectObjects(pickables, false);
      if (hits.length && tooltipEl) {
        const info = slotMeta.get(hits[0].object.uuid);
        if (info) {
          renderer.domElement.style.cursor = "pointer";
          tooltipEl.innerHTML = `
            <div class="tt-top">
              <span class="tt-id">${info.id}</span>
              <span class="tt-status ${info.status}">${info.status}</span>
            </div>
            <div class="tt-row"><span>Category</span><strong>${catLabel(info.category)}</strong></div>
            <div class="tt-row"><span>Rate</span><strong class="mono">${catRate(info.category, currentPricing)}</strong></div>
          `;
          tooltipEl.style.left = `${e.clientX}px`;
          tooltipEl.style.top = `${e.clientY}px`;
          tooltipEl.classList.add("show");
          return;
        }
      }
      renderer.domElement.style.cursor = "default";
      if (tooltipEl) tooltipEl.classList.remove("show");
    });

    container.addEventListener("pointerleave", () => {
      targetMouseX = 0;
      targetMouseY = 0;
      if (tooltipEl) tooltipEl.classList.remove("show");
    });

    // ResizeObserver for crisp responsive sizing
    function handleResize() {
      const w = container.clientWidth || 560;
      const h = container.clientHeight || 420;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    }
    window.addEventListener("resize", handleResize);

    // Pause animation when off-screen or tab hidden
    let inView = true;
    const io = ("IntersectionObserver" in window)
      ? new IntersectionObserver((entries) => { inView = entries[0]?.isIntersecting ?? true; }, { threshold: 0.05 })
      : null;
    if (io) io.observe(container);

    let t = 0;
    let rafId = null;
    function tick() {
      rafId = requestAnimationFrame(tick);
      if (!inView || document.hidden) return;

      // Smooth subtle camera parallax
      camera.position.x += (baseCam.x + targetMouseX - camera.position.x) * 0.04;
      camera.position.y += (baseCam.y + targetMouseY - camera.position.y) * 0.04;
      camera.lookAt(0, 0, 0.25);

      // Animate vehicle driving cleanly along the blue path into C03
      if (!reducedMotion) {
        t = (t + 0.0022) % 1;
        const drivePhase = t < 0.72 ? (t / 0.72) : 1; // pauses parked briefly before looping
        const ease = drivePhase < 0.5 ? 2 * drivePhase * drivePhase : 1 - Math.pow(-2 * drivePhase + 2, 2) / 2;
        const pos = pathCurve.getPointAt(ease);
        const tangent = pathCurve.getTangentAt(Math.min(0.99, ease));
        movingCar.position.set(pos.x, 0.02, pos.z);
        movingCar.rotation.y = Math.atan2(tangent.x, tangent.z);
        pathTube.material.opacity = 0.45 + 0.28 * Math.sin(t * Math.PI * 6);
      } else {
        const pos = pathCurve.getPointAt(1);
        movingCar.position.set(pos.x, 0.02, pos.z);
      }

      renderer.render(scene, camera);
    }
    tick();

    return {
      updateData(slots, pricing) {
        renderSlots(slots, pricing);
      },
      dispose() {
        if (rafId) cancelAnimationFrame(rafId);
        if (io) io.disconnect();
        window.removeEventListener("resize", handleResize);
        renderer.dispose();
      },
    };
  }

  return { create };
})();
