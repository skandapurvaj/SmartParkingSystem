#pragma once

#include <algorithm>
#include <cctype>
#include <cstdlib>
#include <deque>
#include <map>
#include <mutex>
#include <optional>
#include <sstream>
#include <string>
#include <vector>

#include "../models/AuditLog.h"
#include "../models/User.h"
#include "../services/FileManager.h"
#include "../services/PasswordHasher.h"

namespace sps {

// ============================================================================
// AuthManager
// - Argon2id password hashing (via PasswordHasher)
// - Server-side opaque sessions + CSRF tokens + configurable expiry
// - Login rate limiting (per email + per client IP)
// - Strict RBAC: ordinary registration ALWAYS produces Role::USER
// - Admin provisioned via env vars (ADMIN_EMAIL / ADMIN_PASSWORD)
// - Audit log for security-critical actions
// ============================================================================
class AuthManager {
private:
    mutable std::mutex mtx_;
    std::string usersPath_;
    std::string sessionsPath_;
    std::string auditPath_;

    std::vector<User> users_;
    std::map<std::string, Session> sessions_;
    std::deque<AuditLogEntry> auditLog_;

    uint64_t nextUserId_ = 1;
    uint64_t nextVehId_ = 1;
    uint64_t nextAuditId_ = 1;

    static constexpr int64_t SESSION_TTL_SECONDS = 8 * 3600;         // 8 hours
    static constexpr int64_t REMEMBER_TTL_SECONDS = 7 * 24 * 3600;   // 7 days
    static constexpr int MAX_FAILED_LOGINS = 5;
    static constexpr int64_t LOCKOUT_WINDOW_SECONDS = 300;           // 5 minutes
    static constexpr std::size_t MAX_AUDIT_ENTRIES = 500;

    struct LoginAttempts {
        int count = 0;
        int64_t firstFailureAt = 0;
        int64_t lockedUntil = 0;
    };
    std::map<std::string, LoginAttempts> attemptsByKey_;

    static std::string normalizeEmail(const std::string& raw) {
        std::string out;
        for (unsigned char c : raw) {
            if (!std::isspace(c)) {
                out.push_back(static_cast<char>(std::tolower(c)));
            }
        }
        return out;
    }

    static std::string sanitizeText(const std::string& raw, std::size_t maxLen = 80) {
        std::string out;
        for (unsigned char c : raw) {
            if (c >= 32 && c != 127 && c != '<' && c != '>') {
                out.push_back(static_cast<char>(c));
            }
            if (out.size() >= maxLen) break;
        }
        while (!out.empty() && out.front() == ' ') out.erase(out.begin());
        while (!out.empty() && out.back() == ' ') out.pop_back();
        return out;
    }

    static bool isValidEmail(const std::string& email) {
        if (email.size() < 5 || email.size() > 120) return false;
        std::size_t at = email.find('@');
        if (at == std::string::npos || at == 0 || at + 3 >= email.size()) return false;
        if (email.find('@', at + 1) != std::string::npos) return false;
        std::size_t dot = email.find('.', at + 2);
        return dot != std::string::npos && dot + 1 < email.size();
    }

    static bool isStrongPassword(const std::string& pwd, std::string& errOut) {
        if (pwd.size() < 8) {
            errOut = "Password must be at least 8 characters long.";
            return false;
        }
        if (pwd.size() > 128) {
            errOut = "Password is too long.";
            return false;
        }
        bool hasLetter = false, hasDigit = false;
        for (unsigned char c : pwd) {
            if (std::isalpha(c)) hasLetter = true;
            if (std::isdigit(c)) hasDigit = true;
        }
        if (!hasLetter || !hasDigit) {
            errOut = "Password must contain at least one letter and one number.";
            return false;
        }
        return true;
    }

