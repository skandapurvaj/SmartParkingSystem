#pragma once

#include <cstdint>
#include <string>
#include <vector>

#include "Types.h"

namespace sps {

enum class UserRole {
    USER = 0,
    ADMIN = 1
};

inline std::string roleToString(UserRole r) {
    return r == UserRole::ADMIN ? "ADMIN" : "USER";
}

inline UserRole stringToRole(const std::string& s) {
    if (s == "ADMIN" || s == "admin") return UserRole::ADMIN;
    return UserRole::USER;
}

struct RegisteredVehicle {
    std::string id;
    std::string userId;
    std::string registrationNumber;   // Normalized uppercase alphanumeric
    VehicleType type = VehicleType::CAR;
    std::string nickname;
    bool accessibleRequested = false;
    bool accessibleVerified = false;  // Only ADMIN may set true
    bool emergencyVerified = false;   // Only ADMIN may set true
    int64_t createdAt = 0;

    json toJson() const {
        return json{
            {"id", id},
            {"userId", userId},
            {"registrationNumber", registrationNumber},
            {"vehicleType", vehicleTypeToString(type)},
            {"nickname", nickname},
            {"accessibleRequested", accessibleRequested},
            {"accessibleVerified", accessibleVerified},
            {"emergencyVerified", emergencyVerified},
            {"createdAt", createdAt},
            {"createdAtFormatted", formatEpochLocal(createdAt)}
        };
    }

    static RegisteredVehicle fromJson(const json& j) {
        RegisteredVehicle v;
        v.id = j.value("id", "");
        v.userId = j.value("userId", "");
        v.registrationNumber = normalizeRegistration(j.value("registrationNumber", ""));
        v.type = stringToVehicleType(j.value("vehicleType", "CAR"));
        v.nickname = j.value("nickname", "");
        v.accessibleRequested = j.value("accessibleRequested", false);
        v.accessibleVerified = j.value("accessibleVerified", false);
        v.emergencyVerified = j.value("emergencyVerified", false);
        v.createdAt = j.value("createdAt", int64_t{0});
        return v;
    }
};

struct User {
    std::string id;
    std::string fullName;
    std::string email;                // Lowercase trimmed unique key
    std::string phone;
    std::string passwordHash;         // Encoded Argon2id hash — NEVER returned in API JSON
    UserRole role = UserRole::USER;
    bool active = true;
    int64_t createdAt = 0;
    int64_t lastLoginAt = 0;
    std::vector<RegisteredVehicle> vehicles;

    // Safe serialization for API responses (strictly omits passwordHash!)
    json toPublicJson(bool includeVehicles = true) const {
        json j{
            {"id", id},
            {"fullName", fullName},
            {"email", email},
            {"phone", phone},
            {"role", roleToString(role)},
            {"active", active},
            {"createdAt", createdAt},
            {"createdAtFormatted", formatEpochLocal(createdAt)},
            {"lastLoginAt", lastLoginAt},
            {"lastLoginFormatted", lastLoginAt > 0 ? formatEpochLocal(lastLoginAt) : ""}
        };
        if (includeVehicles) {
            json arr = json::array();
            for (const auto& v : vehicles) {
                arr.push_back(v.toJson());
            }
            j["vehicles"] = arr;
            j["vehicleCount"] = vehicles.size();
        }
        return j;
    }

    // Internal storage serialization (includes passwordHash for users.json ONLY)
    json toStorageJson() const {
        json j = toPublicJson(true);
        j["passwordHash"] = passwordHash;
        return j;
    }

    static User fromStorageJson(const json& j) {
        User u;
        u.id = j.value("id", "");
        u.fullName = j.value("fullName", "");
        u.email = j.value("email", "");
        u.phone = j.value("phone", "");
        u.passwordHash = j.value("passwordHash", "");
        u.role = stringToRole(j.value("role", "USER"));
        u.active = j.value("active", true);
        u.createdAt = j.value("createdAt", int64_t{0});
        u.lastLoginAt = j.value("lastLoginAt", int64_t{0});
        if (j.contains("vehicles") && j["vehicles"].is_array()) {
            for (const auto& vj : j["vehicles"]) {
                u.vehicles.push_back(RegisteredVehicle::fromJson(vj));
            }
        }
        return u;
    }
};

struct Session {
    std::string token;      // Opaque CSPRNG hex token stored in HttpOnly cookie
    std::string csrfToken;  // Separate CSPRNG token required on mutating requests
    std::string userId;
    std::string email;
    std::string fullName;
    UserRole role = UserRole::USER;
    int64_t createdAt = 0;
    int64_t expiresAt = 0;

    json toSafeJson() const {
        return json{
            {"userId", userId},
            {"email", email},
            {"fullName", fullName},
            {"role", roleToString(role)},
            {"csrfToken", csrfToken},
            {"expiresAt", expiresAt},
            {"expiresAtFormatted", formatEpochLocal(expiresAt)}
        };
    }

    json toStorageJson() const {
        return json{
            {"token", token},
            {"csrfToken", csrfToken},
            {"userId", userId},
            {"email", email},
            {"fullName", fullName},
            {"role", roleToString(role)},
            {"createdAt", createdAt},
            {"expiresAt", expiresAt}
        };
    }

    static Session fromStorageJson(const json& j) {
        Session s;
        s.token = j.value("token", "");
        s.csrfToken = j.value("csrfToken", "");
        s.userId = j.value("userId", "");
        s.email = j.value("email", "");
        s.fullName = j.value("fullName", "");
        s.role = stringToRole(j.value("role", "USER"));
        s.createdAt = j.value("createdAt", int64_t{0});
        s.expiresAt = j.value("expiresAt", int64_t{0});
        return s;
    }
};

} // namespace sps
