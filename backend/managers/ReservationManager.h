#pragma once

#include <algorithm>
#include <cstdint>
#include <optional>
#include <sstream>
#include <string>
#include <vector>

#include "../models/ParkingSlot.h"
#include "../models/Vehicle.h"

namespace sps {

// ============================================================================
// ReservationManager
// Handles simulated slot reservations:
//   - Confirms vehicle-type / slot-category compatibility & accessible eligibility
//   - Prevents double-booking or duplicate active reservations for a vehicle
//   - Tracks expiration times and automatically releases expired reservations
// ============================================================================
class ReservationManager {
private:
    std::vector<Reservation> reservations_;
    uint64_t nextId_ = 1;

    std::string generateId() {
        std::ostringstream oss;
        oss << "RES" << (1000 + nextId_++);
        return oss.str();
    }

public:
    ReservationManager() = default;

    void clear() {
        reservations_.clear();
        nextId_ = 1;
    }

    const std::vector<Reservation>& all() const { return reservations_; }
    uint64_t nextId() const { return nextId_; }

    void loadFromJson(const json& j) {
        reservations_.clear();
        nextId_ = j.value("nextId", uint64_t{1});
        if (j.contains("items") && j["items"].is_array()) {
            for (const auto& item : j["items"]) {
                reservations_.push_back(Reservation::fromJson(item));
            }
        }
    }

    json toJson() const {
        json items = json::array();
        for (const auto& r : reservations_) {
            items.push_back(r.toJson());
        }
        return json{
            {"nextId", nextId_},
            {"items", items}
        };
    }

    // Expire overdue reservations and clear their slot flags.
    // Returns list of expired reservations for logging/activity feed.
    std::vector<Reservation> releaseExpiredReservations(std::vector<ParkingSlot>& slots, int64_t nowSec) {
        std::vector<Reservation> expired;
        for (auto& res : reservations_) {
            if (res.status == "ACTIVE" && res.expiresAt > 0 && nowSec >= res.expiresAt) {
                res.status = "EXPIRED";
                for (auto& slot : slots) {
                    if (slot.id == res.slotId && slot.reserved && slot.reservationId == res.id) {
                        slot.reserved = false;
                        slot.reservationId.clear();
                        slot.reservedForVehicle.clear();
                        break;
                    }
                }
                expired.push_back(res);
            }
        }
        return expired;
    }

