#pragma once

#include <cmath>
#include <cstdint>
#include <map>
#include <string>

#include "../models/Types.h"
#include "../models/Vehicle.h"

namespace sps {

// ============================================================================
// BillingSystem
// Configurable hourly parking charges in INR.
// Rule: Charges apply strictly to actual parked duration (exitTime - entryTime),
//       NOT waiting time. Partial hours are rounded UP to the next full hour
//       (ceiling rule), with a minimum charge of 1 hour if duration > 0 seconds.
// ============================================================================
class BillingSystem {
private:
    std::string currency_ = "INR";
    std::string symbol_ = "₹";
    std::string roundingRule_ = "ceiling_hour_minimum_1";
    std::map<std::string, double> ratesPerHour_ = {
        {"CAR", 30.0},
        {"BIKE", 10.0},
        {"EV", 40.0},
        {"ACCESSIBLE_CAR", 30.0}
    };

public:
    BillingSystem() = default;

    void loadFromConfig(const json& billingJson) {
        currency_ = billingJson.value("currency", std::string("INR"));
        symbol_ = billingJson.value("symbol", std::string("₹"));
        roundingRule_ = billingJson.value("roundingRule", std::string("ceiling_hour_minimum_1"));
        if (billingJson.contains("ratesPerHour") && billingJson["ratesPerHour"].is_object()) {
            for (auto it = billingJson["ratesPerHour"].begin(); it != billingJson["ratesPerHour"].end(); ++it) {
                ratesPerHour_[it.key()] = it.value().get<double>();
            }
        }
    }

    double getHourlyRate(VehicleType type) const {
        std::string key = vehicleTypeToString(type);
        auto it = ratesPerHour_.find(key);
        if (it != ratesPerHour_.end()) return it->second;
        return 30.0;
    }

    double getHourlyRate(const std::string& typeStr) const {
        auto it = ratesPerHour_.find(typeStr);
        if (it != ratesPerHour_.end()) return it->second;
        return 30.0;
    }

    int computeBilledHours(int64_t durationSeconds) const {
        if (durationSeconds <= 0) return 1;
        return static_cast<int>((durationSeconds + 3599) / 3600);
    }

    ParkingRecord createRecord(const std::string& recordId,
                               const Vehicle& vehicle,
                               const std::string& slotCategory,
                               int64_t exitTime) const {
        ParkingRecord r;
        r.recordId = recordId;
        r.registrationNumber = vehicle.registrationNumber;
        r.vehicleType = vehicleTypeToString(vehicle.type);
        r.slotId = vehicle.parkingSlotId;
        r.slotCategory = slotCategory;
        r.priorityCategory = priorityToString(vehicle.priority);
        r.arrivalTime = vehicle.arrivalTime;
        r.entryTime = vehicle.entryTime > 0 ? vehicle.entryTime : exitTime;
        r.exitTime = exitTime >= r.entryTime ? exitTime : r.entryTime;
        r.waitSeconds = (r.entryTime > r.arrivalTime && r.arrivalTime > 0) ? (r.entryTime - r.arrivalTime) : 0;
        r.durationSeconds = r.exitTime - r.entryTime;
        r.billedHours = computeBilledHours(r.durationSeconds);
        r.hourlyRate = getHourlyRate(vehicle.type);
        r.totalCharges = r.billedHours * r.hourlyRate;
        r.currency = currency_;
        r.date = formatDateLocal(r.exitTime);
        return r;
    }

    json generateReceipt(const ParkingRecord& record) const {
        int64_t h = record.durationSeconds / 3600;
        int64_t m = (record.durationSeconds % 3600) / 60;
        int64_t s = record.durationSeconds % 60;
        std::ostringstream durStr;
        durStr << h << "h " << m << "m " << s << "s";

        return json{
            {"receiptId", "RCP-" + record.recordId},
            {"recordId", record.recordId},
            {"registrationNumber", record.registrationNumber},
            {"vehicleType", record.vehicleType},
            {"slotId", record.slotId},
            {"slotCategory", record.slotCategory},
            {"priorityCategory", record.priorityCategory},
            {"arrivalTime", formatEpochLocal(record.arrivalTime)},
            {"entryTime", formatEpochLocal(record.entryTime)},
            {"exitTime", formatEpochLocal(record.exitTime)},
            {"waitDurationSeconds", record.waitSeconds},
            {"parkedDurationSeconds", record.durationSeconds},
            {"parkedDurationFormatted", durStr.str()},
            {"billedHours", record.billedHours},
            {"hourlyRate", record.hourlyRate},
            {"totalCharges", record.totalCharges},
            {"currency", currency_},
            {"symbol", symbol_},
            {"roundingRule", roundingRule_},
            {"note", "Academic simulation receipt. Waiting time is excluded from charges."}
        };
    }

    json toJson() const {
        return json{
            {"currency", currency_},
            {"symbol", symbol_},
            {"roundingRule", roundingRule_},
            {"ratesPerHour", ratesPerHour_}
        };
    }
};

} // namespace sps
