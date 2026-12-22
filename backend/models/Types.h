#pragma once

#include <algorithm>
#include <cctype>
#include <chrono>
#include <ctime>
#include <iomanip>
#include <sstream>
#include <stdexcept>
#include <string>

#include "json.hpp"

namespace sps {

using json = nlohmann::json;

enum class VehicleType {
    CAR = 0,
    BIKE = 1,
    EV = 2,
    ACCESSIBLE_CAR = 3
};

enum class SlotCategory {
    STANDARD_CAR = 0,
    BIKE = 1,
    EV_CHARGING = 2,
    ACCESSIBLE_CAR = 3
};

// Lower numeric value = higher priority
enum class PriorityCategory {
    EMERGENCY = 1,
    ACCESSIBLE = 2,
    RESERVATION = 3,
    REGULAR = 4
};

enum class VehicleStatus {
    PARKED = 0,
    WAITING = 1,
    EXITED = 2
};

inline std::string normalizeRegistration(const std::string& raw) {
    std::string out;
    out.reserve(raw.size());
    for (unsigned char ch : raw) {
        if (std::isalnum(ch)) {
            out.push_back(static_cast<char>(std::toupper(ch)));
        }
    }
    return out;
}

inline bool isValidRegistration(const std::string& normalized) {
    if (normalized.size() < 4 || normalized.size() > 15) {
        return false;
    }
    bool hasLetter = false;
    bool hasDigit = false;
    for (unsigned char ch : normalized) {
        if (!std::isalnum(ch)) return false;
        if (std::isalpha(ch)) hasLetter = true;
        if (std::isdigit(ch)) hasDigit = true;
    }
    return hasLetter && hasDigit;
}

inline std::string vehicleTypeToString(VehicleType t) {
    switch (t) {
        case VehicleType::CAR: return "CAR";
        case VehicleType::BIKE: return "BIKE";
        case VehicleType::EV: return "EV";
        case VehicleType::ACCESSIBLE_CAR: return "ACCESSIBLE_CAR";
    }
    return "CAR";
}

inline VehicleType stringToVehicleType(const std::string& s) {
    std::string u = s;
    std::transform(u.begin(), u.end(), u.begin(), [](unsigned char c) { return static_cast<char>(std::toupper(c)); });
    if (u == "BIKE" || u == "TWO_WHEELER" || u == "MOTORCYCLE") return VehicleType::BIKE;
    if (u == "EV" || u == "ELECTRIC" || u == "EV_CAR") return VehicleType::EV;
    if (u == "ACCESSIBLE" || u == "ACCESSIBLE_CAR" || u == "DISABLED") return VehicleType::ACCESSIBLE_CAR;
    if (u == "CAR" || u == "STANDARD_CAR" || u == "STANDARD") return VehicleType::CAR;
    throw std::invalid_argument("Unsupported vehicle type: " + s);
}

inline std::string slotCategoryToString(SlotCategory c) {
    switch (c) {
        case SlotCategory::STANDARD_CAR: return "STANDARD_CAR";
        case SlotCategory::BIKE: return "BIKE";
        case SlotCategory::EV_CHARGING: return "EV_CHARGING";
        case SlotCategory::ACCESSIBLE_CAR: return "ACCESSIBLE_CAR";
    }
    return "STANDARD_CAR";
}

inline SlotCategory stringToSlotCategory(const std::string& s) {
    std::string u = s;
    std::transform(u.begin(), u.end(), u.begin(), [](unsigned char c) { return static_cast<char>(std::toupper(c)); });
    if (u == "BIKE") return SlotCategory::BIKE;
    if (u == "EV" || u == "EV_CHARGING") return SlotCategory::EV_CHARGING;
    if (u == "ACCESSIBLE" || u == "ACCESSIBLE_CAR") return SlotCategory::ACCESSIBLE_CAR;
    if (u == "CAR" || u == "STANDARD_CAR" || u == "STANDARD") return SlotCategory::STANDARD_CAR;
    throw std::invalid_argument("Unsupported slot category: " + s);
}

inline std::string slotCategoryLabel(SlotCategory c) {
    switch (c) {
        case SlotCategory::STANDARD_CAR: return "Standard Car";
        case SlotCategory::BIKE: return "Bike";
        case SlotCategory::EV_CHARGING: return "EV Charging";
        case SlotCategory::ACCESSIBLE_CAR: return "Accessible Car";
    }
    return "Standard Car";
}

inline SlotCategory requiredSlotCategory(VehicleType t) {
    switch (t) {
        case VehicleType::CAR: return SlotCategory::STANDARD_CAR;
        case VehicleType::BIKE: return SlotCategory::BIKE;
        case VehicleType::EV: return SlotCategory::EV_CHARGING;
        case VehicleType::ACCESSIBLE_CAR: return SlotCategory::ACCESSIBLE_CAR;
    }
    return SlotCategory::STANDARD_CAR;
}

inline bool isCompatibleSlot(VehicleType vt, bool accessibleEligible, SlotCategory sc) {
    // Physical compatibility and accessible eligibility are strictly enforced.
    // Emergency priority never overrides slot category compatibility.
    switch (sc) {
        case SlotCategory::BIKE:
            return vt == VehicleType::BIKE;
        case SlotCategory::EV_CHARGING:
            return vt == VehicleType::EV;
        case SlotCategory::ACCESSIBLE_CAR:
            return vt == VehicleType::ACCESSIBLE_CAR && accessibleEligible;
        case SlotCategory::STANDARD_CAR:
            return vt == VehicleType::CAR;
    }
    return false;
}

inline std::string priorityToString(PriorityCategory p) {
    switch (p) {
        case PriorityCategory::EMERGENCY: return "EMERGENCY";
        case PriorityCategory::ACCESSIBLE: return "ACCESSIBLE";
        case PriorityCategory::RESERVATION: return "RESERVATION";
        case PriorityCategory::REGULAR: return "REGULAR";
    }
    return "REGULAR";
}

inline std::string priorityLabel(PriorityCategory p) {
    switch (p) {
        case PriorityCategory::EMERGENCY: return "Emergency";
        case PriorityCategory::ACCESSIBLE: return "Accessible";
        case PriorityCategory::RESERVATION: return "Reservation";
        case PriorityCategory::REGULAR: return "Regular";
    }
    return "Regular";
}

inline PriorityCategory stringToPriority(const std::string& s) {
    std::string u = s;
    std::transform(u.begin(), u.end(), u.begin(), [](unsigned char c) { return static_cast<char>(std::toupper(c)); });
    if (u == "EMERGENCY" || u == "1") return PriorityCategory::EMERGENCY;
    if (u == "ACCESSIBLE" || u == "2") return PriorityCategory::ACCESSIBLE;
    if (u == "RESERVATION" || u == "RESERVED" || u == "3") return PriorityCategory::RESERVATION;
    if (u == "REGULAR" || u == "NORMAL" || u == "4") return PriorityCategory::REGULAR;
    throw std::invalid_argument("Unsupported priority category: " + s);
}

inline std::string vehicleStatusToString(VehicleStatus st) {
    switch (st) {
        case VehicleStatus::PARKED: return "PARKED";
        case VehicleStatus::WAITING: return "WAITING";
        case VehicleStatus::EXITED: return "EXITED";
    }
    return "WAITING";
}

inline VehicleStatus stringToVehicleStatus(const std::string& s) {
    if (s == "PARKED") return VehicleStatus::PARKED;
    if (s == "EXITED") return VehicleStatus::EXITED;
    return VehicleStatus::WAITING;
}

inline int64_t nowEpochSeconds() {
    auto now = std::chrono::system_clock::now();
    return std::chrono::duration_cast<std::chrono::seconds>(now.time_since_epoch()).count();
}

inline std::string formatEpochLocal(int64_t epochSec) {
    if (epochSec <= 0) return "";
    std::time_t tt = static_cast<std::time_t>(epochSec);
    std::tm tmBuf{};
#ifdef _WIN32
    localtime_s(&tmBuf, &tt);
#else
    localtime_r(&tt, &tmBuf);
#endif
    std::ostringstream oss;
    oss << std::put_time(&tmBuf, "%Y-%m-%d %H:%M:%S");
    return oss.str();
}

inline std::string formatDateLocal(int64_t epochSec) {
    if (epochSec <= 0) return "";
    std::time_t tt = static_cast<std::time_t>(epochSec);
    std::tm tmBuf{};
#ifdef _WIN32
    localtime_s(&tmBuf, &tt);
#else
    localtime_r(&tt, &tmBuf);
#endif
    std::ostringstream oss;
    oss << std::put_time(&tmBuf, "%Y-%m-%d");
    return oss.str();
}

inline int getHourLocal(int64_t epochSec) {
    if (epochSec <= 0) return 0;
    std::time_t tt = static_cast<std::time_t>(epochSec);
    std::tm tmBuf{};
#ifdef _WIN32
    localtime_s(&tmBuf, &tt);
#else
    localtime_r(&tt, &tmBuf);
#endif
    return tmBuf.tm_hour;
}

} // namespace sps
