#pragma once

#include <cstdint>
#include <string>

#include "Types.h"

namespace sps {

class Vehicle {
public:
    std::string registrationNumber;   // Normalized uppercase alphanumeric key
    VehicleType type = VehicleType::CAR;
    std::string parkingSlotId;        // Empty when waiting
    int64_t arrivalTime = 0;          // Epoch seconds when vehicle entered system
    int64_t entryTime = 0;            // Epoch seconds when parked in a slot (billing starts here)
    int64_t exitTime = 0;             // Epoch seconds when exited
    PriorityCategory priority = PriorityCategory::REGULAR;
    VehicleStatus status = VehicleStatus::WAITING;
    bool accessibleEligible = false;
    bool emergencyVerified = false;
    std::string reservationRef;
    uint64_t arrivalSequence = 0;     // Monotonic FIFO tie-breaker
    std::string ownerNote;

    Vehicle() = default;

    int priorityValue() const { return static_cast<int>(priority); }

    SlotCategory targetSlotCategory() const {
        return requiredSlotCategory(type);
    }

    json toJson() const {
        return json{
            {"registrationNumber", registrationNumber},
            {"vehicleType", vehicleTypeToString(type)},
            {"parkingSlotId", parkingSlotId},
            {"slotCategory", slotCategoryToString(targetSlotCategory())},
            {"arrivalTime", arrivalTime},
            {"arrivalTimeFormatted", formatEpochLocal(arrivalTime)},
            {"entryTime", entryTime},
            {"entryTimeFormatted", formatEpochLocal(entryTime)},
            {"exitTime", exitTime},
            {"exitTimeFormatted", formatEpochLocal(exitTime)},
            {"priorityCategory", priorityToString(priority)},
            {"priorityLabel", priorityLabel(priority)},
            {"priorityValue", priorityValue()},
            {"status", vehicleStatusToString(status)},
            {"accessibleEligible", accessibleEligible},
            {"emergencyVerified", emergencyVerified},
            {"reservationRef", reservationRef},
            {"arrivalSequence", arrivalSequence},
            {"ownerNote", ownerNote}
        };
    }

    static Vehicle fromJson(const json& j) {
        Vehicle v;
        v.registrationNumber = normalizeRegistration(j.value("registrationNumber", ""));
        v.type = stringToVehicleType(j.value("vehicleType", "CAR"));
        v.parkingSlotId = j.value("parkingSlotId", "");
        v.arrivalTime = j.value("arrivalTime", int64_t{0});
        v.entryTime = j.value("entryTime", int64_t{0});
        v.exitTime = j.value("exitTime", int64_t{0});
        v.priority = stringToPriority(j.value("priorityCategory", "REGULAR"));
        v.status = stringToVehicleStatus(j.value("status", "WAITING"));
        v.accessibleEligible = j.value("accessibleEligible", false);
        v.emergencyVerified = j.value("emergencyVerified", false);
        v.reservationRef = j.value("reservationRef", "");
        v.arrivalSequence = j.value("arrivalSequence", uint64_t{0});
        v.ownerNote = j.value("ownerNote", "");
        return v;
    }
};

struct ParkingRecord {
    std::string recordId;
    std::string registrationNumber;
    std::string vehicleType;
    std::string slotId;
    std::string slotCategory;
    std::string priorityCategory;
    int64_t arrivalTime = 0;
    int64_t entryTime = 0;
    int64_t exitTime = 0;
    int64_t waitSeconds = 0;
    int64_t durationSeconds = 0;
    int billedHours = 0;
    double hourlyRate = 0.0;
    double totalCharges = 0.0;
    std::string currency = "INR";
    std::string date;

    json toJson() const {
        return json{
            {"recordId", recordId},
            {"registrationNumber", registrationNumber},
            {"vehicleType", vehicleType},
            {"slotId", slotId},
            {"slotCategory", slotCategory},
            {"priorityCategory", priorityCategory},
            {"arrivalTime", arrivalTime},
            {"arrivalTimeFormatted", formatEpochLocal(arrivalTime)},
            {"entryTime", entryTime},
            {"entryTimeFormatted", formatEpochLocal(entryTime)},
            {"exitTime", exitTime},
            {"exitTimeFormatted", formatEpochLocal(exitTime)},
            {"waitSeconds", waitSeconds},
            {"durationSeconds", durationSeconds},
            {"durationMinutes", durationSeconds / 60.0},
            {"billedHours", billedHours},
            {"hourlyRate", hourlyRate},
            {"totalCharges", totalCharges},
            {"currency", currency},
            {"date", date}
        };
    }

    static ParkingRecord fromJson(const json& j) {
        ParkingRecord r;
        r.recordId = j.value("recordId", "");
        r.registrationNumber = j.value("registrationNumber", "");
        r.vehicleType = j.value("vehicleType", "CAR");
        r.slotId = j.value("slotId", "");
        r.slotCategory = j.value("slotCategory", "STANDARD_CAR");
        r.priorityCategory = j.value("priorityCategory", "REGULAR");
        r.arrivalTime = j.value("arrivalTime", int64_t{0});
        r.entryTime = j.value("entryTime", int64_t{0});
        r.exitTime = j.value("exitTime", int64_t{0});
        r.waitSeconds = j.value("waitSeconds", int64_t{0});
        r.durationSeconds = j.value("durationSeconds", int64_t{0});
        r.billedHours = j.value("billedHours", 0);
        r.hourlyRate = j.value("hourlyRate", 0.0);
        r.totalCharges = j.value("totalCharges", 0.0);
        r.currency = j.value("currency", "INR");
        r.date = j.value("date", formatDateLocal(r.exitTime));
        return r;
    }
};

struct Reservation {
    std::string id;
    std::string registrationNumber;
    VehicleType vehicleType = VehicleType::CAR;
    SlotCategory slotCategory = SlotCategory::STANDARD_CAR;
    std::string slotId;
    bool accessibleEligible = false;
    int64_t createdAt = 0;
    int64_t expiresAt = 0;
    std::string status = "ACTIVE"; // ACTIVE, USED, CANCELLED, EXPIRED

    json toJson() const {
        return json{
            {"id", id},
            {"registrationNumber", registrationNumber},
            {"vehicleType", vehicleTypeToString(vehicleType)},
            {"slotCategory", slotCategoryToString(slotCategory)},
            {"slotId", slotId},
            {"accessibleEligible", accessibleEligible},
            {"createdAt", createdAt},
            {"createdAtFormatted", formatEpochLocal(createdAt)},
            {"expiresAt", expiresAt},
            {"expiresAtFormatted", formatEpochLocal(expiresAt)},
            {"status", status}
        };
    }

    static Reservation fromJson(const json& j) {
        Reservation r;
        r.id = j.value("id", "");
        r.registrationNumber = normalizeRegistration(j.value("registrationNumber", ""));
        r.vehicleType = stringToVehicleType(j.value("vehicleType", "CAR"));
        r.slotCategory = stringToSlotCategory(j.value("slotCategory", "STANDARD_CAR"));
        r.slotId = j.value("slotId", "");
        r.accessibleEligible = j.value("accessibleEligible", false);
        r.createdAt = j.value("createdAt", int64_t{0});
        r.expiresAt = j.value("expiresAt", int64_t{0});
        r.status = j.value("status", "ACTIVE");
        return r;
    }
};

} // namespace sps
