#pragma once

#include <cstdint>
#include <string>

#include "Types.h"

namespace sps {

struct AuditLogEntry {
    uint64_t id = 0;
    std::string actorUserId;
    std::string actorEmail;
    std::string actorRole;
    std::string action;      // REGISTER, LOGIN, LOGOUT, ROLE_DENIED, EXIT_OVERRIDE, USER_STATUS, PAYMENT_SUCCESS, etc.
    std::string target;      // Resource ID, registration, or user ID
    std::string reason;
    std::string details;
    int64_t timestamp = 0;

    json toJson() const {
        return json{
            {"id", id},
            {"actorUserId", actorUserId},
            {"actorEmail", actorEmail},
            {"actorRole", actorRole},
            {"action", action},
            {"target", target},
            {"reason", reason},
            {"details", details},
            {"timestamp", timestamp},
            {"timestampFormatted", formatEpochLocal(timestamp)}
        };
    }

    static AuditLogEntry fromJson(const json& j) {
        AuditLogEntry a;
        a.id = j.value("id", uint64_t{0});
        a.actorUserId = j.value("actorUserId", "");
        a.actorEmail = j.value("actorEmail", "");
        a.actorRole = j.value("actorRole", "");
        a.action = j.value("action", "");
        a.target = j.value("target", "");
        a.reason = j.value("reason", "");
        a.details = j.value("details", "");
        a.timestamp = j.value("timestamp", int64_t{0});
        return a;
    }
};

} // namespace sps
