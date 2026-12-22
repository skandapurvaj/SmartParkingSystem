#pragma once

#include <string>

#include "httplib.h"
#include "json.hpp"
#include "../managers/ParkingManager.h"

namespace sps {

inline void sendJson(httplib::Response& res, int status, const json& body) {
    res.status = status;
    res.set_header("Access-Control-Allow-Origin", "*");
    res.set_header("Access-Control-Allow-Methods", "GET, POST, DELETE, OPTIONS");
    res.set_header("Access-Control-Allow-Headers", "Content-Type");
    res.set_content(body.dump(), "application/json; charset=utf-8");
}

inline void registerApiRoutes(httplib::Server& svr, ParkingManager& manager) {
    // Handle CORS preflight cleanly
    svr.Options(R"(/api/.*)", [](const httplib::Request&, httplib::Response& res) {
        res.status = 204;
        res.set_header("Access-Control-Allow-Origin", "*");
        res.set_header("Access-Control-Allow-Methods", "GET, POST, DELETE, OPTIONS");
        res.set_header("Access-Control-Allow-Headers", "Content-Type");
    });

    // Health check
    svr.Get("/api/health", [](const httplib::Request&, httplib::Response& res) {
        sendJson(res, 200, {{"status", "ok"}, {"service", "SmartParkingSystem C++17 REST API"}});
    });

    // 1. Dashboard
    svr.Get("/api/dashboard", [&manager](const httplib::Request&, httplib::Response& res) {
        sendJson(res, 200, manager.getDashboard());
    });

    // 2. Slots
    svr.Get("/api/slots", [&manager](const httplib::Request&, httplib::Response& res) {
        sendJson(res, 200, manager.getSlots());
    });

    // 3. Config info
    svr.Get("/api/config", [&manager](const httplib::Request&, httplib::Response& res) {
        sendJson(res, 200, manager.getConfigInfo());
    });

    // 4. Vehicle Entry
    svr.Post("/api/vehicles/entry", [&manager](const httplib::Request& req, httplib::Response& res) {
        try {
            json body = json::parse(req.body);
            std::string reg = body.value("registrationNumber", "");
            std::string type = body.value("vehicleType", "CAR");
            std::string priority = body.value("priorityCategory", "REGULAR");
            bool accessibleEligible = body.value("accessibleEligible", false);
            bool emergencyVerified = body.value("emergencyVerified", priority == "EMERGENCY");
            std::string resRef = body.value("reservationRef", "");
            std::string note = body.value("ownerNote", "");

            json result = manager.vehicleEntry(reg, type, priority, accessibleEligible, emergencyVerified, resRef, note);
            int code = result.value("code", 200);
            sendJson(res, code, result);
        } catch (const std::exception& e) {
            sendJson(res, 400, {{"ok", false}, {"error", std::string("Invalid JSON request: ") + e.what()}});
        }
    });

    // 5. Vehicle Exit
    svr.Post("/api/vehicles/exit", [&manager](const httplib::Request& req, httplib::Response& res) {
        try {
            json body = json::parse(req.body);
            std::string reg = body.value("registrationNumber", "");
            json result = manager.vehicleExit(reg);
            int code = result.value("code", 200);
            sendJson(res, code, result);
        } catch (const std::exception& e) {
            sendJson(res, 400, {{"ok", false}, {"error", std::string("Invalid JSON request: ") + e.what()}});
        }
    });

    // 6. Vehicle Search (custom HashTable)
    svr.Get("/api/vehicles/search", [&manager](const httplib::Request& req, httplib::Response& res) {
        std::string reg = req.has_param("registration") ? req.get_param_value("registration") : "";
        json result = manager.searchVehicle(reg);
        int code = result.value("code", 200);
        sendJson(res, code, result);
    });

    // 7. FIFO Waiting Queue
    svr.Get("/api/queue", [&manager](const httplib::Request&, httplib::Response& res) {
        sendJson(res, 200, manager.getFifoQueues());
    });

    svr.Delete(R"(/api/queue/([A-Za-z0-9\-_]+))", [&manager](const httplib::Request& req, httplib::Response& res) {
        std::string reg = req.matches[1];
        json result = manager.cancelFromFifoQueue(reg);
        sendJson(res, result.value("code", 200), result);
    });

    // 8. Priority Queue (Min-Heap)
    svr.Get("/api/priority-queue", [&manager](const httplib::Request&, httplib::Response& res) {
        sendJson(res, 200, manager.getPriorityQueues());
    });

    svr.Delete(R"(/api/priority-queue/([A-Za-z0-9\-_]+))", [&manager](const httplib::Request& req, httplib::Response& res) {
        std::string reg = req.matches[1];
        json result = manager.cancelFromPriorityQueue(reg);
        sendJson(res, result.value("code", 200), result);
    });

    // 9. Reservations
    svr.Get("/api/reservations", [&manager](const httplib::Request&, httplib::Response& res) {
        sendJson(res, 200, manager.getReservations());
    });

    svr.Post("/api/reservations", [&manager](const httplib::Request& req, httplib::Response& res) {
        try {
            json body = json::parse(req.body);
            std::string reg = body.value("registrationNumber", "");
            std::string type = body.value("vehicleType", "CAR");
            bool accessibleEligible = body.value("accessibleEligible", false);
            int durationMinutes = body.value("durationMinutes", 30);
            std::string slotId = body.value("slotId", "");

            json result = manager.createReservation(reg, type, accessibleEligible, durationMinutes, slotId);
            sendJson(res, result.value("code", 200), result);
        } catch (const std::exception& e) {
            sendJson(res, 400, {{"ok", false}, {"error", std::string("Invalid JSON request: ") + e.what()}});
        }
    });

    svr.Delete(R"(/api/reservations/([A-Za-z0-9\-_]+))", [&manager](const httplib::Request& req, httplib::Response& res) {
        std::string id = req.matches[1];
        json result = manager.cancelReservation(id);
        sendJson(res, result.value("code", 200), result);
    });

    // 10. Parking History (with custom HeapSort) & CSV Export
    svr.Get("/api/history", [&manager](const httplib::Request& req, httplib::Response& res) {
        std::string search = req.has_param("search") ? req.get_param_value("search") : "";
        std::string type = req.has_param("type") ? req.get_param_value("type") : "";
        std::string date = req.has_param("date") ? req.get_param_value("date") : "";
        std::string sortBy = req.has_param("sortBy") ? req.get_param_value("sortBy") : "entryTime";
        std::string order = req.has_param("order") ? req.get_param_value("order") : "desc";
        bool asc = (order == "asc" || order == "ASC");
        sendJson(res, 200, manager.getHistory(search, type, date, sortBy, asc));
    });

    svr.Get("/api/history/export", [&manager](const httplib::Request&, httplib::Response& res) {
        std::string csv = manager.exportHistoryCsv();
        res.status = 200;
        res.set_header("Content-Disposition", "attachment; filename=\"parking_history.csv\"");
        res.set_content(csv, "text/csv; charset=utf-8");
    });

    svr.Get(R"(/api/receipt/([A-Za-z0-9\-_]+))", [&manager](const httplib::Request& req, httplib::Response& res) {
        std::string id = req.matches[1];
        json result = manager.getReceiptByRecordId(id);
        sendJson(res, result.value("ok", false) ? 200 : 404, result);
    });

    // 11. Analytics (real records + sliding window)
    svr.Get("/api/analytics", [&manager](const httplib::Request&, httplib::Response& res) {
        sendJson(res, 200, manager.getAnalytics());
    });

    // 12. Data Structure Visualizer APIs
    svr.Get("/api/structures/hash-table", [&manager](const httplib::Request& req, httplib::Response& res) {
        std::string search = req.has_param("search") ? req.get_param_value("search") : "";
        sendJson(res, 200, manager.getHashTableVisualizer(search));
    });

    svr.Get("/api/structures/queue", [&manager](const httplib::Request&, httplib::Response& res) {
        sendJson(res, 200, manager.getFifoQueues());
    });

    svr.Get("/api/structures/heap", [&manager](const httplib::Request&, httplib::Response& res) {
        sendJson(res, 200, manager.getPriorityQueues());
    });

    svr.Get("/api/structures/operations", [&manager](const httplib::Request&, httplib::Response& res) {
        sendJson(res, 200, manager.getOperationsSummary());
    });

    // 13. Demo Mode / Viva Controls
    svr.Post("/api/demo/switch-config", [&manager](const httplib::Request& req, httplib::Response& res) {
        try {
            json body = json::parse(req.body);
            std::string cfg = body.value("config", "default50");
            json result = manager.switchConfig(cfg);
            sendJson(res, result.value("ok", false) ? 200 : 400, result);
        } catch (const std::exception& e) {
            sendJson(res, 400, {{"ok", false}, {"error", e.what()}});
        }
    });

    svr.Post("/api/demo/populate", [&manager](const httplib::Request&, httplib::Response& res) {
        sendJson(res, 200, manager.populateDemoScenario());
    });

    svr.Post("/api/demo/reset", [&manager](const httplib::Request&, httplib::Response& res) {
        sendJson(res, 200, manager.resetLot());
    });
}

} // namespace sps