    // Creates a reservation on the nearest available compatible slot (or a requested slotId).
    std::pair<bool, std::string> createReservation(
        const std::string& rawReg,
        VehicleType vehicleType,
        bool accessibleEligible,
        int durationMinutes,
        std::vector<ParkingSlot>& slots,
        const std::string& requestedSlotId,
        Reservation* outRes = nullptr,
        int64_t nowOverride = 0) {

        std::string reg = normalizeRegistration(rawReg);
        if (!isValidRegistration(reg)) {
            return {false, "Invalid vehicle registration number format."};
        }
        if (durationMinutes < 1 || durationMinutes > 1440) {
            return {false, "Reservation duration must be between 1 and 1440 minutes."};
        }

        SlotCategory neededCat = requiredSlotCategory(vehicleType);
        if (neededCat == SlotCategory::ACCESSIBLE_CAR && !accessibleEligible) {
            return {false, "Accessible parking eligibility is required to reserve an accessible slot."};
        }

        // Reject duplicate active reservation for the same vehicle
        for (const auto& existing : reservations_) {
            if (existing.status == "ACTIVE" && existing.registrationNumber == reg) {
                return {false, "Vehicle " + reg + " already has an active reservation (" + existing.id + ")."};
            }
        }

        ParkingSlot* chosen = nullptr;
        if (!requestedSlotId.empty()) {
            for (auto& s : slots) {
                if (s.id == requestedSlotId) {
                    if (s.occupied || s.reserved) {
                        return {false, "Requested slot " + requestedSlotId + " is not available."};
                    }
                    if (!isCompatibleSlot(vehicleType, accessibleEligible, s.category)) {
                        return {false, "Slot " + requestedSlotId + " (" + slotCategoryLabel(s.category) +
                                       ") is incompatible with vehicle type " + vehicleTypeToString(vehicleType) + "."};
                    }
                    chosen = &s;
                    break;
                }
            }
            if (!chosen) {
                return {false, "Requested slot " + requestedSlotId + " does not exist."};
            }
        } else {
            // Find nearest available compatible slot
            for (auto& s : slots) {
                if (!s.occupied && !s.reserved && isCompatibleSlot(vehicleType, accessibleEligible, s.category)) {
                    if (!chosen || s.distanceFromEntrance < chosen->distanceFromEntrance) {
                        chosen = &s;
                    }
                }
            }
            if (!chosen) {
                return {false, "No available compatible slot for reservation in category " + slotCategoryLabel(neededCat) + "."};
            }
        }

        int64_t nowSec = nowOverride > 0 ? nowOverride : nowEpochSeconds();
        Reservation res;
        res.id = generateId();
        res.registrationNumber = reg;
        res.vehicleType = vehicleType;
        res.slotCategory = chosen->category;
        res.slotId = chosen->id;
        res.accessibleEligible = accessibleEligible;
        res.createdAt = nowSec;
        res.expiresAt = nowSec + static_cast<int64_t>(durationMinutes) * 60;
        res.status = "ACTIVE";

        chosen->reserved = true;
        chosen->reservationId = res.id;
        chosen->reservedForVehicle = reg;

        reservations_.push_back(res);
        if (outRes) *outRes = res;
        return {true, "Reserved slot " + chosen->id + " for " + reg + " (Ref: " + res.id + ")."};
    }

    bool cancelReservation(const std::string& id, std::vector<ParkingSlot>& slots, Reservation* outRes = nullptr) {
        for (auto& res : reservations_) {
            if (res.id == id && res.status == "ACTIVE") {
                res.status = "CANCELLED";
                for (auto& slot : slots) {
                    if (slot.id == res.slotId && slot.reserved && slot.reservationId == res.id) {
                        slot.reserved = false;
                        slot.reservationId.clear();
                        slot.reservedForVehicle.clear();
                        break;
                    }
                }
                if (outRes) *outRes = res;
                return true;
            }
        }
        return false;
    }

    Reservation* findActiveByRefOrReg(const std::string& ref, const std::string& reg, int64_t nowSec) {
        std::string normReg = normalizeRegistration(reg);
        for (auto& res : reservations_) {
            if (res.status != "ACTIVE") continue;
            if (res.expiresAt > 0 && nowSec >= res.expiresAt) continue;
            if (!ref.empty() && res.id == ref && res.registrationNumber == normReg) {
                return &res;
            }
            if (ref.empty() && res.registrationNumber == normReg) {
                return &res;
            }
        }
        return nullptr;
    }

    Reservation* findById(const std::string& id) {
        for (auto& res : reservations_) {
            if (res.id == id) return &res;
        }
        return nullptr;
    }

    void markUsed(const std::string& id, std::vector<ParkingSlot>& slots) {
        for (auto& res : reservations_) {
            if (res.id == id) {
                res.status = "USED";
                for (auto& slot : slots) {
                    if (slot.id == res.slotId && slot.reservationId == res.id) {
                        slot.reserved = false;
                        slot.reservationId.clear();
                        slot.reservedForVehicle.clear();
                        break;
                    }
                }
                return;
            }
        }
    }

    int countActive() const {
        int c = 0;
        for (const auto& r : reservations_) {
            if (r.status == "ACTIVE") ++c;
        }
        return c;
    }

    json toApiJson() const {
        json arr = json::array();
        for (auto it = reservations_.rbegin(); it != reservations_.rend(); ++it) {
            arr.push_back(it->toJson());
        }
        return json{
            {"activeCount", countActive()},
            {"totalCount", reservations_.size()},
            {"reservations", arr}
        };
    }
};

} // namespace sps
