/* Thin REST API client communicating solely with the C++17 backend.
 * Zero core data structures or allocation algorithms are implemented in JS.
 */
const API = (() => {
  const BASE = "";

  async function request(path, options = {}) {
    const config = {
      headers: { "Content-Type": "application/json", ...(options.headers || {}) },
      ...options,
    };
    let response;
    try {
      response = await fetch(BASE + path, config);
    } catch (err) {
      const error = new Error("Cannot reach C++ backend server. Make sure smart_parking_server.exe is running.");
      error.network = true;
      throw error;
    }

    const contentType = response.headers.get("content-type") || "";
    const data = contentType.includes("application/json")
      ? await response.json()
      : await response.text();

    if (!response.ok) {
      const msg = (data && data.error) ? data.error : `Request failed (HTTP ${response.status})`;
      const error = new Error(msg);
      error.status = response.status;
      error.payload = data;
      throw error;
    }
    return data;
  }

  return {
    getDashboard: () => request("/api/dashboard"),
    getSlots: () => request("/api/slots"),
    getConfig: () => request("/api/config"),

    vehicleEntry: (payload) => request("/api/vehicles/entry", { method: "POST", body: JSON.stringify(payload) }),
    vehicleExit: (registrationNumber) => request("/api/vehicles/exit", { method: "POST", body: JSON.stringify({ registrationNumber }) }),
    searchVehicle: (registration) => request(`/api/vehicles/search?registration=${encodeURIComponent(registration)}`),

    getQueue: () => request("/api/queue"),
    cancelQueue: (reg) => request(`/api/queue/${encodeURIComponent(reg)}`, { method: "DELETE" }),

    getPriorityQueue: () => request("/api/priority-queue"),
    cancelPriorityQueue: (reg) => request(`/api/priority-queue/${encodeURIComponent(reg)}`, { method: "DELETE" }),

    getReservations: () => request("/api/reservations"),
    createReservation: (payload) => request("/api/reservations", { method: "POST", body: JSON.stringify(payload) }),
    cancelReservation: (id) => request(`/api/reservations/${encodeURIComponent(id)}`, { method: "DELETE" }),

    getHistory: (params = {}) => {
      const qs = new URLSearchParams();
      if (params.search) qs.set("search", params.search);
      if (params.type && params.type !== "ALL") qs.set("type", params.type);
      if (params.date) qs.set("date", params.date);
      if (params.sortBy) qs.set("sortBy", params.sortBy);
      if (params.order) qs.set("order", params.order);
      return request(`/api/history?${qs.toString()}`);
    },
    getReceipt: (recordId) => request(`/api/receipt/${encodeURIComponent(recordId)}`),

    getAnalytics: () => request("/api/analytics"),

    getHashVisualizer: (search = "") => {
      const qs = search ? `?search=${encodeURIComponent(search)}` : "";
      return request(`/api/structures/hash-table${qs}`);
    },
    getQueueVisualizer: () => request("/api/structures/queue"),
    getHeapVisualizer: () => request("/api/structures/heap"),
    getOperations: () => request("/api/structures/operations"),

    switchConfig: (config) => request("/api/demo/switch-config", { method: "POST", body: JSON.stringify({ config }) }),
    populateDemo: () => request("/api/demo/populate", { method: "POST" }),
    resetLot: () => request("/api/demo/reset", { method: "POST" }),
  };
})();
