#pragma once

#include <algorithm>
#include <array>
#include <map>
#include <string>
#include <vector>

#include "../models/ParkingSlot.h"
#include "../models/Vehicle.h"

namespace sps {

// ============================================================================
// AnalyticsManager
// Computes all analytics STRICTLY from actual stored records and live state.
// Never fabricates statistics.
// Includes Fixed-Size Sliding Window (Lab Module 1) to find the busiest
// continuous window of parking arrivals.
// ============================================================================
class AnalyticsManager {
public:
    static json computeAnalytics(const std::vector<ParkingRecord>& history,
                                 const std::vector<ParkingSlot>& slots,
                                 const std::vector<Vehicle>& activeVehicles,
                                 int slidingWindowHours = 3) {
        if (slidingWindowHours < 1) slidingWindowHours = 1;
        if (slidingWindowHours > 24) slidingWindowHours = 24;

        std::map<std::string, int> arrivalsByDate;
        std::map<std::string, int> departuresByDate;
        std::map<std::string, double> revenueByDate;
        std::map<std::string, int> categoryDistribution;
        std::map<std::string, double> revenueByCategory;
        std::array<int, 24> hourlyArrivals{};
        std::map<std::string, int> durationBuckets = {
            {"0-30 min", 0},
            {"30-60 min", 0},
            {"1-2 hrs", 0},
            {"2-4 hrs", 0},
            {"4+ hrs", 0}
        };

        double totalRevenue = 0.0;
        double totalDurationMinutes = 0.0;
        double totalWaitSeconds = 0.0;
        int waitedCount = 0;

        for (const auto& rec : history) {
            std::string entryDate = formatDateLocal(rec.entryTime > 0 ? rec.entryTime : rec.exitTime);
            std::string exitDate = rec.date.empty() ? formatDateLocal(rec.exitTime) : rec.date;
            if (!entryDate.empty()) arrivalsByDate[entryDate]++;
            if (!exitDate.empty()) {
                departuresByDate[exitDate]++;
                revenueByDate[exitDate] += rec.totalCharges;
            }

            categoryDistribution[rec.vehicleType]++;
            revenueByCategory[rec.vehicleType] += rec.totalCharges;
            totalRevenue += rec.totalCharges;

            if (rec.entryTime > 0) {
                int hr = getHourLocal(rec.entryTime);
                if (hr >= 0 && hr < 24) hourlyArrivals[hr]++;
            }

            double mins = rec.durationSeconds / 60.0;
            totalDurationMinutes += mins;
            if (mins <= 30.0) durationBuckets["0-30 min"]++;
            else if (mins <= 60.0) durationBuckets["30-60 min"]++;
            else if (mins <= 120.0) durationBuckets["1-2 hrs"]++;
            else if (mins <= 240.0) durationBuckets["2-4 hrs"]++;
            else durationBuckets["4+ hrs"]++;

            if (rec.waitSeconds > 0) {
                totalWaitSeconds += static_cast<double>(rec.waitSeconds);
                waitedCount++;
            }
        }

        // Also count currently active (parked/waiting) vehicles in arrivals & distribution
        for (const auto& v : activeVehicles) {
            std::string d = formatDateLocal(v.arrivalTime);
            if (!d.empty()) arrivalsByDate[d]++;
            categoryDistribution[vehicleTypeToString(v.type)]++;
            if (v.arrivalTime > 0) {
                int hr = getHourLocal(v.arrivalTime);
                if (hr >= 0 && hr < 24) hourlyArrivals[hr]++;
            }
        }

        // Collect sorted union of dates
        std::map<std::string, bool> allDates;
        for (const auto& p : arrivalsByDate) allDates[p.first] = true;
        for (const auto& p : departuresByDate) allDates[p.first] = true;
        for (const auto& p : revenueByDate) allDates[p.first] = true;

        json dailyLabels = json::array();
        json dailyArrivals = json::array();
        json dailyDepartures = json::array();
        json dailyRevenue = json::array();
        for (const auto& p : allDates) {
            dailyLabels.push_back(p.first);
            dailyArrivals.push_back(arrivalsByDate[p.first]);
            dailyDepartures.push_back(departuresByDate[p.first]);
            dailyRevenue.push_back(revenueByDate[p.first]);
        }

        // Current slot occupancy
        int totalSlots = static_cast<int>(slots.size());
        int occupiedSlots = 0;
        int reservedSlots = 0;
        int availableSlots = 0;
        std::map<std::string, json> occupancyByCategory;
        for (const auto& s : slots) {
            std::string cat = slotCategoryToString(s.category);
            if (!occupancyByCategory.count(cat)) {
                occupancyByCategory[cat] = {{"total", 0}, {"occupied", 0}, {"reserved", 0}, {"available", 0}};
            }
            occupancyByCategory[cat]["total"] = occupancyByCategory[cat]["total"].get<int>() + 1;
            if (s.occupied) {
                occupiedSlots++;
                occupancyByCategory[cat]["occupied"] = occupancyByCategory[cat]["occupied"].get<int>() + 1;
            } else if (s.reserved) {
                reservedSlots++;
                occupancyByCategory[cat]["reserved"] = occupancyByCategory[cat]["reserved"].get<int>() + 1;
            } else {
                availableSlots++;
                occupancyByCategory[cat]["available"] = occupancyByCategory[cat]["available"].get<int>() + 1;
            }
        }

        // Fixed-size sliding window over 24 hourly arrival counts (Lab Module 1)
        int windowSum = 0;
        for (int i = 0; i < slidingWindowHours; ++i) {
            windowSum += hourlyArrivals[i];
        }
        int bestSum = windowSum;
        int bestStartHour = 0;
        for (int i = slidingWindowHours; i < 24; ++i) {
            windowSum += hourlyArrivals[i] - hourlyArrivals[i - slidingWindowHours];
            if (windowSum > bestSum) {
                bestSum = windowSum;
                bestStartHour = i - slidingWindowHours + 1;
            }
        }

        json hourlyLabels = json::array();
        json hourlyValues = json::array();
        for (int h = 0; h < 24; ++h) {
            std::ostringstream lbl;
            if (h < 10) lbl << "0";
            lbl << h << ":00";
            hourlyLabels.push_back(lbl.str());
            hourlyValues.push_back(hourlyArrivals[h]);
        }

        std::ostringstream peakWindowLabel;
        if (bestStartHour < 10) peakWindowLabel << "0";
        peakWindowLabel << bestStartHour << ":00 - ";
        int endHour = bestStartHour + slidingWindowHours;
        if (endHour < 10) peakWindowLabel << "0";
        peakWindowLabel << endHour << ":00";

        return json{
            {"summary", {
                {"totalCompletedSessions", history.size()},
                {"totalActiveVehicles", activeVehicles.size()},
                {"totalRevenue", totalRevenue},
                {"averageDurationMinutes", history.empty() ? 0.0 : (totalDurationMinutes / history.size())},
                {"averageWaitingSeconds", waitedCount == 0 ? 0.0 : (totalWaitSeconds / waitedCount)},
                {"currentOccupancyPercent", totalSlots == 0 ? 0.0 : (100.0 * occupiedSlots / totalSlots)},
                {"availableSlots", availableSlots},
                {"occupiedSlots", occupiedSlots},
                {"reservedSlots", reservedSlots},
                {"totalSlots", totalSlots}
            }},
            {"daily", {
                {"labels", dailyLabels},
                {"arrivals", dailyArrivals},
                {"departures", dailyDepartures},
                {"revenue", dailyRevenue}
            }},
            {"categoryDistribution", categoryDistribution},
            {"revenueByCategory", revenueByCategory},
            {"occupancyByCategory", occupancyByCategory},
            {"hourlyArrivals", {
                {"labels", hourlyLabels},
                {"values", hourlyValues}
            }},
            {"durationBuckets", durationBuckets},
            {"slidingWindowPeak", {
                {"windowHours", slidingWindowHours},
                {"startHour", bestStartHour},
                {"endHour", bestStartHour + slidingWindowHours},
                {"label", peakWindowLabel.str()},
                {"totalArrivals", bestSum},
                {"algorithm", "Fixed-size sliding window O(24)"}
            }}
        };
    }
};

} // namespace sps