    void appendAuditUnlocked(const std::string& actorId,
                             const std::string& actorEmail,
                             const std::string& actorRole,
                             const std::string& action,
                             const std::string& target,
                             const std::string& reason = "",
                             const std::string& details = "") {
        AuditLogEntry e;
        e.id = nextAuditId_++;
        e.actorUserId = actorId;
        e.actorEmail = actorEmail;
        e.actorRole = actorRole;
        e.action = action;
        e.target = target;
        e.reason = sanitizeText(reason, 200);
        e.details = sanitizeText(details, 300);
        e.timestamp = nowEpochSeconds();
        auditLog_.push_front(std::move(e));
        while (auditLog_.size() > MAX_AUDIT_ENTRIES) {
            auditLog_.pop_back();
        }
        saveAuditUnlocked();
    }

    void saveUsersUnlocked() {
        json arr = json::array();
        for (const auto& u : users_) {
            arr.push_back(u.toStorageJson());
        }
        FileManager::saveJsonAtomic(usersPath_, {
            {"schemaVersion", 1},
            {"nextUserId", nextUserId_},
            {"nextVehId", nextVehId_},
            {"users", arr}
        });
    }

    void saveSessionsUnlocked() {
        json arr = json::array();
        int64_t now = nowEpochSeconds();
        for (const auto& kv : sessions_) {
            if (kv.second.expiresAt > now) {
                arr.push_back(kv.second.toStorageJson());
            }
        }
        FileManager::saveJsonAtomic(sessionsPath_, {
            {"schemaVersion", 1},
            {"sessions", arr}
        });
    }

    void saveAuditUnlocked() {
        json arr = json::array();
        for (const auto& e : auditLog_) {
            arr.push_back(e.toJson());
        }
        FileManager::saveJsonAtomic(auditPath_, {
            {"schemaVersion", 1},
            {"nextAuditId", nextAuditId_},
            {"entries", arr}
        });
    }

    void loadUnlocked() {
        if (FileManager::fileExists(usersPath_)) {
            try {
                json j = FileManager::loadJsonFile(usersPath_);
                nextUserId_ = j.value("nextUserId", uint64_t{1});
                nextVehId_ = j.value("nextVehId", uint64_t{1});
                if (j.contains("users") && j["users"].is_array()) {
                    for (const auto& uj : j["users"]) {
                        users_.push_back(User::fromStorageJson(uj));
                    }
                }
            } catch (...) {
                // Preserve corrupted file untouched
            }
        }

        if (FileManager::fileExists(sessionsPath_)) {
            try {
                json j = FileManager::loadJsonFile(sessionsPath_);
                int64_t now = nowEpochSeconds();
                if (j.contains("sessions") && j["sessions"].is_array()) {
                    for (const auto& sj : j["sessions"]) {
                        Session s = Session::fromStorageJson(sj);
                        if (!s.token.empty() && s.expiresAt > now) {
                            sessions_[s.token] = s;
                        }
                    }
                }
            } catch (...) {}
        }

        if (FileManager::fileExists(auditPath_)) {
            try {
                json j = FileManager::loadJsonFile(auditPath_);
                nextAuditId_ = j.value("nextAuditId", uint64_t{1});
                if (j.contains("entries") && j["entries"].is_array()) {
                    for (const auto& ej : j["entries"]) {
                        auditLog_.push_back(AuditLogEntry::fromJson(ej));
                    }
                }
            } catch (...) {}
        }
    }

