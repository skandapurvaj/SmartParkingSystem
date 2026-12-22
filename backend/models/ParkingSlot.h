#pragma once

#include <string>

#include "Types.h"

namespace sps {

class ParkingSlot {
public:
    std::string id;
    SlotCategory category = SlotCategory::STANDARD_CAR;
    int distanceFromEntrance = 0;
    bool occupied = false;
    bool reserved = false;
    std::string assignedVehicle;
    std::string reservationId;
    std::string reservedForVehicle;
    std::string zone = "A";
    int row = 0;
    int col = 0;

    ParkingSlot() = default;

    std::string statusString() const {
        if (occupied) return "OCCUPIED";
        if (reserved) return "RESERVED";
        return "AVAILABLE";
    }

    json toJson() const {
        return json{
            {"id", id},
            {"category", slotCategoryToString(category)},
            {"categoryLabel", slotCategoryLabel(category)},
            {"distanceFromEntrance", distanceFromEntrance},
            {"occupied", occupied},
            {"reserved", reserved},
            {"status", statusString()},
            {"assignedVehicle", assignedVehicle},
            {"reservationId", reservationId},
            {"reservedForVehicle", reservedForVehicle},
            {"zone", zone},
            {"row", row},
            {"col", col}
        };
    }

    static ParkingSlot fromConfigJson(const json& j) {
        ParkingSlot s;
        s.id = j.at("id").get<std::string>();
        s.category = stringToSlotCategory(j.at("category").get<std::string>());
        s.distanceFromEntrance = j.value("distance", 0);
        s.zone = j.value("zone", "A");
        s.row = j.value("row", 0);
        s.col = j.value("col", 0);
        return s;
    }
};

} // namespace sps
