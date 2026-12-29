#pragma once

#include <cstdlib>
#include <optional>
#include <string>
#include <vector>

#include "httplib.h"
#include "json.hpp"
#include "../managers/AuthManager.h"
#include "../managers/ParkingManager.h"
#include "../managers/PaymentManager.h"

namespace sps {

inline bool isSecureCookieEnv() {
    const char* renderEnv = std::getenv("RENDER");
    const char* forceEnv = std::getenv("FORCE_SECURE_COOKIE");
    return (renderEnv && *renderEnv) || (forceEnv && std::string(forceEnv) == "1");
}

inline void sendJson(httplib::Response& res, int status, const json& body) {
    res.status = status;
    res.set_header("X-Content-Type-Options", "nosniff");
    res.set_header("X-Frame-Options", "SAMEORIGIN");
    res.set_header("Referrer-Policy", "strict-origin-when-cross-origin");
    res.set_header("Cache-Control", "no-store");
    res.set_content(body.dump(), "application/json; charset=utf-8");
}

inline std::string extractCookie(const httplib::Request& req, const std::string& name) {
    if (!req.has_header("Cookie")) return "";
    std::string header = req.get_header_value("Cookie");
    std::string prefix = name + "=";
    std::size_t pos = 0;
    while (pos < header.size()) {
        while (pos < header.size() && (header[pos] == ' ' || header[pos] == ';')) ++pos;
        if (header.compare(pos, prefix.size(), prefix) == 0) {
            std::size_t start = pos + prefix.size();
            std::size_t end = header.find(';', start);
            return end == std::string::npos ? header.substr(start) : header.substr(start, end - start);
        }
        std::size_t nextSemi = header.find(';', pos);
        if (nextSemi == std::string::npos) break;
        pos = nextSemi + 1;
    }
    return "";
}

inline std::string extractSessionToken(const httplib::Request& req) {
    std::string token = extractCookie(req, "ps_session");
    if (!token.empty()) return token;
    if (req.has_header("Authorization")) {
        std::string auth = req.get_header_value("Authorization");
        if (auth.rfind("Bearer ", 0) == 0) {
            return auth.substr(7);
        }
    }
    return "";
}

inline void setSessionCookie(httplib::Response& res, const std::string& token, int64_t maxAgeSec) {
    std::string cookie = "ps_session=" + token + "; Path=/; HttpOnly; SameSite=Lax; Max-Age=" + std::to_string(maxAgeSec);
    if (isSecureCookieEnv()) cookie += "; Secure";
    res.set_header("Set-Cookie", cookie);
}

inline void clearSessionCookie(httplib::Response& res) {
    std::string cookie = "ps_session=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0";
    if (isSecureCookieEnv()) cookie += "; Secure";
    res.set_header("Set-Cookie", cookie);
}

inline std::optional<Session> requireAuth(const httplib::Request& req, httplib::Response& res, AuthManager& auth, bool checkCsrf = false) {
    std::string token = extractSessionToken(req);
    auto sess = auth.validateSession(token);
    if (!sess.has_value()) {
        sendJson(res, 401, {{"ok", false}, {"error", "Authentication required. Please sign in."}});
        return std::nullopt;
    }
    // Enforce CSRF token for cookie-authenticated mutating requests
    if (checkCsrf && !extractCookie(req, "ps_session").empty()) {
        std::string sentCsrf = req.has_header("X-CSRF-Token") ? req.get_header_value("X-CSRF-Token") : "";
        if (sentCsrf.empty() || sentCsrf != sess->csrfToken) {
            sendJson(res, 403, {{"ok", false}, {"error", "Invalid or missing CSRF token."}});
            return std::nullopt;
        }
    }
    return sess;
}

inline std::optional<Session> requireAdmin(const httplib::Request& req, httplib::Response& res, AuthManager& auth, bool checkCsrf = false) {
    auto sess = requireAuth(req, res, auth, checkCsrf);
    if (!sess.has_value()) return std::nullopt;
    if (sess->role != UserRole::ADMIN) {
        auth.recordAudit(sess->userId, sess->email, roleToString(sess->role), "ROLE_DENIED", req.path, "Unauthorized admin access attempt");
        sendJson(res, 403, {{"ok", false}, {"error", "Administrator privileges required."}});
        return std::nullopt;
    }
    return sess;
}

inline std::string getClientIp(const httplib::Request& req) {
    if (req.has_header("X-Forwarded-For")) {
        std::string xff = req.get_header_value("X-Forwarded-For");
        auto comma = xff.find(',');
        std::string first = (comma == std::string::npos ? xff : xff.substr(0, comma));
        while (!first.empty() && first.front() == ' ') first.erase(first.begin());
        while (!first.empty() && first.back() == ' ') first.pop_back();
        if (!first.empty()) return first;
    }
    return req.remote_addr.empty() ? "unknown" : req.remote_addr;
}

inline void registerApiRoutes(httplib::Server& svr,
                              ParkingManager& manager,
                              AuthManager& auth,
                              PaymentManager& payments) {
    // ========================================================================
    // 1. PUBLIC ENDPOINTS (Anonymous — zero PII or registration numbers!)
    // ========================================================================
    svr.Get("/api/health", [](const httplib::Request&, httplib::Response& res) {
        sendJson(res, 200, {{"status", "ok"}, {"service", "Park-Smart 2.0 C++17 REST API"}});
    });

    svr.Get("/api/public/availability", [&manager](const httplib::Request&, httplib::Response& res) {
        sendJson(res, 200, manager.getPublicAvailability());
    });

    svr.Get("/api/public/pricing", [&manager](const httplib::Request&, httplib::Response& res) {
        sendJson(res, 200, manager.getPublicPricing());
    });

    // Opaque QR receipt verification endpoint (does NOT expose passwords/PII)
    svr.Get(R"(/api/receipts/verify/([A-Za-z0-9\-_]+))", [&payments](const httplib::Request& req, httplib::Response& res) {
        std::string qrRef = req.matches[1];
        auto verified = payments.verifyQrRef(qrRef);
        if (!verified.has_value()) {
            sendJson(res, 404, {{"verified", false}, {"error", "Receipt QR reference not found or invalid."}});
            return;
        }
        sendJson(res, 200, *verified);
    });

    // ========================================================================
    // 2. AUTHENTICATION ENDPOINTS
    // ========================================================================
    svr.Post("/api/auth/register", [&auth](const httplib::Request& req, httplib::Response& res) {
        try {
            json body = json::parse(req.body);
            // Note: role field in request body is deliberately IGNORED (always USER)
            json result = auth.registerUser(
                body.value("fullName", ""),
                body.value("email", ""),
                body.value("phone", ""),
                body.value("password", ""),
                body.value("confirmPassword", body.value("password", "")),
                body.value("vehicleRegistration", ""),
                body.value("vehicleType", "CAR")
            );
            sendJson(res, result.value("code", 200), result);
        } catch (const std::exception& e) {
            sendJson(res, 400, {{"ok", false}, {"error", std::string("Invalid request: ") + e.what()}});
        }
    });

    svr.Post("/api/auth/login", [&auth](const httplib::Request& req, httplib::Response& res) {
        try {
            json body = json::parse(req.body);
            bool remember = body.value("rememberMe", false);
            json result = auth.login(
                body.value("email", ""),
                body.value("password", ""),
                remember,
                getClientIp(req)
            );
            int code = result.value("code", 200);
            if (result.value("ok", false)) {
                setSessionCookie(res, result["token"].get<std::string>(), result["maxAgeSeconds"].get<int64_t>());
                // Omit raw token from JSON body when cookie-based auth is used
                result.erase("token");
            }
            sendJson(res, code, result);
        } catch (const std::exception& e) {
            sendJson(res, 400, {{"ok", false}, {"error", std::string("Invalid request: ") + e.what()}});
        }
    });

    svr.Post("/api/auth/logout", [&auth](const httplib::Request& req, httplib::Response& res) {
        std::string token = extractSessionToken(req);
        if (!token.empty()) auth.logout(token);
        clearSessionCookie(res);
        sendJson(res, 200, {{"ok", true}, {"message", "Signed out successfully."}});
    });

    svr.Get("/api/auth/me", [&auth](const httplib::Request& req, httplib::Response& res) {
        auto sess = requireAuth(req, res, auth, false);
        if (!sess.has_value()) return;
        auto user = auth.getUserById(sess->userId);
        if (!user.has_value()) {
            sendJson(res, 401, {{"ok", false}, {"error", "User account no longer available."}});
            return;
        }
        sendJson(res, 200, {
            {"ok", true},
            {"session", sess->toSafeJson()},
            {"user", user->toPublicJson(true)}
        });
    });

    // ========================================================================
    // 3. USER PORTAL ENDPOINTS (Authenticated USER or ADMIN, ownership enforced)
    // ========================================================================
    svr.Get("/api/user/dashboard", [&manager, &auth, &payments](const httplib::Request& req, httplib::Response& res) {
        auto sess = requireAuth(req, res, auth, false);
        if (!sess.has_value()) return;
        auto regs = auth.getUserRegistrations(sess->userId);
        auto user = auth.getUserById(sess->userId);
        sendJson(res, 200, {
            {"ok", true},
            {"user", user ? user->toPublicJson(true) : json(nullptr)},
            {"availability", manager.getPublicAvailability()},
            {"activeParking", manager.getActiveVehiclesForUser(regs)},
            {"queueStatus", manager.getQueueStatusForUser(regs)},
            {"reservations", manager.getReservationsForUser(regs)},
            {"recentReceipts", payments.getReceiptsForUser(sess->userId)}
        });
    });

    svr.Get("/api/user/profile", [&auth](const httplib::Request& req, httplib::Response& res) {
        auto sess = requireAuth(req, res, auth, false);
        if (!sess.has_value()) return;
        auto user = auth.getUserById(sess->userId);
        sendJson(res, 200, {{"ok", true}, {"user", user ? user->toPublicJson(true) : json(nullptr)}});
    });

    svr.Put("/api/user/profile", [&auth](const httplib::Request& req, httplib::Response& res) {
        auto sess = requireAuth(req, res, auth, true);
        if (!sess.has_value()) return;
        try {
            json body = json::parse(req.body);
            json result = auth.updateProfile(sess->userId, body.value("fullName", ""), body.value("phone", ""));
            sendJson(res, result.value("code", 200), result);
        } catch (const std::exception& e) {
            sendJson(res, 400, {{"ok", false}, {"error", e.what()}});
        }
    });

    svr.Get("/api/user/vehicles", [&auth](const httplib::Request& req, httplib::Response& res) {
        auto sess = requireAuth(req, res, auth, false);
        if (!sess.has_value()) return;
        auto user = auth.getUserById(sess->userId);
        json u = user ? user->toPublicJson(true) : json::object();
        sendJson(res, 200, {{"ok", true}, {"vehicles", u.value("vehicles", json::array())}});
    });

    svr.Post("/api/user/vehicles", [&auth](const httplib::Request& req, httplib::Response& res) {
        auto sess = requireAuth(req, res, auth, true);
        if (!sess.has_value()) return;
        try {
            json body = json::parse(req.body);
            json result = auth.addVehicle(
                sess->userId,
                body.value("registrationNumber", ""),
                body.value("vehicleType", "CAR"),
                body.value("nickname", ""),
                body.value("accessibleRequested", false)
            );
            sendJson(res, result.value("code", 200), result);
        } catch (const std::exception& e) {
            sendJson(res, 400, {{"ok", false}, {"error", e.what()}});
        }
    });

    svr.Put(R"(/api/user/vehicles/([A-Za-z0-9\-_]+))", [&auth](const httplib::Request& req, httplib::Response& res) {
        auto sess = requireAuth(req, res, auth, true);
        if (!sess.has_value()) return;
        try {
            json body = json::parse(req.body);
            std::string vehId = req.matches[1];
            json result = auth.editVehicle(
                sess->userId,
                vehId,
                body.value("nickname", ""),
                body.value("vehicleType", ""),
                body.value("accessibleRequested", false)
            );
            sendJson(res, result.value("code", 200), result);
        } catch (const std::exception& e) {
            sendJson(res, 400, {{"ok", false}, {"error", e.what()}});
        }
    });

    svr.Delete(R"(/api/user/vehicles/([A-Za-z0-9\-_]+))", [&auth](const httplib::Request& req, httplib::Response& res) {
        auto sess = requireAuth(req, res, auth, true);
        if (!sess.has_value()) return;
        std::string vehId = req.matches[1];
        json result = auth.removeVehicle(sess->userId, vehId);
        sendJson(res, result.value("code", 200), result);
    });

    // Privacy-filtered slot map (shows other cars as OCCUPIED without plate numbers!)
    svr.Get("/api/user/slots", [&manager, &auth](const httplib::Request& req, httplib::Response& res) {
        auto sess = requireAuth(req, res, auth, false);
        if (!sess.has_value()) return;
        auto regs = auth.getUserRegistrations(sess->userId);
        sendJson(res, 200, manager.getSlotsForUser(regs));
    });

    // Check-in / Park Request for an owned registered vehicle (never allows unverified priority!)
    svr.Post("/api/user/parking/request", [&manager, &auth](const httplib::Request& req, httplib::Response& res) {
        auto sess = requireAuth(req, res, auth, true);
        if (!sess.has_value()) return;
        try {
            json body = json::parse(req.body);
            std::string reg = normalizeRegistration(body.value("registrationNumber", ""));
            if (!auth.userOwnsRegistration(sess->userId, reg)) {
                sendJson(res, 403, {{"ok", false}, {"error", "Please add this vehicle to My Vehicles before requesting parking."}});
                return;
            }
            auto user = auth.getUserById(sess->userId);
            bool accVerified = false, emVerified = false;
            std::string vType = "CAR";
            if (user.has_value()) {
                for (const auto& v : user->vehicles) {
                    if (v.registrationNumber == reg) {
                        vType = vehicleTypeToString(v.type);
                        accVerified = v.accessibleVerified;
                        emVerified = v.emergencyVerified;
                        break;
                    }
                }
            }
            std::string prio = "REGULAR";
            if (emVerified) prio = "EMERGENCY";
            else if (accVerified && vType == "ACCESSIBLE_CAR") prio = "ACCESSIBLE";

            std::string resRef = body.value("reservationRef", "");
            json result = manager.vehicleEntry(reg, vType, prio, accVerified, emVerified, resRef, "User self-check-in");
            auth.recordAudit(sess->userId, sess->email, roleToString(sess->role), "USER_PARK_REQUEST", reg, "", result.value("outcome", ""));
            sendJson(res, result.value("code", 200), result);
        } catch (const std::exception& e) {
            sendJson(res, 400, {{"ok", false}, {"error", e.what()}});
        }
    });

    svr.Get("/api/user/parking/active", [&manager, &auth](const httplib::Request& req, httplib::Response& res) {
        auto sess = requireAuth(req, res, auth, false);
        if (!sess.has_value()) return;
        sendJson(res, 200, manager.getActiveVehiclesForUser(auth.getUserRegistrations(sess->userId)));
    });

    svr.Get("/api/user/queue/status", [&manager, &auth](const httplib::Request& req, httplib::Response& res) {
        auto sess = requireAuth(req, res, auth, false);
        if (!sess.has_value()) return;
        sendJson(res, 200, manager.getQueueStatusForUser(auth.getUserRegistrations(sess->userId)));
    });

    svr.Delete(R"(/api/user/queue/([A-Za-z0-9\-_]+))", [&manager, &auth](const httplib::Request& req, httplib::Response& res) {
        auto sess = requireAuth(req, res, auth, true);
        if (!sess.has_value()) return;
        std::string reg = normalizeRegistration(req.matches[1]);
        if (!auth.userOwnsRegistration(sess->userId, reg)) {
            sendJson(res, 403, {{"ok", false}, {"error", "You can only cancel your own waiting request."}});
            return;
        }
        json r1 = manager.cancelFromFifoQueue(reg);
        if (r1.value("ok", false)) { sendJson(res, 200, r1); return; }
        json r2 = manager.cancelFromPriorityQueue(reg);
        sendJson(res, r2.value("code", 404), r2);
    });

    svr.Get("/api/user/reservations", [&manager, &auth](const httplib::Request& req, httplib::Response& res) {
        auto sess = requireAuth(req, res, auth, false);
        if (!sess.has_value()) return;
        sendJson(res, 200, manager.getReservationsForUser(auth.getUserRegistrations(sess->userId)));
    });

    svr.Post("/api/user/reservations", [&manager, &auth](const httplib::Request& req, httplib::Response& res) {
        auto sess = requireAuth(req, res, auth, true);
        if (!sess.has_value()) return;
        try {
            json body = json::parse(req.body);
            std::string reg = normalizeRegistration(body.value("registrationNumber", ""));
            if (!auth.userOwnsRegistration(sess->userId, reg)) {
                sendJson(res, 403, {{"ok", false}, {"error", "Please register this vehicle under My Vehicles first."}});
                return;
            }
            auto user = auth.getUserById(sess->userId);
            std::string vType = "CAR";
            bool accVerified = false;
            if (user.has_value()) {
                for (const auto& v : user->vehicles) {
                    if (v.registrationNumber == reg) {
                        vType = vehicleTypeToString(v.type);
                        accVerified = v.accessibleVerified;
                        break;
                    }
                }
            }
            int durationMin = body.value("durationMinutes", 30);
            std::string slotId = body.value("slotId", "");
            json result = manager.createReservation(reg, vType, accVerified, durationMin, slotId);
            if (result.value("ok", false)) {
                auth.recordAudit(sess->userId, sess->email, roleToString(sess->role), "USER_RESERVATION", reg, "", result["reservation"]["id"].get<std::string>());
            }
            sendJson(res, result.value("code", 200), result);
        } catch (const std::exception& e) {
            sendJson(res, 400, {{"ok", false}, {"error", e.what()}});
        }
    });

    svr.Delete(R"(/api/user/reservations/([A-Za-z0-9\-_]+))", [&manager, &auth](const httplib::Request& req, httplib::Response& res) {
        auto sess = requireAuth(req, res, auth, true);
        if (!sess.has_value()) return;
        std::string resId = req.matches[1];
        std::string ownerReg = manager.findReservationOwnerReg(resId);
        if (ownerReg.empty() || (!auth.userOwnsRegistration(sess->userId, ownerReg) && sess->role != UserRole::ADMIN)) {
            sendJson(res, 403, {{"ok", false}, {"error", "You can only cancel your own reservations."}});
            return;
        }
        json result = manager.cancelReservation(resId);
        sendJson(res, result.value("code", 200), result);
    });

    svr.Get("/api/user/history", [&manager, &auth](const httplib::Request& req, httplib::Response& res) {
        auto sess = requireAuth(req, res, auth, false);
        if (!sess.has_value()) return;
        std::string sortBy = req.has_param("sortBy") ? req.get_param_value("sortBy") : "entryTime";
        bool asc = req.has_param("order") && req.get_param_value("order") == "asc";
        sendJson(res, 200, manager.getHistoryForUser(auth.getUserRegistrations(sess->userId), sortBy, asc));
    });

    // Server-side checkout quote (never trusts frontend amount!)
    svr.Post("/api/user/checkout", [&manager, &auth, &payments](const httplib::Request& req, httplib::Response& res) {
        auto sess = requireAuth(req, res, auth, true);
        if (!sess.has_value()) return;
        try {
            json body = json::parse(req.body);
            std::string reg = normalizeRegistration(body.value("registrationNumber", ""));
            if (!auth.userOwnsRegistration(sess->userId, reg) && sess->role != UserRole::ADMIN) {
                sendJson(res, 403, {{"ok", false}, {"error", "You can only check out your own parked vehicle."}});
                return;
            }
            json basis = manager.getCheckoutBasis(reg);
            if (!basis.value("ok", false)) {
                sendJson(res, basis.value("code", 400), basis);
                return;
            }
            CheckoutQuote q = payments.createQuote(
                sess->userId,
                basis["registrationNumber"].get<std::string>(),
                basis["slotId"].get<std::string>(),
                basis["slotCategory"].get<std::string>(),
                basis["vehicleType"].get<std::string>(),
                basis["entryTime"].get<int64_t>(),
                basis["waitSeconds"].get<int64_t>(),
                basis["billedHours"].get<int>(),
                basis["hourlyRate"].get<double>(),
                basis["totalAmount"].get<double>(),
                basis["now"].get<int64_t>()
            );
            sendJson(res, 200, {
                {"ok", true},
                {"quote", q.toJson()},
                {"disclaimer", "Academic simulation only — no real money or card details are collected."}
            });
        } catch (const std::exception& e) {
            sendJson(res, 400, {{"ok", false}, {"error", e.what()}});
        }
    });

    // Simulated payment confirmation -> completes exit + releases slot + auto-reallocates!
    svr.Post("/api/user/payment", [&manager, &auth, &payments](const httplib::Request& req, httplib::Response& res) {
        auto sess = requireAuth(req, res, auth, true);
        if (!sess.has_value()) return;
        try {
            json body = json::parse(req.body);
            std::string quoteId = body.value("quoteId", "");
            std::string method = body.value("method", "DEMO_UPI");
            std::string outcome = body.value("simulateOutcome", "SUCCESS"); // SUCCESS, FAILED, CANCELLED

            json payRes = payments.recordPaymentAttempt(
                quoteId, sess->userId, sess->fullName, sess->email, method, outcome, nowEpochSeconds()
            );
            if (!payRes.value("ok", false)) {
                auth.recordAudit(sess->userId, sess->email, roleToString(sess->role), "PAYMENT_" + outcome, quoteId);
                sendJson(res, payRes.value("code", 402), payRes);
                return;
            }

            std::string reg = payRes["quote"]["registrationNumber"].get<std::string>();
            std::string txRef = payRes["payment"]["transactionRef"].get<std::string>();
            json exitRes = manager.vehicleExit(reg);
            if (!exitRes.value("ok", false)) {
                sendJson(res, exitRes.value("code", 500), exitRes);
                return;
            }

            json finalizedReceipt = payments.finalizeReceipt(txRef, exitRes["receipt"], sess->fullName, sess->userId);
            auth.recordAudit(sess->userId, sess->email, roleToString(sess->role), "PAYMENT_SUCCESS", txRef, "",
                             "Vehicle " + reg + " exited " + exitRes["releasedSlot"].get<std::string>());

            sendJson(res, 200, {
                {"ok", true},
                {"message", "Payment successful! Digital receipt issued and slot released."},
                {"payment", payRes["payment"]},
                {"receipt", finalizedReceipt},
                {"releasedSlot", exitRes["releasedSlot"]},
                {"autoAllocatedVehicle", exitRes["autoAllocatedVehicle"]}
            });
        } catch (const std::exception& e) {
            sendJson(res, 400, {{"ok", false}, {"error", e.what()}});
        }
    });

    svr.Get("/api/user/receipts", [&auth, &payments](const httplib::Request& req, httplib::Response& res) {
        auto sess = requireAuth(req, res, auth, false);
        if (!sess.has_value()) return;
        sendJson(res, 200, payments.getReceiptsForUser(sess->userId));
    });

    // ========================================================================
    // 4. ADMIN-ONLY ENDPOINTS (Strict RBAC — 401/403 enforced server-side!)
    // ========================================================================
    svr.Get("/api/admin/dashboard", [&manager, &auth, &payments](const httplib::Request& req, httplib::Response& res) {
        auto admin = requireAdmin(req, res, auth, false);
        if (!admin.has_value()) return;
        json dash = manager.getDashboard();
        dash["totalUsers"] = auth.totalUsers();
        dash["totalRegisteredVehicles"] = auth.totalVehicles();
        dash["pendingCheckoutRequests"] = payments.countPendingCheckouts();
        sendJson(res, 200, dash);
    });

    svr.Get("/api/admin/users", [&auth](const httplib::Request& req, httplib::Response& res) {
        auto admin = requireAdmin(req, res, auth, false);
        if (!admin.has_value()) return;
        std::string q = req.has_param("search") ? req.get_param_value("search") : "";
        sendJson(res, 200, auth.getAllUsersJson(q));
    });

    svr.Post(R"(/api/admin/users/([A-Za-z0-9\-_]+)/status)", [&auth](const httplib::Request& req, httplib::Response& res) {
        auto admin = requireAdmin(req, res, auth, true);
        if (!admin.has_value()) return;
        try {
            json body = json::parse(req.body);
            std::string uid = req.matches[1];
            bool active = body.value("active", true);
            std::string reason = body.value("reason", "Admin action");
            json result = auth.setUserActive(*admin, uid, active, reason);
            sendJson(res, result.value("code", 200), result);
        } catch (const std::exception& e) {
            sendJson(res, 400, {{"ok", false}, {"error", e.what()}});
        }
    });

    svr.Post("/api/admin/vehicles/verify", [&auth](const httplib::Request& req, httplib::Response& res) {
        auto admin = requireAdmin(req, res, auth, true);
        if (!admin.has_value()) return;
        try {
            json body = json::parse(req.body);
            json result = auth.verifyVehicleEligibility(
                *admin,
                body.value("registrationNumber", ""),
                body.value("accessibleVerified", false),
                body.value("emergencyVerified", false),
                body.value("reason", "Staff verification")
            );
            sendJson(res, result.value("code", 200), result);
        } catch (const std::exception& e) {
            sendJson(res, 400, {{"ok", false}, {"error", e.what()}});
        }
    });

    svr.Get("/api/admin/payments", [&auth, &payments](const httplib::Request& req, httplib::Response& res) {
        auto admin = requireAdmin(req, res, auth, false);
        if (!admin.has_value()) return;
        std::string status = req.has_param("status") ? req.get_param_value("status") : "ALL";
        std::string search = req.has_param("search") ? req.get_param_value("search") : "";
        sendJson(res, 200, payments.getPaymentsAdmin(status, search));
    });

    svr.Get("/api/admin/payments/export", [&auth, &payments](const httplib::Request& req, httplib::Response& res) {
        auto admin = requireAdmin(req, res, auth, false);
        if (!admin.has_value()) return;
        std::string csv = payments.exportPaymentsCsv();
        res.status = 200;
        res.set_header("Content-Disposition", "attachment; filename=\"parksmart_payments.csv\"");
        res.set_content(csv, "text/csv; charset=utf-8");
    });

    svr.Get("/api/admin/audit", [&auth](const httplib::Request& req, httplib::Response& res) {
        auto admin = requireAdmin(req, res, auth, false);
        if (!admin.has_value()) return;
        sendJson(res, 200, auth.getAuditLogJson(200));
    });

    // Non-mutating authoritative backend billing preview for Admin Vehicle Exit
    svr.Get("/api/admin/checkout-preview", [&manager, &auth](const httplib::Request& req, httplib::Response& res) {
        auto admin = requireAdmin(req, res, auth, false);
        if (!admin.has_value()) return;
        std::string reg = req.has_param("registration") ? req.get_param_value("registration") : "";
        if (reg.empty()) {
            sendJson(res, 400, {{"ok", false}, {"error", "Registration number is required."}});
            return;
        }
        json basis = manager.getCheckoutBasis(reg);
        sendJson(res, basis.value("code", 200), basis);
    });

    // Staff-authorized exit override requiring documented reason & audit log
    svr.Post("/api/admin/exit-override", [&manager, &auth](const httplib::Request& req, httplib::Response& res) {
        auto admin = requireAdmin(req, res, auth, true);
        if (!admin.has_value()) return;
        try {
            json body = json::parse(req.body);
            std::string reg = body.value("registrationNumber", "");
            std::string reason = body.value("reason", "");
            if (reason.size() < 5) {
                sendJson(res, 400, {{"ok", false}, {"error", "A documented reason (min 5 chars) is required for an administrative exit override."}});
                return;
            }
            json result = manager.vehicleExit(reg);
            if (result.value("ok", false)) {
                auth.recordAudit(admin->userId, admin->email, "ADMIN", "EXIT_OVERRIDE", normalizeRegistration(reg), reason,
                                 "Released slot " + result["releasedSlot"].get<std::string>());
            }
            sendJson(res, result.value("code", 200), result);
        } catch (const std::exception& e) {
            sendJson(res, 400, {{"ok", false}, {"error", e.what()}});
        }
    });

    // ========================================================================
    // 5. PRESERVED ORIGINAL ADMIN ENDPOINTS (Now Protected by ADMIN RBAC!)
    // ========================================================================
    svr.Get("/api/dashboard", [&manager, &auth, &payments](const httplib::Request& req, httplib::Response& res) {
        auto admin = requireAdmin(req, res, auth, false);
        if (!admin.has_value()) return;
        json dash = manager.getDashboard();
        dash["totalUsers"] = auth.totalUsers();
        dash["totalRegisteredVehicles"] = auth.totalVehicles();
        dash["pendingCheckoutRequests"] = payments.countPendingCheckouts();
        sendJson(res, 200, dash);
    });

    svr.Get("/api/slots", [&manager, &auth](const httplib::Request& req, httplib::Response& res) {
        auto admin = requireAdmin(req, res, auth, false);
        if (!admin.has_value()) return;
        sendJson(res, 200, manager.getSlots());
    });

    svr.Get("/api/config", [&manager, &auth](const httplib::Request& req, httplib::Response& res) {
        auto admin = requireAdmin(req, res, auth, false);
        if (!admin.has_value()) return;
        sendJson(res, 200, manager.getConfigInfo());
    });

    svr.Post("/api/vehicles/entry", [&manager, &auth](const httplib::Request& req, httplib::Response& res) {
        auto admin = requireAdmin(req, res, auth, true);
        if (!admin.has_value()) return;
        try {
            json body = json::parse(req.body);
            std::string reg = body.value("registrationNumber", "");
            std::string type = body.value("vehicleType", "CAR");
            std::string priority = body.value("priorityCategory", "REGULAR");
            bool accessibleEligible = body.value("accessibleEligible", false);
            // SECURITY FIX: never auto-verify emergency just because priority=="EMERGENCY"
            bool emergencyVerified = body.value("emergencyVerified", false);
            std::string resRef = body.value("reservationRef", "");
            std::string note = body.value("ownerNote", "");

            json result = manager.vehicleEntry(reg, type, priority, accessibleEligible, emergencyVerified, resRef, note);
            if (result.value("ok", false)) {
                auth.recordAudit(admin->userId, admin->email, "ADMIN", "ADMIN_VEHICLE_ENTRY", normalizeRegistration(reg), note, result.value("outcome", ""));
            }
            sendJson(res, result.value("code", 200), result);
        } catch (const std::exception& e) {
            sendJson(res, 400, {{"ok", false}, {"error", std::string("Invalid JSON request: ") + e.what()}});
        }
    });

    svr.Post("/api/vehicles/exit", [&manager, &auth](const httplib::Request& req, httplib::Response& res) {
        auto admin = requireAdmin(req, res, auth, true);
        if (!admin.has_value()) return;
        try {
            json body = json::parse(req.body);
            std::string reg = body.value("registrationNumber", "");
            std::string reason = body.value("reason", "Staff-processed exit");
            json result = manager.vehicleExit(reg);
            if (result.value("ok", false)) {
                auth.recordAudit(admin->userId, admin->email, "ADMIN", "ADMIN_VEHICLE_EXIT", normalizeRegistration(reg), reason);
            }
            sendJson(res, result.value("code", 200), result);
        } catch (const std::exception& e) {
            sendJson(res, 400, {{"ok", false}, {"error", std::string("Invalid JSON request: ") + e.what()}});
        }
    });

    svr.Get("/api/vehicles/search", [&manager, &auth](const httplib::Request& req, httplib::Response& res) {
        auto admin = requireAdmin(req, res, auth, false);
        if (!admin.has_value()) return;
        std::string reg = req.has_param("registration") ? req.get_param_value("registration") : "";
        json result = manager.searchVehicle(reg);
        sendJson(res, result.value("code", 200), result);
    });

    svr.Get("/api/queue", [&manager, &auth](const httplib::Request& req, httplib::Response& res) {
        auto admin = requireAdmin(req, res, auth, false);
        if (!admin.has_value()) return;
        sendJson(res, 200, manager.getFifoQueues());
    });

    svr.Delete(R"(/api/queue/([A-Za-z0-9\-_]+))", [&manager, &auth](const httplib::Request& req, httplib::Response& res) {
        auto admin = requireAdmin(req, res, auth, true);
        if (!admin.has_value()) return;
        std::string reg = req.matches[1];
        json result = manager.cancelFromFifoQueue(reg);
        sendJson(res, result.value("code", 200), result);
    });

    svr.Get("/api/priority-queue", [&manager, &auth](const httplib::Request& req, httplib::Response& res) {
        auto admin = requireAdmin(req, res, auth, false);
        if (!admin.has_value()) return;
        sendJson(res, 200, manager.getPriorityQueues());
    });

    svr.Delete(R"(/api/priority-queue/([A-Za-z0-9\-_]+))", [&manager, &auth](const httplib::Request& req, httplib::Response& res) {
        auto admin = requireAdmin(req, res, auth, true);
        if (!admin.has_value()) return;
        std::string reg = req.matches[1];
        json result = manager.cancelFromPriorityQueue(reg);
        sendJson(res, result.value("code", 200), result);
    });

    svr.Get("/api/reservations", [&manager, &auth](const httplib::Request& req, httplib::Response& res) {
        auto admin = requireAdmin(req, res, auth, false);
        if (!admin.has_value()) return;
        sendJson(res, 200, manager.getReservations());
    });

    svr.Post("/api/reservations", [&manager, &auth](const httplib::Request& req, httplib::Response& res) {
        auto admin = requireAdmin(req, res, auth, true);
        if (!admin.has_value()) return;
        try {
            json body = json::parse(req.body);
            json result = manager.createReservation(
                body.value("registrationNumber", ""),
                body.value("vehicleType", "CAR"),
                body.value("accessibleEligible", false),
                body.value("durationMinutes", 30),
                body.value("slotId", "")
            );
            sendJson(res, result.value("code", 200), result);
        } catch (const std::exception& e) {
            sendJson(res, 400, {{"ok", false}, {"error", e.what()}});
        }
    });

    svr.Delete(R"(/api/reservations/([A-Za-z0-9\-_]+))", [&manager, &auth](const httplib::Request& req, httplib::Response& res) {
        auto admin = requireAdmin(req, res, auth, true);
        if (!admin.has_value()) return;
        std::string id = req.matches[1];
        json result = manager.cancelReservation(id);
        sendJson(res, result.value("code", 200), result);
    });

    svr.Get("/api/history", [&manager, &auth](const httplib::Request& req, httplib::Response& res) {
        auto admin = requireAdmin(req, res, auth, false);
        if (!admin.has_value()) return;
        std::string search = req.has_param("search") ? req.get_param_value("search") : "";
        std::string type = req.has_param("type") ? req.get_param_value("type") : "";
        std::string date = req.has_param("date") ? req.get_param_value("date") : "";
        std::string sortBy = req.has_param("sortBy") ? req.get_param_value("sortBy") : "entryTime";
        bool asc = req.has_param("order") && (req.get_param_value("order") == "asc" || req.get_param_value("order") == "ASC");
        sendJson(res, 200, manager.getHistory(search, type, date, sortBy, asc));
    });

    svr.Get("/api/history/export", [&manager, &auth](const httplib::Request& req, httplib::Response& res) {
        auto admin = requireAdmin(req, res, auth, false);
        if (!admin.has_value()) return;
        res.status = 200;
        res.set_header("Content-Disposition", "attachment; filename=\"parking_history.csv\"");
        res.set_content(manager.exportHistoryCsv(), "text/csv; charset=utf-8");
    });

    svr.Get(R"(/api/receipt/([A-Za-z0-9\-_]+))", [&manager, &auth](const httplib::Request& req, httplib::Response& res) {
        auto admin = requireAdmin(req, res, auth, false);
        if (!admin.has_value()) return;
        json result = manager.getReceiptByRecordId(req.matches[1]);
        sendJson(res, result.value("ok", false) ? 200 : 404, result);
    });

    svr.Get("/api/analytics", [&manager, &auth](const httplib::Request& req, httplib::Response& res) {
        auto admin = requireAdmin(req, res, auth, false);
        if (!admin.has_value()) return;
        sendJson(res, 200, manager.getAnalytics());
    });

    svr.Get("/api/structures/hash-table", [&manager, &auth](const httplib::Request& req, httplib::Response& res) {
        auto admin = requireAdmin(req, res, auth, false);
        if (!admin.has_value()) return;
        std::string search = req.has_param("search") ? req.get_param_value("search") : "";
        sendJson(res, 200, manager.getHashTableVisualizer(search));
    });

    svr.Get("/api/structures/queue", [&manager, &auth](const httplib::Request& req, httplib::Response& res) {
        auto admin = requireAdmin(req, res, auth, false);
        if (!admin.has_value()) return;
        sendJson(res, 200, manager.getFifoQueues());
    });

    svr.Get("/api/structures/heap", [&manager, &auth](const httplib::Request& req, httplib::Response& res) {
        auto admin = requireAdmin(req, res, auth, false);
        if (!admin.has_value()) return;
        sendJson(res, 200, manager.getPriorityQueues());
    });

    svr.Get("/api/structures/operations", [&manager, &auth](const httplib::Request& req, httplib::Response& res) {
        auto admin = requireAdmin(req, res, auth, false);
        if (!admin.has_value()) return;
        sendJson(res, 200, manager.getOperationsSummary());
    });

    svr.Post("/api/demo/switch-config", [&manager, &auth](const httplib::Request& req, httplib::Response& res) {
        auto admin = requireAdmin(req, res, auth, true);
        if (!admin.has_value()) return;
        try {
            json body = json::parse(req.body);
            std::string cfg = body.value("config", "default50");
            json result = manager.switchConfig(cfg);
            auth.recordAudit(admin->userId, admin->email, "ADMIN", "CONFIG_SWITCH", cfg);
            sendJson(res, result.value("ok", false) ? 200 : 400, result);
        } catch (const std::exception& e) {
            sendJson(res, 400, {{"ok", false}, {"error", e.what()}});
        }
    });

    svr.Post("/api/demo/populate", [&manager, &auth](const httplib::Request& req, httplib::Response& res) {
        auto admin = requireAdmin(req, res, auth, true);
        if (!admin.has_value()) return;
        json result = manager.populateDemoScenario();
        auth.recordAudit(admin->userId, admin->email, "ADMIN", "DEMO_POPULATE", "lot");
        sendJson(res, 200, result);
    });

    svr.Post("/api/demo/reset", [&manager, &auth](const httplib::Request& req, httplib::Response& res) {
        auto admin = requireAdmin(req, res, auth, true);
        if (!admin.has_value()) return;
        json result = manager.resetLot();
        auth.recordAudit(admin->userId, admin->email, "ADMIN", "DEMO_RESET", "lot");
        sendJson(res, 200, result);
    });
}

} // namespace sps