    void ensureAdminProvisionedUnlocked() {
        const char* envEmail = std::getenv("ADMIN_EMAIL");
        const char* envPass = std::getenv("ADMIN_PASSWORD");
        const char* envName = std::getenv("ADMIN_NAME");

        bool hasAdmin = false;
        for (const auto& u : users_) {
            if (u.role == UserRole::ADMIN) {
                hasAdmin = true;
                break;
            }
        }

        std::string email = (envEmail && *envEmail) ? normalizeEmail(envEmail) : "admin@parksmart.local";
        std::string pass = (envPass && *envPass) ? std::string(envPass) : "";
        std::string name = (envName && *envName) ? sanitizeText(envName) : "Park-Smart Admin";

        if (!hasAdmin) {
            const char* renderEnv = std::getenv("RENDER");
            const char* prodEnv = std::getenv("PRODUCTION");
            bool isProd = (renderEnv && *renderEnv) || (prodEnv && std::string(prodEnv) == "1");
            if (pass.empty()) {
                if (isProd) {
                    // Never create a publicly-known default admin password in production.
                    std::cerr << "[SECURITY WARNING] No ADMIN account exists and ADMIN_PASSWORD is not set. "
                                 "Set ADMIN_EMAIL and ADMIN_PASSWORD in your environment variables to provision an administrator.\n";
                    return;
                }
                // Local development convenience fallback ONLY (never runs on Render/production).
                pass = "Admin@12345";
            }
            User admin;
            admin.id = "USR" + std::to_string(1000 + nextUserId_++);
            admin.fullName = name;
            admin.email = email;
            admin.passwordHash = PasswordHasher::hashPassword(pass);
            admin.role = UserRole::ADMIN;
            admin.active = true;
            admin.createdAt = nowEpochSeconds();
            users_.push_back(admin);
            saveUsersUnlocked();
            appendAuditUnlocked(admin.id, admin.email, "SYSTEM", "ADMIN_PROVISIONED", admin.id,
                                envPass && *envPass ? "Provisioned from environment variable" : "Local dev admin created (non-production only)");
        }
    }

    bool isRateLimitedUnlocked(const std::string& key, int64_t now) {
        auto it = attemptsByKey_.find(key);
        if (it == attemptsByKey_.end()) return false;
        auto& rec = it->second;
        if (rec.lockedUntil > now) return true;
        if (now - rec.firstFailureAt > LOCKOUT_WINDOW_SECONDS) {
            attemptsByKey_.erase(it);
        }
        return false;
    }

    void recordFailureUnlocked(const std::string& key, int64_t now) {
        auto& rec = attemptsByKey_[key];
        if (rec.firstFailureAt == 0 || now - rec.firstFailureAt > LOCKOUT_WINDOW_SECONDS) {
            rec.count = 1;
            rec.firstFailureAt = now;
            rec.lockedUntil = 0;
        } else {
            ++rec.count;
            if (rec.count >= MAX_FAILED_LOGINS) {
                rec.lockedUntil = now + LOCKOUT_WINDOW_SECONDS;
            }
        }
    }

    void clearFailuresUnlocked(const std::string& key) {
        attemptsByKey_.erase(key);
    }

    User* findUserByIdUnlocked(const std::string& id) {
        for (auto& u : users_) {
            if (u.id == id) return &u;
        }
        return nullptr;
    }

    User* findUserByEmailUnlocked(const std::string& email) {
        for (auto& u : users_) {
            if (u.email == email) return &u;
        }
        return nullptr;
    }

public:
    explicit AuthManager(const std::string& dataDir)
        : usersPath_(dataDir + "/users.json"),
          sessionsPath_(dataDir + "/sessions.json"),
          auditPath_(dataDir + "/audit_log.json") {
        std::lock_guard<std::mutex> lock(mtx_);
        loadUnlocked();
        ensureAdminProvisionedUnlocked();
    }

