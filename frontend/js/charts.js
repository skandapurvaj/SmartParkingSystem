/* Chart.js rendering module for Analytics page.
 * Uses only real stored records returned by /api/analytics.
 */
const ParkingCharts = (() => {
  const instances = {};

  function themeColors() {
    const dark = document.documentElement.getAttribute("data-theme") === "dark";
    return {
      text: dark ? "#cbd5e1" : "#475569",
      grid: dark ? "rgba(148,163,184,0.14)" : "rgba(15,23,42,0.08)",
      blue: "#3b82f6",
      green: "#10b981",
      red: "#ef4444",
      amber: "#f59e0b",
      purple: "#8b5cf6",
      cyan: "#06b6d4",
    };
  }

  function destroy(key) {
    if (instances[key]) {
      instances[key].destroy();
      delete instances[key];
    }
  }

  function baseOptions(colors, extra = {}) {
    return {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: { labels: { color: colors.text, boxWidth: 12, font: { size: 12 } } },
        ...(extra.plugins || {}),
      },
      scales: extra.scales !== undefined ? extra.scales : {
        x: { ticks: { color: colors.text }, grid: { color: colors.grid } },
        y: { beginAtZero: true, ticks: { color: colors.text, precision: 0 }, grid: { color: colors.grid } },
      },
    };
  }

  function renderAll(data) {
    if (typeof Chart === "undefined") return;
    const c = themeColors();

    // 1. Daily Arrivals & Departures
    destroy("daily");
    const dailyLabels = data.daily?.labels || [];
    instances.daily = new Chart(document.getElementById("chartDaily"), {
      type: "bar",
      data: {
        labels: dailyLabels.length ? dailyLabels : ["No data"],
        datasets: [
          { label: "Arrivals", data: dailyLabels.length ? data.daily.arrivals : [0], backgroundColor: c.blue, borderRadius: 6 },
          { label: "Departures", data: dailyLabels.length ? data.daily.departures : [0], backgroundColor: c.green, borderRadius: 6 },
        ],
      },
      options: baseOptions(c),
    });

    // 2. Daily Revenue
    destroy("revenue");
    instances.revenue = new Chart(document.getElementById("chartRevenue"), {
      type: "line",
      data: {
        labels: dailyLabels.length ? dailyLabels : ["No data"],
        datasets: [{
          label: "Revenue (₹)",
          data: dailyLabels.length ? data.daily.revenue : [0],
          borderColor: c.green,
          backgroundColor: "rgba(16,185,129,0.16)",
          fill: true,
          tension: 0.35,
          pointRadius: 5,
        }],
      },
      options: baseOptions(c),
    });

    // 3. Peak Parking Hours (highlighting sliding window peak!)
    destroy("hourly");
    const peak = data.slidingWindowPeak || { startHour: -1, endHour: -1 };
    const hourlyColors = (data.hourlyArrivals?.labels || []).map((_, idx) =>
      idx >= peak.startHour && idx < peak.endHour ? c.purple : c.cyan
    );
    instances.hourly = new Chart(document.getElementById("chartHourly"), {
      type: "bar",
      data: {
        labels: data.hourlyArrivals?.labels || [],
        datasets: [{
          label: "Arrivals (Purple = Sliding Window Peak)",
          data: data.hourlyArrivals?.values || [],
          backgroundColor: hourlyColors,
          borderRadius: 4,
        }],
      },
      options: baseOptions(c),
    });

    // 4. Vehicle Category Distribution
    destroy("category");
    const catDist = data.categoryDistribution || {};
    const catKeys = Object.keys(catDist);
    instances.category = new Chart(document.getElementById("chartCategory"), {
      type: "doughnut",
      data: {
        labels: catKeys.length ? catKeys : ["No records"],
        datasets: [{
          data: catKeys.length ? catKeys.map((k) => catDist[k]) : [1],
          backgroundColor: catKeys.length ? [c.blue, c.green, c.cyan, c.purple] : [c.grid],
          borderWidth: 2,
          borderColor: document.documentElement.getAttribute("data-theme") === "dark" ? "#111827" : "#ffffff",
        }],
      },
      options: baseOptions(c, { scales: false }),
    });

    // 5. Duration Buckets
    destroy("duration");
    const durMap = data.durationBuckets || {};
    const durOrder = ["0-30 min", "30-60 min", "1-2 hrs", "2-4 hrs", "4+ hrs"];
    instances.duration = new Chart(document.getElementById("chartDuration"), {
      type: "bar",
      data: {
        labels: durOrder,
        datasets: [{
          label: "Completed Sessions",
          data: durOrder.map((k) => durMap[k] || 0),
          backgroundColor: c.amber,
          borderRadius: 6,
        }],
      },
      options: { ...baseOptions(c), indexAxis: "y" },
    });

    // 6. Live Occupancy by Category
    destroy("occupancy");
    const occMap = data.occupancyByCategory || {};
    const occKeys = Object.keys(occMap);
    instances.occupancy = new Chart(document.getElementById("chartOccupancy"), {
      type: "bar",
      data: {
        labels: occKeys.length ? occKeys : ["None"],
        datasets: [
          { label: "Occupied", data: occKeys.map((k) => occMap[k].occupied), backgroundColor: c.red, borderRadius: 4 },
          { label: "Reserved", data: occKeys.map((k) => occMap[k].reserved), backgroundColor: c.amber, borderRadius: 4 },
          { label: "Available", data: occKeys.map((k) => occMap[k].available), backgroundColor: c.green, borderRadius: 4 },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: { legend: { labels: { color: c.text, boxWidth: 12 } } },
        scales: {
          x: { stacked: true, ticks: { color: c.text }, grid: { color: c.grid } },
          y: { stacked: true, beginAtZero: true, ticks: { color: c.text, precision: 0 }, grid: { color: c.grid } },
        },
      },
    });
  }

  return { renderAll };
})();
