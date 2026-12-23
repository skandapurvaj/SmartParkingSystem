/* Reusable Three.js Interactive 3D Parking Lot Map (Park-Smart 2.0)
 * - Uses REAL backend slot arrays (never fake independent parking data).
 * - Distinct status colors: Green=Available, Red=Occupied, Yellow=Reserved, Blue=My Slot.
 * - Distinct procedural models for Standard Car, Bike, EV (+ charging towers), Accessible.
 * - Automatic 2D HTML grid fallback if WebGL is unsupported.
 */
const ParkMap3D = (() => {
  function hasWebGL() {
    try {
      const c = document.createElement("canvas");
      return !!(window.WebGLRenderingContext && (c.getContext("webgl") || c.getContext("experimental-webgl")));
    } catch (_) {
      return false;
    }
  }

  function statusHex(slot) {
    if (slot.isMine) return 0x3b82f6;
    if (slot.occupied) return 0xef4444;
    if (slot.reserved) return 0xf59e0b;
    return 0x10b981;
  }

  function makeLabelSprite(text, bgColor = "#0f172a", fgColor = "#ffffff") {
    const canvas = document.createElement("canvas");
    canvas.width = 192;
    canvas.height = 64;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = bgColor;
    ctx.beginPath();
    ctx.roundRect ? ctx.roundRect(6, 6, 180, 52, 12) : ctx.fillRect(6, 6, 180, 52);
    ctx.fill();
    ctx.fillStyle = fgColor;
    ctx.font = "bold 28px Consolas, monospace";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(text, 96, 34);
    const tex = new THREE.CanvasTexture(canvas);
    const mat = new THREE.SpriteMaterial({ map: tex, transparent: true });
    const sprite = new THREE.Sprite(mat);
    sprite.scale.set(2.1, 0.7, 1);
    return sprite;
  }

  function buildVehicleMesh(category, isMine, seedIdx = 0) {
    const g = new THREE.Group();
    const carPalette = [0xf8fafc, 0x38bdf8, 0xfb7185, 0xa78bfa, 0xfbbf24, 0x94a3b8, 0x34d399];
    const paintColor = isMine ? 0x3b82f6 : (category === "EV_CHARGING" ? 0x06b6d4 : (category === "ACCESSIBLE_CAR" ? 0x818cf8 : (category === "BIKE" ? 0xf97316 : carPalette[seedIdx % carPalette.length])));
    const bodyMat = new THREE.MeshStandardMaterial({ color: paintColor, roughness: 0.25, metalness: 0.62 });
    const darkMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.7 });
    const glassMat = new THREE.MeshStandardMaterial({ color: 0x38bdf8, roughness: 0.15, metalness: 0.85, transparent: true, opacity: 0.72 });
    const lightMat = new THREE.MeshBasicMaterial({ color: 0xfef08a });

    if (category === "BIKE") {
      const frame = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.55, 1.85), bodyMat);
      frame.position.y = 0.58;
      frame.castShadow = true;
      g.add(frame);
      const seat = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.16, 0.9), darkMat);
      seat.position.set(0, 0.88, -0.15);
      g.add(seat);
      const handle = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.08, 0.08), darkMat);
      handle.position.set(0, 1.02, 0.6);
      g.add(handle);
      const wGeo = new THREE.CylinderGeometry(0.32, 0.32, 0.16, 14);
      wGeo.rotateZ(Math.PI / 2);
      [-0.65, 0.65].forEach((z) => {
        const w = new THREE.Mesh(wGeo, darkMat);
        w.position.set(0, 0.32, z);
        g.add(w);
      });
      return g;
    }

    // Car / EV / Accessible procedural sedan/SUV
    const chassis = new THREE.Mesh(new THREE.BoxGeometry(1.75, 0.62, 3.6), bodyMat);
    chassis.position.y = 0.55;
    chassis.castShadow = true;
    chassis.receiveShadow = true;
    g.add(chassis);

    const cabin = new THREE.Mesh(new THREE.BoxGeometry(1.48, 0.54, 1.9), glassMat);
    cabin.position.set(0, 1.08, -0.12);
    cabin.castShadow = true;
    g.add(cabin);

    const roof = new THREE.Mesh(new THREE.BoxGeometry(1.44, 0.08, 1.55), bodyMat);
    roof.position.set(0, 1.37, -0.12);
    g.add(roof);

    const wGeo = new THREE.CylinderGeometry(0.33, 0.33, 0.24, 14);
    wGeo.rotateZ(Math.PI / 2);
    [[-0.86, 1.1], [0.86, 1.1], [-0.86, -1.1], [0.86, -1.1]].forEach(([x, z]) => {
      const w = new THREE.Mesh(wGeo, darkMat);
      w.position.set(x, 0.33, z);
      g.add(w);
    });

    [-0.55, 0.55].forEach((x) => {
      const hl = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.14, 0.06), lightMat);
      hl.position.set(x, 0.6, 1.81);
      g.add(hl);
    });

    return g;
  }

  function buildEvCharger() {
    const g = new THREE.Group();
    const post = new THREE.Mesh(
      new THREE.BoxGeometry(0.34, 1.45, 0.26),
      new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.4, metalness: 0.6 })
    );
    post.position.y = 0.72;
    post.castShadow = true;
    g.add(post);
    const glow = new THREE.Mesh(
      new THREE.BoxGeometry(0.24, 0.26, 0.28),
      new THREE.MeshBasicMaterial({ color: 0x22d3ee })
    );
    glow.position.y = 1.15;
    g.add(glow);
    return g;
  }

  function createFallback2D(container, slots, onSelect) {
    const grid = document.createElement("div");
    grid.className = "fallback-2d-grid";
    grid.style.cssText = "display:grid;grid-template-columns:repeat(auto-fill,minmax(98px,1fr));gap:8px;padding:14px;background:#0f172a;border-radius:12px;";
    slots.forEach((s) => {
      const bg = s.isMine ? "#2563eb" : (s.occupied ? "#dc2626" : (s.reserved ? "#d97706" : "#059669"));
      const btn = document.createElement("button");
      btn.type = "button";
      btn.style.cssText = `background:${bg};color:#fff;border:0;border-radius:9px;padding:10px 6px;cursor:pointer;font-weight:700;font-size:12px;`;
      btn.innerHTML = `${s.id}<div style="font-size:10px;opacity:.9;font-weight:500;">${s.category.replace("_", " ")}</div><div style="font-size:10px;">${s.isMine ? "YOUR SLOT" : s.status}</div>`;
      btn.addEventListener("click", () => onSelect && onSelect(s));
      grid.appendChild(btn);
    });
    container.innerHTML = `<div style="font-size:12px;color:#94a3b8;margin-bottom:8px;">2D Map Fallback (WebGL unavailable on this device)</div>`;
    container.appendChild(grid);
  }

  function create(container, options = {}) {
    if (!container) return null;
    const previewMode = !!options.previewMode;
    const onSelectSlot = options.onSelectSlot || (() => {});
    let currentSlots = [];
    let filters = { category: "ALL", status: "ALL" };

    if (typeof THREE === "undefined" || !hasWebGL()) {
      return {
        isFallback: true,
        updateSlots(slots) {
          currentSlots = slots || [];
          const filtered = applyFilters(currentSlots, filters);
          createFallback2D(container, filtered, onSelectSlot);
        },
        setFilters(f) {
          filters = { ...filters, ...f };
          createFallback2D(container, applyFilters(currentSlots, filters), onSelectSlot);
        },
        setView() {},
        toggleFullscreen() {},
        dispose() {},
      };
    }

    container.innerHTML = "";
    const width = container.clientWidth || 720;
    const height = container.clientHeight || (previewMode ? 360 : 480);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x0d182e);
    scene.fog = new THREE.FogExp2(0x0d182e, 0.011);

    const camera = new THREE.PerspectiveCamera(42, width / height, 0.1, 280);
    const defaultPos = previewMode ? { x: 26, y: 18, z: 28 } : { x: 0, y: 26, z: 32 };
    camera.position.set(defaultPos.x, defaultPos.y, defaultPos.z);

    const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
    renderer.setSize(width, height);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.18;
    container.appendChild(renderer.domElement);

    const controls = (typeof THREE.OrbitControls !== "undefined")
      ? new THREE.OrbitControls(camera, renderer.domElement)
      : null;
    if (controls) {
      controls.enableDamping = true;
      controls.dampingFactor = 0.07;
      controls.maxPolarAngle = Math.PI / 2 - 0.08;
      controls.minDistance = 8;
      controls.maxDistance = 80;
      controls.autoRotate = previewMode;
      controls.autoRotateSpeed = 0.7;
    }

    // Studio Lighting (bright key + cool rim + soft hemisphere)
    const hemi = new THREE.HemisphereLight(0xe0f2fe, 0x1e293b, 1.15);
    scene.add(hemi);
    const dir = new THREE.DirectionalLight(0xffffff, 1.35);
    dir.position.set(20, 38, 24);
    dir.castShadow = true;
    dir.shadow.mapSize.width = 1024;
    dir.shadow.mapSize.height = 1024;
    dir.shadow.camera.left = -40;
    dir.shadow.camera.right = 40;
    dir.shadow.camera.top = 40;
    dir.shadow.camera.bottom = -40;
    scene.add(dir);
    const rim = new THREE.DirectionalLight(0x38bdf8, 0.75);
    rim.position.set(-28, 18, -22);
    scene.add(rim);

    // Groups
    const staticGroup = new THREE.Group();
    const slotGroup = new THREE.Group();
    scene.add(staticGroup);
    scene.add(slotGroup);

    const pickables = [];
    const slotByMeshUuid = new Map();

    function applyFilters(slots, flt) {
      return (slots || []).filter((s) => {
        const mc = flt.category === "ALL" || s.category === flt.category;
        const ms = flt.status === "ALL" || s.status === flt.status || (flt.status === "MINE" && s.isMine);
        return mc && ms;
      });
    }

    function clearGroup(g) {
      while (g.children.length) {
        const ch = g.children.pop();
        ch.traverse((obj) => {
          if (obj.geometry && obj.geometry.dispose) obj.geometry.dispose();
          if (obj.material) {
            if (Array.isArray(obj.material)) obj.material.forEach((m) => m.dispose && m.dispose());
            else obj.material.dispose && obj.material.dispose();
          }
        });
      }
    }

    function rebuildScene(slots) {
      clearGroup(staticGroup);
      clearGroup(slotGroup);
      pickables.length = 0;
      slotByMeshUuid.clear();

      if (!slots || !slots.length) return;

      // Determine grid dimensions from backend row/col
      let maxRow = 0, maxCol = 0;
      slots.forEach((s) => {
        if ((s.row ?? 0) > maxRow) maxRow = s.row;
        if ((s.col ?? 0) > maxCol) maxCol = s.col;
      });

      const cellW = 3.2;
      const cellD = 5.8;
      const lotW = Math.max(18, (maxCol + 1) * cellW + 8);
      const lotD = Math.max(16, (maxRow + 1) * cellD + 9);

      // Architectural Grid Apron
      const outerGrid = new THREE.GridHelper(lotW + 50, 32, 0x1d4ed8, 0x1e293b);
      outerGrid.position.y = -0.18;
      staticGroup.add(outerGrid);

      // Asphalt ground
      const ground = new THREE.Mesh(
        new THREE.PlaneGeometry(lotW + 8, lotD + 8),
        new THREE.MeshStandardMaterial({ color: 0x263244, roughness: 0.88, metalness: 0.08 })
      );
      ground.rotation.x = -Math.PI / 2;
      ground.receiveShadow = true;
      staticGroup.add(ground);

      // Perimeter glowing curb
      const border = new THREE.Mesh(
        new THREE.BoxGeometry(lotW + 1.4, 0.28, lotD + 1.4),
        new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.72 })
      );
      border.position.y = -0.12;
      staticGroup.add(border);

      // Entry / Exit Gate arch
      const gateZ = lotD / 2 + 0.5;
      const pillarMat = new THREE.MeshStandardMaterial({ color: 0x2563eb, roughness: 0.35, metalness: 0.4 });
      [-3.5, 3.5].forEach((gx) => {
        const p = new THREE.Mesh(new THREE.BoxGeometry(0.6, 3.2, 0.6), pillarMat);
        p.position.set(gx, 1.6, gateZ);
        p.castShadow = true;
        staticGroup.add(p);
      });
      const beam = new THREE.Mesh(new THREE.BoxGeometry(7.8, 0.65, 0.7), pillarMat);
      beam.position.set(0, 3.1, gateZ);
      staticGroup.add(beam);
      const gateLbl = makeLabelSprite("ENTRY / EXIT", "#1d4ed8", "#ffffff");
      gateLbl.position.set(0, 4.15, gateZ);
      gateLbl.scale.set(4.5, 1.1, 1);
      staticGroup.add(gateLbl);

      // Dashed drive-aisle lane markings between rows
      const dashMat = new THREE.MeshBasicMaterial({ color: 0x94a3b8, transparent: true, opacity: 0.45 });
      for (let r = 0; r < maxRow; r++) {
        const laneZ = ((r + 0.5) - maxRow / 2) * cellD;
        for (let dx = -lotW / 2 + 2; dx < lotW / 2 - 2; dx += 3.2) {
          const dash = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 0.16), dashMat);
          dash.rotation.x = -Math.PI / 2;
          dash.position.set(dx, 0.02, laneZ);
          staticGroup.add(dash);
        }
      }

      // Corner LED parking lamp posts
      const poleMat = new THREE.MeshStandardMaterial({ color: 0x475569, metalness: 0.7, roughness: 0.35 });
      const lampGlowMat = new THREE.MeshBasicMaterial({ color: 0xe0f2fe });
      [
        [-lotW / 2 + 0.8, -lotD / 2 + 0.8],
        [lotW / 2 - 0.8, -lotD / 2 + 0.8],
        [-lotW / 2 + 0.8, lotD / 2 - 0.8],
        [lotW / 2 - 0.8, lotD / 2 - 0.8],
      ].forEach(([lx, lz]) => {
        const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.14, 5.2, 8), poleMat);
        pole.position.set(lx, 2.6, lz);
        pole.castShadow = true;
        staticGroup.add(pole);
        const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.18, 0.55), lampGlowMat);
        lamp.position.set(lx, 5.25, lz);
        staticGroup.add(lamp);
      });

      // Draw each real backend slot
      const visibleIds = new Set(applyFilters(slots, filters).map((x) => x.id));
      slots.forEach((s, slotIdx) => {
        const r = s.row ?? 0;
        const c = s.col ?? 0;
        const x = (c - maxCol / 2) * cellW;
        const z = (r - maxRow / 2) * cellD;
        const isDimmed = !visibleIds.has(s.id);
        const colHex = statusHex(s);

        const padMat = new THREE.MeshStandardMaterial({
          color: colHex,
          roughness: 0.55,
          metalness: 0.15,
          transparent: true,
          opacity: isDimmed ? 0.12 : (s.isMine ? 0.85 : 0.42),
        });
        const pad = new THREE.Mesh(new THREE.BoxGeometry(2.65, 0.08, 4.4), padMat);
        pad.position.set(x, 0.04, z);
        pad.receiveShadow = true;
        slotGroup.add(pad);

        // Border frame
        const edges = new THREE.LineSegments(
          new THREE.EdgesGeometry(new THREE.BoxGeometry(2.72, 0.1, 4.46)),
          new THREE.LineBasicMaterial({ color: colHex, transparent: true, opacity: isDimmed ? 0.15 : 0.95 })
        );
        edges.position.set(x, 0.05, z);
        slotGroup.add(edges);

        // EV Charging tower marker
        if (s.category === "EV_CHARGING") {
          const charger = buildEvCharger();
          charger.position.set(x, 0, z - 2.45);
          slotGroup.add(charger);
        }

        // Accessible blue badge marker on floor
        if (s.category === "ACCESSIBLE_CAR") {
          const accBadge = new THREE.Mesh(
            new THREE.PlaneGeometry(0.9, 0.9),
            new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: isDimmed ? 0.15 : 0.8 })
          );
          accBadge.rotation.x = -Math.PI / 2;
          accBadge.position.set(x, 0.095, z + 1.55);
          slotGroup.add(accBadge);
        }

        // Slot ID sprite
        if (!isDimmed && (!previewMode || slots.length <= 12)) {
          const lbl = makeLabelSprite(s.id, s.isMine ? "#2563eb" : "#0f172a", "#f8fafc");
          lbl.position.set(x, 0.55, z + 2.0);
          lbl.scale.set(1.4, 0.45, 1);
          slotGroup.add(lbl);
        }

        // 3D Vehicle when occupied
        if (s.occupied && !isDimmed) {
          const veh = buildVehicleMesh(s.category, !!s.isMine, slotIdx);
          veh.position.set(x, 0.08, z);
          slotGroup.add(veh);
        }

        pickables.push(pad);
        slotByMeshUuid.set(pad.uuid, s);
      });

      // Set comfortable camera distance for lot size
      if (!previewMode && controls) {
        controls.target.set(0, 0, 0);
      }
    }

    // Raycasting for clickable slots
    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    let pointerDownPos = { x: 0, y: 0 };

    renderer.domElement.addEventListener("pointermove", (e) => {
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);
      const hits = raycaster.intersectObjects(pickables, false);
      renderer.domElement.style.cursor = hits.length ? "pointer" : "grab";
    });
    renderer.domElement.addEventListener("pointerdown", (e) => {
      pointerDownPos = { x: e.clientX, y: e.clientY };
    });
    renderer.domElement.addEventListener("pointerup", (e) => {
      if (Math.hypot(e.clientX - pointerDownPos.x, e.clientY - pointerDownPos.y) > 6) return;
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);
      const hits = raycaster.intersectObjects(pickables, false);
      if (hits.length) {
        const slot = slotByMeshUuid.get(hits[0].object.uuid);
        if (slot) onSelectSlot(slot);
      }
    });

    function onResize() {
      const w = container.clientWidth || 640;
      const h = container.clientHeight || (previewMode ? 360 : 480);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    }
    window.addEventListener("resize", onResize);

    let rafId = null;
    function animate() {
      rafId = requestAnimationFrame(animate);
      if (controls) controls.update();
      renderer.render(scene, camera);
    }
    animate();

    return {
      isFallback: false,
      updateSlots(slots) {
        currentSlots = slots || [];
        rebuildScene(currentSlots);
      },
      setFilters(f) {
        filters = { ...filters, ...f };
        rebuildScene(currentSlots);
      },
      setView(mode) {
        if (mode === "top") {
          camera.position.set(0, 44, 0.01);
        } else if (mode === "perspective") {
          camera.position.set(22, 22, 30);
        } else {
          camera.position.set(defaultPos.x, defaultPos.y, defaultPos.z);
        }
        if (controls) {
          controls.target.set(0, 0, 0);
          controls.update();
        }
      },
      toggleFullscreen() {
        if (!document.fullscreenElement) container.requestFullscreen?.();
        else document.exitFullscreen?.();
      },
      dispose() {
        if (rafId) cancelAnimationFrame(rafId);
        window.removeEventListener("resize", onResize);
        renderer.dispose();
      },
    };
  }

  return { create };
})();