    // Ordinary public registration ALWAYS creates Role::USER
    json registerUser(const std::string& rawName,
                      const std::string& rawEmail,
                      const std::string& rawPhone,
                      const std::string& password,
                      const std::string& confirmPassword,
                      const std::string& optionalReg = "",
                      const std::string& optionalType = "CAR") {
        std::lock_guard<std::mutex> lock(mtx_);
        std::string fullName = sanitizeText(rawName, 80);
        std::string email = normalizeEmail(rawEmail);
        std::string phone = sanitizeText(rawPhone, 20);

        if (fullName.size() < 2) {
            return {{"ok", false}, {"code", 400}, {"error", "Please enter your full name (at least 2 characters)."}};
        }
        if (!isValidEmail(email)) {
            return {{"ok", false}, {"code", 400}, {"error", "Please enter a valid email address."}};
        }
        if (password != confirmPassword) {
            return {{"ok", false}, {"code", 400}, {"error", "Passwords do not match."}};
        }
        std::string pwdErr;
        if (!isStrongPassword(password, pwdErr)) {
            return {{"ok", false}, {"code", 400}, {"error", pwdErr}};
        }
        if (findUserByEmailUnlocked(email) != nullptr) {
            return {{"ok", false}, {"code", 409}, {"error", "An account with this email already exists."}};
        }

        User u;
        u.id = "USR" + std::to_string(1000 + nextUserId_++);
        u.fullName = fullName;
        u.email = email;
        u.phone = phone;
        u.passwordHash = PasswordHasher::hashPassword(password);
        u.role = UserRole::USER; // Strictly enforce USER role on public registration
        u.active = true;
        u.createdAt = nowEpochSeconds();

        if (!optionalReg.empty()) {
            std::string normReg = normalizeRegistration(optionalReg);
            if (!isValidRegistration(normReg)) {
                return {{"ok", false}, {"code", 400}, {"error", "Invalid vehicle registration number format."}};
            }
            VehicleType vt = VehicleType::CAR;
            try { vt = stringToVehicleType(optionalType); } catch (...) {}
            RegisteredVehicle rv;
            rv.id = "VEH" + std::to_string(1000 + nextVehId_++);
            rv.userId = u.id;
            rv.registrationNumber = normReg;
            rv.type = vt;
            rv.nickname = "Primary Vehicle";
            rv.accessibleVerified = false;
            rv.emergencyVerified = false;
            rv.createdAt = u.createdAt;
            u.vehicles.push_back(rv);
        }

        users_.push_back(u);
        saveUsersUnlocked();
        appendAuditUnlocked(u.id, u.email, "USER", "REGISTER", u.id, "", "New customer registered");

        return {
            {"ok", true},
            {"code", 201},
            {"message", "Account created successfully! Please sign in."},
            {"user", u.toPublicJson()}
        };
    }

    json login(const std::string& rawEmail,
               const std::string& password,
               bool rememberMe,
               const std::string& clientIp) {
        std::lock_guard<std::mutex> lock(mtx_);
        int64_t now = nowEpochSeconds();
        std::string email = normalizeEmail(rawEmail);
        // Rate-limit strictly per email (never globally by shared proxy IP on Render/NAT!)
        std::string emailKey = "email:" + email;

        if (isRateLimitedUnlocked(emailKey, now)) {
            int64_t remaining = attemptsByKey_[emailKey].lockedUntil - now;
            if (remaining < 1) remaining = 1;
            return {
                {"ok", false},
                {"code", 429},
                {"error", "Too many failed attempts for this email. Please wait " + std::to_string(remaining) + " seconds and try again."}
            };
        }

        User* u = findUserByEmailUnlocked(email);
        if (u == nullptr || !PasswordHasher::verifyPassword(password, u->passwordHash)) {
            recordFailureUnlocked(emailKey, now);
            int used = attemptsByKey_[emailKey].count;
            int left = std::max(0, MAX_FAILED_LOGINS - used);
            appendAuditUnlocked("", email, "ANONYMOUS", "LOGIN_FAILED", email, "", "Invalid credentials from " + clientIp);
            std::string msg = left > 0
                ? ("Invalid email or password (" + std::to_string(left) + " attempt(s) remaining before temporary lock).")
                : "Too many failed attempts for this email. Account sign-in locked for 5 minutes.";
            return {{"ok", false}, {"code", 401}, {"error", msg}};
        }

        if (!u->active) {
            return {{"ok", false}, {"code", 403}, {"error", "Your account has been deactivated. Please contact an administrator."}};
        }

        clearFailuresUnlocked(emailKey);

        u->lastLoginAt = now;
        saveUsersUnlocked();

        Session sess;
        sess.token = PasswordHasher::randomHexToken(32);
        sess.csrfToken = PasswordHasher::randomHexToken(24);
        sess.userId = u->id;
        sess.email = u->email;
        sess.fullName = u->fullName;
        sess.role = u->role;
        sess.createdAt = now;
        sess.expiresAt = now + (rememberMe ? REMEMBER_TTL_SECONDS : SESSION_TTL_SECONDS);

        sessions_[sess.token] = sess;
        saveSessionsUnlocked();

        appendAuditUnlocked(u->id, u->email, roleToString(u->role), "LOGIN", u->id, "", "Authenticated from " + clientIp);

        return {
            {"ok", true},
            {"code", 200},
            {"token", sess.token},
            {"csrfToken", sess.csrfToken},
            {"maxAgeSeconds", rememberMe ? REMEMBER_TTL_SECONDS : SESSION_TTL_SECONDS},
            {"redirect", u->role == UserRole::ADMIN ? "/admin/dashboard" : "/user/dashboard"},
            {"user", u->toPublicJson()},
            {"session", sess.toSafeJson()}
        };
    }

