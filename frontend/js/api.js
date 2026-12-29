/* Thin REST API client communicating solely with the C++17 backend.
 * Park-Smart 2.0: Attaches CSRF token on mutating requests & handles RBAC redirects.
 */
const API = (() => {
  const BASE = "";

  function getCsrf() {
    return sessionStorage.getItem("ps_csrf") || "";
  }

  async function request(path, options = {}) {
    const method = (options.method || "GET").toUpperCase();
    const headers = { "Content-Type": "application/json", ...(options.headers || {}) };
    if (method !== "GET" && getCsrf()) {
      headers["X-CSRF-Token"] = getCsrf();
    }

    let response;
    try {
      response = await fetch(BASE + path, { ...options, method, headers });
    } catch (err) {
      const error = new Error("Cannot reach C++ backend server.");
      error.network = true;
      throw error;
    }

    if (response.status === 401) {
      window.location.href = "/login";
      throw new Error("Session expired. Redirecting to login...");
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
    getMe: () => request("/api/auth/me"),
    logout: () => request("/api/auth/logout", { method: "POST" }),

    getDashboard: () => request("/api/dashboard"),
    getSlots: () => request("/api/slots"),
    getConfig: () => request("/api/config"),

    vehicleEntry: (payload) => request("/api/vehicles/entry", { method: "POST", body: JSON.stringify(payload) }),
    vehicleExit: (registrationNumber, reason = "Staff-processed exit") => request("/api/vehicles/exit", { method: "POST", body: JSON.stringify({ registrationNumber, reason }) }),
    exitOverride: (registrationNumber, reason) => request("/api/admin/exit-override", { method: "POST", body: JSON.stringify({ registrationNumber, reason }) }),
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

    // Admin 2.0 extensions
    getAdminUsers: (search = "") => request(`/api/admin/users?search=${encodeURIComponent(search)}`),
    setUserStatus: (userId, active, reason) => request(`/api/admin/users/${encodeURIComponent(userId)}/status`, { method: "POST", body: JSON.stringify({ active, reason }) }),
    verifyVehicleEligibility: (payload) => request("/api/admin/vehicles/verify", { method: "POST", body: JSON.stringify(payload) }),
    getAdminPayments: (status = "ALL", search = "") => request(`/api/admin/payments?status=${encodeURIComponent(status)}&search=${encodeURIComponent(search)}`),
    getAdminCheckoutPreview: (registration) => request(`/api/admin/checkout-preview?registration=${encodeURIComponent(registration)}`),
    getAuditLog: () => request("/api/admin/audit"),

    switchConfig: (config) => request("/api/demo/switch-config", { method: "POST", body: JSON.stringify({ config }) }),
    populateDemo: () => request("/api/demo/populate", { method: "POST" }),
    resetLot: () => request("/api/demo/reset", { method: "POST" }),
  };
})();
