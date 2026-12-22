/* Live Data Structure Visualizer
 * Renders ACTUAL backend structures and operation traces returned by C++.
 */
const DSVisualizer = (() => {
  let lastHeapData = null;
  let lastHeapTrace = null;
  let traceIndex = -1;
  let playTimer = null;

  function esc(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  /* ---------- 1. Hash Table Visualizer ---------- */
  function renderHashTable(data, highlightTrace = null) {
    const m = data.metrics || {};
    document.getElementById("vizHashMetrics").innerHTML = `
      <div class="kpi-card" style="padding:14px;">
        <div><div class="kpi-label">Load Factor (n / m)</div><div class="kpi-value" style="font-size:22px;">${Number(m.loadFactor || 0).toFixed(2)}</div><div class="kpi-meta">${m.elementCount || 0} keys / ${m.bucketCount || 0} buckets</div></div>
        <div class="kpi-icon blue">#</div>
      </div>
      <div class="kpi-card" style="padding:14px;">
        <div><div class="kpi-label">Collisions Tracked</div><div class="kpi-value" style="font-size:22px;">${m.activeCollisionNodes || 0}</div><div class="kpi-meta">Max chain length: ${m.maxChainLength || 0}</div></div>
        <div class="kpi-icon amber">⚡</div>
      </div>
      <div class="kpi-card" style="padding:14px;">
        <div><div class="kpi-label">Avg Search Comps</div><div class="kpi-value" style="font-size:22px;">${Number(m.averageSearchComparisons || 0).toFixed(2)}</div><div class="kpi-meta">Avg O(1) · Worst O(n)</div></div>
        <div class="kpi-icon green">🔍</div>
      </div>
    `;

    let highlightBucket = -1;
    let foundNodeIdx = -1;
    const visitedNodes = new Set();

    const traceBox = document.getElementById("vizHashTraceBox");
    if (highlightTrace && highlightTrace.steps && highlightTrace.steps.length) {
      traceBox.style.display = "block";
      highlightTrace.steps.forEach((s) => {
        if (s.action === "HASH") highlightBucket = s.indexA;
        if (s.action === "VISIT_NODE") visitedNodes.add(`${s.indexA}:${s.indexB}`);
        if (s.action === "FOUND") foundNodeIdx = s.indexB;
      });
      traceBox.innerHTML = `
        <div class="trace-box">
          <div style="font-weight:700;margin-bottom:6px;color:var(--primary);">
            Trace: ${esc(highlightTrace.summary)} (${Number(highlightTrace.executionMicroseconds || 0).toFixed(1)} µs)
          </div>
          ${highlightTrace.steps.map((s) => `<div class="trace-step active">• [${esc(s.action)}] ${esc(s.description)}</div>`).join("")}
        </div>
      `;
    } else {
      traceBox.style.display = "none";
      traceBox.innerHTML = "";
    }

    const container = document.getElementById("vizHashBuckets");
    const buckets = data.buckets || [];
    container.innerHTML = buckets.map((b) => {
      const isHl = b.bucketIndex === highlightBucket;
      const cls = `ht-bucket-row ${isHl ? "highlight" : ""} ${b.hasCollision ? "collision" : ""}`;
      const chainHtml = b.nodes.length
        ? b.nodes.map((n, idx) => {
            const key = `${b.bucketIndex}:${idx}`;
            const nodeCls = `ds-node ${foundNodeIdx === idx && isHl ? "found" : (visitedNodes.has(key) ? "visited" : "")}`;
            return `
              <div class="${nodeCls}" title="rawHash=${n.rawHash}, slot=${n.parkingSlotId || 'WAITING'}">
                <strong>${esc(n.registrationNumber)}</strong>
                <span class="ds-node-sub">${esc(n.status)}${n.parkingSlotId ? " · " + esc(n.parkingSlotId) : ""} · P${n.priorityValue}</span>
              </div>
              <span class="ds-arrow">→</span>
            `;
          }).join("") + `<span class="ds-null">NULL</span>`
        : `<span class="ds-null">NULL (empty bucket)</span>`;

      return `
        <div class="${cls}">
          <div class="ht-index">
            B[${b.bucketIndex}]
            ${b.hasCollision ? `<div style="font-size:9px;color:#fbbf24;">COLLISION (${b.chainLength})</div>` : ""}
          </div>
          <div class="ht-chain">${chainHtml}</div>
        </div>
      `;
    }).join("");
  }

  /* ---------- 2. Linked-List FIFO Queue Visualizer ---------- */
  function renderQueueVisualizer(data) {
    const container = document.getElementById("vizQueueContainer");
    const queues = data.queues || [];
    container.innerHTML = queues.map((q) => {
      const chain = q.nodes.length
        ? q.nodes.map((n) => `
            <div class="ds-node ${n.isFront ? "front-node" : ""} ${n.isRear ? "rear-node" : ""}">
              <div style="display:flex;gap:5px;align-items:center;">
                <strong>${esc(n.registrationNumber)}</strong>
                ${n.isFront ? `<span class="badge badge-green" style="font-size:9px;padding:1px 5px;">FRONT</span>` : ""}
                ${n.isRear ? `<span class="badge badge-purple" style="font-size:9px;padding:1px 5px;">REAR</span>` : ""}
              </div>
              <span class="ds-node-sub">seq #${n.arrivalSequence} · next → ${n.nextReg ? esc(n.nextReg) : "NULL"}</span>
            </div>
            <span class="ds-arrow">→</span>
          `).join("") + `<span class="ds-null">NULL</span>`
        : `<span class="ds-null">FRONT = NULL | REAR = NULL (Empty Queue)</span>`;

      return `
        <div style="padding:14px;border:1px solid var(--border);border-radius:12px;margin-bottom:12px;background:var(--bg-subtle);">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;flex-wrap:wrap;gap:6px;">
            <div>
              <strong>${esc(q.category)}</strong>
              <span class="badge badge-cyan" style="margin-left:8px;">size = ${q.size}</span>
            </div>
            <div style="font-size:11.5px;color:var(--text-muted);" class="mono">
              Enqueues: ${q.totalEnqueues} · Dequeues: ${q.totalDequeues} · Cancels: ${q.totalCancellations}
            </div>
          </div>
          <div style="display:flex;align-items:center;gap:8px;overflow-x:auto;padding-bottom:4px;">
            ${chain}
          </div>
        </div>
      `;
    }).join("");
  }

  /* ---------- 3. Binary Min-Heap Visualizer (Array + SVG Tree) ---------- */
  function renderHeapForCategory(category) {
    if (!lastHeapData) return;
    const pq = (lastHeapData.priorityQueues || []).find((p) => p.category === category);
    const arrEl = document.getElementById("vizHeapArray");
    const treeEl = document.getElementById("vizHeapTree");

    if (!pq || !pq.heapArrayOrder.length) {
      arrEl.innerHTML = `<span class="ds-null">Heap is empty (0 elements in ${esc(category)})</span>`;
      treeEl.innerHTML = `<div class="empty-state" style="padding:26px;"><div class="empty-state-icon">🌳</div><h4>Empty Binary Min-Heap</h4><p>Fill a category or load the 6-Slot Viva Demo to inspect live heap nodes and parent/child links.</p></div>`;
      return;
    }

    const activeStep = (lastHeapTrace && traceIndex >= 0 && lastHeapTrace.steps)
      ? lastHeapTrace.steps[traceIndex]
      : null;
    const swapA = activeStep ? activeStep.indexA : -1;
    const swapB = activeStep ? activeStep.indexB : -1;

    const nodes = pq.heapArrayOrder;
    arrEl.innerHTML = nodes.map((n) => {
      const isSwap = (n.index === swapA || n.index === swapB);
      return `
        <div class="heap-cell ${n.isRoot ? "root" : ""} ${isSwap ? "swap-active" : ""}">
          <div class="heap-cell-idx">[${n.index}] ${n.isRoot ? "ROOT" : `P: [${n.parentIndex}]`}</div>
          <div class="heap-cell-reg">${esc(n.registrationNumber)}</div>
          <div class="heap-cell-meta">P${n.priorityValue} · seq #${n.arrivalSequence}</div>
          <div class="heap-cell-idx" style="font-size:9.5px;margin-top:2px;">
            L:${n.leftChildIndex ?? "-"} R:${n.rightChildIndex ?? "-"}
          </div>
        </div>
      `;
    }).join("");

    // SVG Complete Binary Tree layout
    const n = nodes.length;
    const depth = Math.floor(Math.log2(n)) + 1;
    const width = Math.max(660, Math.pow(2, depth - 1) * 140);
    const levelH = 92;
    const height = depth * levelH + 34;

    const coords = [];
    for (let i = 0; i < n; i++) {
      const lvl = Math.floor(Math.log2(i + 1));
      const posInLvl = i - (Math.pow(2, lvl) - 1);
      const nodesInLvl = Math.pow(2, lvl);
      const x = ((posInLvl + 0.5) / nodesInLvl) * width;
      const y = 44 + lvl * levelH;
      coords.push({ x, y });
    }

    const isDark = document.documentElement.getAttribute("data-theme") === "dark";
    const lineColor = isDark ? "#475569" : "#94a3b8";
    const textMain = isDark ? "#f8fafc" : "#0f172a";
    const textSub = isDark ? "#cbd5e1" : "#475569";

    let edgesSvg = "";
    for (let i = 0; i < n; i++) {
      const l = 2 * i + 1;
      const r = 2 * i + 2;
      if (l < n) edgesSvg += `<line x1="${coords[i].x}" y1="${coords[i].y}" x2="${coords[l].x}" y2="${coords[l].y}" stroke="${lineColor}" stroke-width="2" />`;
      if (r < n) edgesSvg += `<line x1="${coords[i].x}" y1="${coords[i].y}" x2="${coords[r].x}" y2="${coords[r].y}" stroke="${lineColor}" stroke-width="2" />`;
    }

    let nodesSvg = "";
    for (let i = 0; i < n; i++) {
      const item = nodes[i];
      const { x, y } = coords[i];
      const isRoot = i === 0;
      const isSwap = i === swapA || i === swapB;
      const fill = isSwap ? "#f59e0b" : (isRoot ? "#ef4444" : "#2563eb");
      const bg = isDark ? "#1e293b" : "#ffffff";
      nodesSvg += `
        <g>
          <rect x="${x - 56}" y="${y - 26}" width="112" height="52" rx="11" fill="${bg}" stroke="${fill}" stroke-width="2.5"/>
          <text x="${x}" y="${y - 8}" text-anchor="middle" fill="${textMain}" font-family="Consolas, monospace" font-size="11.5" font-weight="700">${esc(item.registrationNumber)}</text>
          <text x="${x}" y="${y + 8}" text-anchor="middle" fill="${fill}" font-family="Segoe UI, sans-serif" font-size="10.5" font-weight="700">P${item.priorityValue} · seq #${item.arrivalSequence}</text>
          <text x="${x}" y="${y + 21}" text-anchor="middle" fill="${textSub}" font-family="Consolas, monospace" font-size="9.5">idx [${i}]</text>
        </g>
      `;
    }

    treeEl.innerHTML = `<svg viewBox="0 0 ${width} ${height}" width="100%" style="max-width:${width}px;height:auto;">${edgesSvg}${nodesSvg}</svg>`;
  }

  function renderHeapVisualizer(heapData, opsData) {
    lastHeapData = heapData;
    const traces = (opsData && opsData.recentTraces) ? opsData.recentTraces : [];
    lastHeapTrace = traces.find((t) => t.structure === "MIN_HEAP" && t.steps && t.steps.length) || null;
    if (traceIndex >= (lastHeapTrace?.steps?.length || 0)) {
      traceIndex = -1;
    }

    const sel = document.getElementById("vizHeapCategory");
    // Auto-select a non-empty category if the current one is empty
    const current = (heapData.priorityQueues || []).find((p) => p.category === sel.value);
    if ((!current || !current.size) && (heapData.priorityQueues || []).some((p) => p.size > 0)) {
      const firstNonEmpty = heapData.priorityQueues.find((p) => p.size > 0);
      if (firstNonEmpty) sel.value = firstNonEmpty.category;
    }

    renderHeapForCategory(sel.value);
    renderHeapTraceBox();
  }

  function renderHeapTraceBox() {
    const box = document.getElementById("vizHeapTraceBox");
    if (!lastHeapTrace || !lastHeapTrace.steps || !lastHeapTrace.steps.length) {
      box.innerHTML = `<div style="color:var(--text-muted);">No MIN_HEAP operation trace recorded yet. Add or exit a priority vehicle to capture sift-up / sift-down steps.</div>`;
      return;
    }
    box.innerHTML = `
      <div style="font-weight:700;margin-bottom:6px;color:var(--primary);">
        ${esc(lastHeapTrace.operation)} — ${esc(lastHeapTrace.summary)} (${Number(lastHeapTrace.executionMicroseconds || 0).toFixed(1)} µs)
      </div>
      ${lastHeapTrace.steps.map((s, idx) => `
        <div class="trace-step ${idx === traceIndex ? "active" : ""}">
          Step ${idx + 1}: [${esc(s.action)}] ${esc(s.description)}
        </div>
      `).join("")}
    `;
  }

  function stepTrace(delta) {
    if (!lastHeapTrace || !lastHeapTrace.steps.length) return;
    traceIndex = Math.max(0, Math.min(lastHeapTrace.steps.length - 1, traceIndex + delta));
    renderHeapForCategory(document.getElementById("vizHeapCategory").value);
    renderHeapTraceBox();
  }

  function playTrace() {
    if (!lastHeapTrace || !lastHeapTrace.steps.length) return;
    if (playTimer) clearInterval(playTimer);
    traceIndex = 0;
    renderHeapForCategory(document.getElementById("vizHeapCategory").value);
    renderHeapTraceBox();
    playTimer = setInterval(() => {
      if (traceIndex + 1 >= lastHeapTrace.steps.length) {
        clearInterval(playTimer);
        playTimer = null;
        return;
      }
      traceIndex++;
      renderHeapForCategory(document.getElementById("vizHeapCategory").value);
      renderHeapTraceBox();
    }, 850);
  }

  /* ---------- 4. Complexity Analyzer ---------- */
  function renderComplexity(opsData) {
    const compBody = document.getElementById("vizComplexityBody");
    compBody.innerHTML = (opsData.complexityTable || []).map((row) => `
      <tr>
        <td><strong>${esc(row.structure)}</strong></td>
        <td>${esc(row.operation)}</td>
        <td><span class="badge badge-green mono">${esc(row.timeAverage)}</span></td>
        <td><span class="badge badge-amber mono">${esc(row.timeWorst)}</span></td>
        <td class="mono">${esc(row.space)}</td>
        <td class="mono">${esc(row.actualMetric)}</td>
      </tr>
    `).join("");

    const tracesBody = document.getElementById("vizTracesBody");
    const traces = opsData.recentTraces || [];
    if (!traces.length) {
      tracesBody.innerHTML = `<tr><td colspan="8" style="text-align:center;color:var(--text-muted);padding:24px;">No operations traced yet.</td></tr>`;
      return;
    }
    tracesBody.innerHTML = traces.slice(0, 30).map((t) => `
      <tr>
        <td class="mono">#${t.traceId}</td>
        <td><span class="badge badge-blue">${esc(t.structure)}</span></td>
        <td class="mono">${esc(t.operation)}</td>
        <td class="mono">${esc(t.targetKey || "-")}</td>
        <td class="mono" style="font-size:11.5px;">${esc(t.theoreticalComplexity)}</td>
        <td class="mono">${t.comparisons} / ${t.swaps}</td>
        <td class="mono">${Number(t.executionMicroseconds || 0).toFixed(1)}</td>
        <td style="font-size:12px;">${esc(t.summary)}</td>
      </tr>
    `).join("");
  }

  return {
    renderHashTable,
    renderQueueVisualizer,
    renderHeapVisualizer,
    renderHeapForCategory,
    renderComplexity,
    stepTrace,
    playTrace,
  };
})();