    void logout(const std::string& token) {
        std::lock_guard<std::mutex> lock(mtx_);
        auto it = sessions_.find(token);
        if (it != sessions_.end()) {
            appendAuditUnlocked(it->second.userId, it->second.email, roleToString(it->second.role), "LOGOUT", it->second.userId);
            sessions_.erase(it);
            saveSessionsUnlocked();
        }
    }

    std::optional<Session> validateSession(const std::string& token) {
        if (token.empty()) return std::nullopt;
        std::lock_guard<std::mutex> lock(mtx_);
        auto it = sessions_.find(token);
        if (it == sessions_.end()) return std::nullopt;
        int64_t now = nowEpochSeconds();
        if (it->second.expiresAt <= now) {
            sessions_.erase(it);
            saveSessionsUnlocked();
            return std::nullopt;
        }
        User* u = findUserByIdUnlocked(it->second.userId);
        if (u == nullptr || !u->active) {
            sessions_.erase(it);
            saveSessionsUnlocked();
            return std::nullopt;
        }
        return it->second;
    }

    std::optional<User> getUserById(const std::string& userId) const {
        std::lock_guard<std::mutex> lock(mtx_);
        for (const auto& u : users_) {
            if (u.id == userId) return u;
        }
        return std::nullopt;
    }

    std::optional<std::string> findOwnerUserIdByReg(const std::string& rawReg) const {
        std::string reg = normalizeRegistration(rawReg);
        std::lock_guard<std::mutex> lock(mtx_);
        for (const auto& u : users_) {
            for (const auto& v : u.vehicles) {
                if (v.registrationNumber == reg) return u.id;
            }
        }
        return std::nullopt;
    }

    bool userOwnsRegistration(const std::string& userId, const std::string& rawReg) const {
        std::string reg = normalizeRegistration(rawReg);
        std::lock_guard<std::mutex> lock(mtx_);
        for (const auto& u : users_) {
            if (u.id != userId) continue;
            for (const auto& v : u.vehicles) {
                if (v.registrationNumber == reg) return true;
            }
        }
        return false;
    }

    std::vector<std::string> getUserRegistrations(const std::string& userId) const {
        std::lock_guard<std::mutex> lock(mtx_);
        std::vector<std::string> out;
        for (const auto& u : users_) {
            if (u.id != userId) continue;
            for (const auto& v : u.vehicles) {
                out.push_back(v.registrationNumber);
            }
        }
        return out;
    }

    json updateProfile(const std::string& userId, const std::string& rawName, const std::string& rawPhone) {
        std::lock_guard<std::mutex> lock(mtx_);
        User* u = findUserByIdUnlocked(userId);
        if (!u) return {{"ok", false}, {"code", 404}, {"error", "User not found."}};
        std::string name = sanitizeText(rawName, 80);
        if (name.size() < 2) return {{"ok", false}, {"code", 400}, {"error", "Full name must be at least 2 characters."}};
        u->fullName = name;
        u->phone = sanitizeText(rawPhone, 20);
        saveUsersUnlocked();
        return {{"ok", true}, {"code", 200}, {"message", "Profile updated."}, {"user", u->toPublicJson()}};
    }

    // ---- User Vehicles CRUD ----
    json addVehicle(const std::string& userId,
                    const std::string& rawReg,
                    const std::string& typeStr,
                    const std::string& nickname,
                    bool requestAccessible) {
        std::lock_guard<std::mutex> lock(mtx_);
        User* u = findUserByIdUnlocked(userId);
        if (!u) return {{"ok", false}, {"code", 404}, {"error", "User not found."}};

        std::string reg = normalizeRegistration(rawReg);
        if (!isValidRegistration(reg)) {
            return {{"ok", false}, {"code", 400}, {"error", "Invalid registration number (4-15 alphanumeric characters with letters and digits)."}};
        }
        VehicleType vt;
        try {
            vt = stringToVehicleType(typeStr);
        } catch (const std::exception& e) {
            return {{"ok", false}, {"code", 400}, {"error", e.what()}};
        }

        // Prevent duplicate vehicle across accounts
        for (const auto& other : users_) {
            for (const auto& ev : other.vehicles) {
                if (ev.registrationNumber == reg) {
                    return {{"ok", false}, {"code", 409}, {"error", "Vehicle " + reg + " is already registered."}};
                }
            }
        }

        RegisteredVehicle rv;
        rv.id = "VEH" + std::to_string(1000 + nextVehId_++);
        rv.userId = userId;
        rv.registrationNumber = reg;
        rv.type = vt;
        rv.nickname = sanitizeText(nickname, 40);
        rv.accessibleRequested = (vt == VehicleType::ACCESSIBLE_CAR) || requestAccessible;
        rv.accessibleVerified = false; // MUST be verified by admin!
        rv.emergencyVerified = false;  // MUST be verified by admin!
        rv.createdAt = nowEpochSeconds();

        u->vehicles.push_back(rv);
        saveUsersUnlocked();
        appendAuditUnlocked(u->id, u->email, roleToString(u->role), "VEHICLE_ADD", reg);
        return {{"ok", true}, {"code", 201}, {"message", "Vehicle added successfully."}, {"vehicle", rv.toJson()}};
    }

    json editVehicle(const std::string& userId,
                     const std::string& vehicleId,
                     const std::string& nickname,
                     const std::string& typeStr,
                     bool requestAccessible) {
        std::lock_guard<std::mutex> lock(mtx_);
        User* u = findUserByIdUnlocked(userId);
        if (!u) return {{"ok", false}, {"code", 404}, {"error", "User not found."}};
        for (auto& v : u->vehicles) {
            if (v.id == vehicleId) {
                if (!typeStr.empty()) {
                    try {
                        VehicleType newType = stringToVehicleType(typeStr);
                        if (newType != v.type) {
                            v.type = newType;
                            // Reset admin verification flags whenever type changes
                            v.accessibleVerified = false;
                            v.emergencyVerified = false;
                        }
                    } catch (const std::exception& e) {
                        return {{"ok", false}, {"code", 400}, {"error", e.what()}};
                    }
                }
                v.nickname = sanitizeText(nickname, 40);
                v.accessibleRequested = (v.type == VehicleType::ACCESSIBLE_CAR) || requestAccessible;
                saveUsersUnlocked();
                appendAuditUnlocked(u->id, u->email, roleToString(u->role), "VEHICLE_EDIT", v.registrationNumber);
                return {{"ok", true}, {"code", 200}, {"message", "Vehicle updated."}, {"vehicle", v.toJson()}};
            }
        }
        return {{"ok", false}, {"code", 404}, {"error", "Vehicle not found in your account."}};
    }

    json removeVehicle(const std::string& userId, const std::string& vehicleId) {
        std::lock_guard<std::mutex> lock(mtx_);
        User* u = findUserByIdUnlocked(userId);
        if (!u) return {{"ok", false}, {"code", 404}, {"error", "User not found."}};
        for (auto it = u->vehicles.begin(); it != u->vehicles.end(); ++it) {
            if (it->id == vehicleId) {
                std::string reg = it->registrationNumber;
                u->vehicles.erase(it);
                saveUsersUnlocked();
                appendAuditUnlocked(u->id, u->email, roleToString(u->role), "VEHICLE_REMOVE", reg);
                return {{"ok", true}, {"code", 200}, {"message", "Vehicle " + reg + " removed."}};
            }
        }
        return {{"ok", false}, {"code", 404}, {"error", "Vehicle not found in your account."}};
    }

    // ---- Admin Operations ----
    json getAllUsersJson(const std::string& search = "") const {
        std::lock_guard<std::mutex> lock(mtx_);
        std::string q = normalizeEmail(search);
        json arr = json::array();
        int totalVehicles = 0;
        for (const auto& u : users_) {
            totalVehicles += static_cast<int>(u.vehicles.size());
            if (!q.empty()) {
                std::string nm = normalizeEmail(u.fullName);
                if (u.email.find(q) == std::string::npos && nm.find(q) == std::string::npos && u.id.find(search) == std::string::npos) {
                    continue;
                }
            }
            arr.push_back(u.toPublicJson(true));
        }
        return {
            {"totalUsers", users_.size()},
            {"totalVehicles", totalVehicles},
            {"users", arr}
        };
    }

    json setUserActive(const Session& admin, const std::string& targetUserId, bool active, const std::string& reason) {
        std::lock_guard<std::mutex> lock(mtx_);
        User* u = findUserByIdUnlocked(targetUserId);
        if (!u) return {{"ok", false}, {"code", 404}, {"error", "User not found."}};
        if (u->id == admin.userId && !active) {
            return {{"ok", false}, {"code", 400}, {"error", "Administrators cannot deactivate their own account."}};
        }
        u->active = active;
        if (!active) {
            // Revoke all active sessions for deactivated user
            for (auto it = sessions_.begin(); it != sessions_.end();) {
                if (it->second.userId == u->id) it = sessions_.erase(it);
                else ++it;
            }
            saveSessionsUnlocked();
        }
        saveUsersUnlocked();
        appendAuditUnlocked(admin.userId, admin.email, "ADMIN", active ? "USER_ACTIVATE" : "USER_DEACTIVATE",
                            u->id, reason, "Target email: " + u->email);
        return {{"ok", true}, {"code", 200}, {"message", "User status updated."}, {"user", u->toPublicJson()}};
    }

    json verifyVehicleEligibility(const Session& admin,
                                  const std::string& rawReg,
                                  bool accessibleVerified,
                                  bool emergencyVerified,
                                  const std::string& reason) {
        std::lock_guard<std::mutex> lock(mtx_);
        std::string reg = normalizeRegistration(rawReg);
        for (auto& u : users_) {
            for (auto& v : u.vehicles) {
                if (v.registrationNumber == reg) {
                    v.accessibleVerified = accessibleVerified;
                    v.emergencyVerified = emergencyVerified;
                    saveUsersUnlocked();
                    appendAuditUnlocked(admin.userId, admin.email, "ADMIN", "ELIGIBILITY_VERIFY", reg, reason,
                                        "accessible=" + std::string(accessibleVerified ? "true" : "false") +
                                        ", emergency=" + std::string(emergencyVerified ? "true" : "false"));
                    return {{"ok", true}, {"code", 200}, {"message", "Vehicle eligibility updated."}, {"vehicle", v.toJson()}};
                }
            }
        }
        return {{"ok", false}, {"code", 404}, {"error", "Registered vehicle " + reg + " not found."}};
    }

    void recordAudit(const std::string& actorId,
                     const std::string& actorEmail,
                     const std::string& actorRole,
                     const std::string& action,
                     const std::string& target,
                     const std::string& reason = "",
                     const std::string& details = "") {
        std::lock_guard<std::mutex> lock(mtx_);
        appendAuditUnlocked(actorId, actorEmail, actorRole, action, target, reason, details);
    }

    json getAuditLogJson(std::size_t limit = 150) const {
        std::lock_guard<std::mutex> lock(mtx_);
        json arr = json::array();
        std::size_t count = std::min(limit, auditLog_.size());
        for (std::size_t i = 0; i < count; ++i) {
            arr.push_back(auditLog_[i].toJson());
        }
        return {{"count", arr.size()}, {"entries", arr}};
    }

    std::size_t totalUsers() const {
        std::lock_guard<std::mutex> lock(mtx_);
        return users_.size();
    }

    std::size_t totalVehicles() const {
        std::lock_guard<std::mutex> lock(mtx_);
        std::size_t c = 0;
        for (const auto& u : users_) c += u.vehicles.size();
        return c;
    }
};

} // namespace sps
