#pragma once

#include <array>
#include <chrono>
#include <deque>
#include <mutex>
#include <optional>
#include <sstream>
#include <string>
#include <vector>

#include "../data_structures/HashTable.h"
#include "../data_structures/HeapSort.h"
#include "../data_structures/PriorityQueue.h"
#include "../data_structures/WaitingQueue.h"
#include "../models/OperationTrace.h"
#include "../models/ParkingSlot.h"
#include "../models/Vehicle.h"
#include "../services/BillingSystem.h"
#include "../services/FileManager.h"
#include "AnalyticsManager.h"
#include "ReservationManager.h"

namespace sps {

// ============================================================================
// ParkingManager
// Thread-safe central coordinator that keeps ALL custom data structures
// synchronized at all times:
//   - HashTable (separate chaining)        -> O(1) avg vehicle lookup
//   - 4 category-specific WaitingQueues    -> O(1) FIFO enqueue/dequeue
//   - 4 category-specific PriorityQueues   -> O(log n) min-heap priority
//   - ParkingSlots vector                  -> O(s) nearest compatible slot
//   - Completed history + custom HeapSort  -> O(n log n) record sorting
//   - ReservationManager                   -> expiry & compatibility checks
//   - BillingSystem                        -> INR ceiling-hour billing
// ============================================================================
class ParkingManager {
private:
    mutable std::mutex mtx_;

    std::string dataDir_;
    std::string activeConfigKey_ = "default50"; // "default50" or "demo6"
    std::string activeConfigPath_;
    std::string statePath_;
    std::string historyPath_;
    std::string lotName_ = "Smart Parking Plaza";
    int slidingWindowHours_ = 3;
    bool stateCorrupted_ = false;
    std::string loadWarning_;

    std::vector<ParkingSlot> slots_;
    HashTable vehicleTable_{17};
    std::array<WaitingQueue, 4> waitingQueues_{
        WaitingQueue("STANDARD_CAR"),
        WaitingQueue("BIKE"),
        WaitingQueue("EV_CHARGING"),
        WaitingQueue("ACCESSIBLE_CAR")
    };
    std::array<PriorityQueue, 4> priorityQueues_{
        PriorityQueue("STANDARD_CAR"),
        PriorityQueue("BIKE"),
        PriorityQueue("EV_CHARGING"),
        PriorityQueue("ACCESSIBLE_CAR")
    };

    ReservationManager reservationManager_;
    BillingSystem billingSystem_;
    std::vector<ParkingRecord> history_;
    std::deque<ActivityEvent> activityLog_;
    std::deque<OperationTrace> operationTraces_;

    uint64_t nextArrivalSeq_ = 1;
    uint64_t nextRecordId_ = 1;
    uint64_t nextEventId_ = 1;
    uint64_t nextTraceId_ = 1;

    // Complexity tracking stats
    uint64_t totalAllocations_ = 0;
    uint64_t totalSlotScans_ = 0;
    int lastSlotScanSteps_ = 0;
    double lastAllocationMicroseconds_ = 0.0;

    static constexpr std::size_t MAX_TRACES = 60;
    static constexpr std::size_t MAX_EVENTS = 80;

    static int catIndex(SlotCategory c) {
        return static_cast<int>(c);
    }

    void recordTrace(OperationTrace trace) {
        trace.traceId = nextTraceId_++;
        if (trace.timestamp == 0) trace.timestamp = nowEpochSeconds();
        operationTraces_.push_front(std::move(trace));
        while (operationTraces_.size() > MAX_TRACES) {
            operationTraces_.pop_back();
        }
    }

    void logActivity(const std::string& type,
                     const std::string& reg,
                     const std::string& slotId,
                     const std::string& msg) {
        ActivityEvent e;
        e.id = nextEventId_++;
        e.type = type;
        e.registrationNumber = reg;
        e.slotId = slotId;
        e.message = msg;
        e.timestamp = nowEpochSeconds();
        activityLog_.push_front(std::move(e));
        while (activityLog_.size() > MAX_EVENTS) {
            activityLog_.pop_back();
        }
    }

    void clearDynamicState() {
        for (auto& s : slots_) {
            s.occupied = false;
            s.reserved = false;
            s.assignedVehicle.clear();
            s.reservationId.clear();
            s.reservedForVehicle.clear();
        }
        vehicleTable_.clear();
        for (auto& q : waitingQueues_) q.clear();
        for (auto& pq : priorityQueues_) pq.clear();
        reservationManager_.clear();
        activityLog_.clear();
        operationTraces_.clear();
        nextArrivalSeq_ = 1;
    }

    void loadConfigFileUnlocked(const std::string& configPath) {
        json cfg = FileManager::loadJsonFile(configPath);
        activeConfigPath_ = configPath;
        lotName_ = cfg.value("lotName", std::string("Smart Parking Plaza"));
        std::size_t bucketCount = cfg.value("hashTableBuckets", std::size_t{17});
        vehicleTable_ = HashTable(bucketCount);

        if (cfg.contains("billing")) {
            billingSystem_.loadFromConfig(cfg["billing"]);
        }
        if (cfg.contains("analytics")) {
            slidingWindowHours_ = cfg["analytics"].value("slidingWindowHours", 3);
        }

        slots_.clear();
        if (!cfg.contains("slots") || !cfg["slots"].is_array() || cfg["slots"].empty()) {
            throw std::runtime_error("Configuration file must define a non-empty 'slots' array.");
        }
        for (const auto& s : cfg["slots"]) {
            slots_.push_back(ParkingSlot::fromConfigJson(s));
        }
    }

    void saveStateUnlocked() {
        if (stateCorrupted_) {
            // Do not silently overwrite a corrupted state file
            return;
        }
        json activeArr = json::array();
        for (const auto& v : vehicleTable_.getAllVehicles()) {
            if (v.status == VehicleStatus::PARKED) {
                activeArr.push_back(v.toJson());
            }
        }

        json queuesObj = json::object();
        for (int i = 0; i < 4; ++i) {
            json arr = json::array();
            for (const auto& v : waitingQueues_[i].toVector()) {
                arr.push_back(v.toJson());
            }
            queuesObj[slotCategoryToString(static_cast<SlotCategory>(i))] = arr;
        }

        json pqObj = json::object();
        for (int i = 0; i < 4; ++i) {
            json arr = json::array();
            for (const auto& v : priorityQueues_[i].heapArrayOrder()) {
                arr.push_back(v.toJson());
            }
            pqObj[slotCategoryToString(static_cast<SlotCategory>(i))] = arr;
        }

        json eventsArr = json::array();
        for (const auto& e : activityLog_) {
            eventsArr.push_back(e.toJson());
        }

        json state{
            {"schemaVersion", 1},
            {"activeConfigKey", activeConfigKey_},
            {"nextArrivalSeq", nextArrivalSeq_},
            {"nextRecordId", nextRecordId_},
            {"nextEventId", nextEventId_},
            {"parkedVehicles", activeArr},
            {"waitingQueues", queuesObj},
            {"priorityQueues", pqObj},
            {"reservations", reservationManager_.toJson()},
            {"activityLog", eventsArr}
        };
        FileManager::saveJsonAtomic(statePath_, state);
    }

    void saveHistoryUnlocked() {
        json arr = json::array();
        for (const auto& r : history_) {
            arr.push_back(r.toJson());
        }
        json wrapper{
            {"schemaVersion", 1},
            {"records", arr}
        };
        FileManager::saveJsonAtomic(historyPath_, wrapper);
    }

    void restoreStateUnlocked() {
        if (!FileManager::fileExists(statePath_)) {
            saveStateUnlocked();
            return;
        }
        try {
            json st = FileManager::loadJsonFile(statePath_);
            std::string savedCfg = st.value("activeConfigKey", std::string("default50"));
            if (savedCfg == "demo6") {
                activeConfigKey_ = "demo6";
                loadConfigFileUnlocked(dataDir_ + "/config_demo6.json");
            } else {
                activeConfigKey_ = "default50";
                loadConfigFileUnlocked(dataDir_ + "/config.json");
            }

            clearDynamicState();
            nextArrivalSeq_ = st.value("nextArrivalSeq", uint64_t{1});
            nextRecordId_ = st.value("nextRecordId", uint64_t{1});
            nextEventId_ = st.value("nextEventId", uint64_t{1});

            // Restore reservations first so slot reserved flags are accurate
            if (st.contains("reservations")) {
                reservationManager_.loadFromJson(st["reservations"]);
                for (const auto& res : reservationManager_.all()) {
                    if (res.status == "ACTIVE") {
                        for (auto& slot : slots_) {
                            if (slot.id == res.slotId) {
                                slot.reserved = true;
                                slot.reservationId = res.id;
                                slot.reservedForVehicle = res.registrationNumber;
                                break;
                            }
                        }
                    }
                }
            }

            // Restore parked vehicles & rebuild HashTable + slot occupancy
            if (st.contains("parkedVehicles") && st["parkedVehicles"].is_array()) {
                for (const auto& vj : st["parkedVehicles"]) {
                    Vehicle v = Vehicle::fromJson(vj);
                    v.status = VehicleStatus::PARKED;
                    for (auto& slot : slots_) {
                        if (slot.id == v.parkingSlotId && !slot.occupied) {
                            slot.occupied = true;
                            slot.reserved = false;
                            slot.reservationId.clear();
                            slot.reservedForVehicle.clear();
                            slot.assignedVehicle = v.registrationNumber;
                            vehicleTable_.insert(v);
                            break;
                        }
                    }
                }
            }

            // Restore FIFO waiting queues & add waiting vehicles to HashTable
            if (st.contains("waitingQueues") && st["waitingQueues"].is_object()) {
                for (int i = 0; i < 4; ++i) {
                    std::string catKey = slotCategoryToString(static_cast<SlotCategory>(i));
                    if (st["waitingQueues"].contains(catKey) && st["waitingQueues"][catKey].is_array()) {
                        for (const auto& vj : st["waitingQueues"][catKey]) {
                            Vehicle v = Vehicle::fromJson(vj);
                            v.status = VehicleStatus::WAITING;
                            v.parkingSlotId.clear();
                            if (vehicleTable_.insert(v)) {
                                waitingQueues_[i].enqueue(v);
                            }
                        }
                    }
                }
            }

            // Restore Priority Queues using bottom-up O(n) buildHeap & add to HashTable
            if (st.contains("priorityQueues") && st["priorityQueues"].is_object()) {
                for (int i = 0; i < 4; ++i) {
                    std::string catKey = slotCategoryToString(static_cast<SlotCategory>(i));
                    if (st["priorityQueues"].contains(catKey) && st["priorityQueues"][catKey].is_array()) {
                        std::vector<Vehicle> items;
                        for (const auto& vj : st["priorityQueues"][catKey]) {
                            Vehicle v = Vehicle::fromJson(vj);
                            v.status = VehicleStatus::WAITING;
                            v.parkingSlotId.clear();
                            if (vehicleTable_.insert(v)) {
                                items.push_back(v);
                            }
                        }
                        if (!items.empty()) {
                            priorityQueues_[i].buildFromVector(items);
                        }
                    }
                }
            }

            if (st.contains("activityLog") && st["activityLog"].is_array()) {
                for (const auto& ej : st["activityLog"]) {
                    activityLog_.push_back(ActivityEvent::fromJson(ej));
                }
            }

            // Sweep any reservations that expired while offline
            sweepExpiredUnlocked(nowEpochSeconds());
        } catch (const std::exception& e) {
            stateCorrupted_ = true;
            loadWarning_ = std::string("State recovery error (file preserved untouched): ") + e.what();
        }
    }

    void restoreHistoryUnlocked() {
        history_.clear();
        if (!FileManager::fileExists(historyPath_)) {
            saveHistoryUnlocked();
            return;
        }
        try {
            json hj = FileManager::loadJsonFile(historyPath_);
            if (hj.contains("records") && hj["records"].is_array()) {
                for (const auto& rj : hj["records"]) {
                    history_.push_back(ParkingRecord::fromJson(rj));
                }
            }
        } catch (const std::exception& e) {
            loadWarning_ += (loadWarning_.empty() ? "" : " | ") + std::string("History load warning: ") + e.what();
        }
    }

    // Finds nearest available (non-occupied, non-reserved) compatible slot.
    // Returns pointer and records number of slots scanned.
    ParkingSlot* findNearestCompatibleSlot(VehicleType type, bool accessibleEligible, int& scanStepsOut) {
        ParkingSlot* best = nullptr;
        scanStepsOut = 0;
        for (auto& slot : slots_) {
            ++scanStepsOut;
            if (slot.occupied || slot.reserved) continue;
            if (!isCompatibleSlot(type, accessibleEligible, slot.category)) continue;
            if (best == nullptr || slot.distanceFromEntrance < best->distanceFromEntrance) {
                best = &slot;
            }
        }
        totalSlotScans_ += static_cast<uint64_t>(scanStepsOut);
        lastSlotScanSteps_ = scanStepsOut;
        return best;
    }

    void sweepExpiredUnlocked(int64_t nowSec) {
        auto expired = reservationManager_.releaseExpiredReservations(slots_, nowSec);
        if (!expired.empty()) {
            for (const auto& res : expired) {
                logActivity("EXPIRE", res.registrationNumber, res.slotId,
                            "Reservation " + res.id + " expired; slot " + res.slotId + " released.");
                // Try auto-allocating the released slot to a waiting vehicle!
                for (auto& slot : slots_) {
                    if (slot.id == res.slotId && !slot.occupied && !slot.reserved) {
                        allocateSlotToNextWaitingUnlocked(slot, nowSec);
                        break;
                    }
                }
            }
        }
    }

    // Attempts to allocate a newly freed slot to the highest-priority eligible
    // waiting vehicle in that slot's category; falls back to the category FIFO queue.
    std::optional<Vehicle> allocateSlotToNextWaitingUnlocked(ParkingSlot& slot, int64_t nowSec) {
        int idx = catIndex(slot.category);
        std::optional<Vehicle> nextVeh;
        bool fromPriority = false;

        if (!priorityQueues_[idx].isEmpty()) {
            OperationTrace pqTrace;
            nextVeh = priorityQueues_[idx].extractMin(&pqTrace);
            if (nextVeh.has_value()) {
                fromPriority = true;
                recordTrace(pqTrace);
            }
        } else if (!waitingQueues_[idx].isEmpty()) {
            OperationTrace qTrace;
            nextVeh = waitingQueues_[idx].dequeue(&qTrace);
            if (nextVeh.has_value()) {
                recordTrace(qTrace);
            }
        }

        if (!nextVeh.has_value()) {
            return std::nullopt;
        }

        // Extra safety check: never bypass compatibility!
        if (!isCompatibleSlot(nextVeh->type, nextVeh->accessibleEligible, slot.category)) {
            return std::nullopt;
        }

        nextVeh->status = VehicleStatus::PARKED;
        nextVeh->parkingSlotId = slot.id;
        nextVeh->entryTime = nowSec;

        slot.occupied = true;
        slot.reserved = false;
        slot.reservationId.clear();
        slot.reservedForVehicle.clear();
        slot.assignedVehicle = nextVeh->registrationNumber;

        vehicleTable_.update(*nextVeh);
        ++totalAllocations_;

        std::string sourceLabel = fromPriority
            ? (priorityLabel(nextVeh->priority) + " Priority Queue")
            : "Regular FIFO Queue";
        logActivity("AUTO_ALLOCATE", nextVeh->registrationNumber, slot.id,
                    "Auto-allocated freed slot " + slot.id + " to " + nextVeh->registrationNumber +
                    " from " + sourceLabel + ".");
        return nextVeh;
    }

    void assignVehicleToSlotUnlocked(Vehicle& v, ParkingSlot& slot, int64_t nowSec) {
        v.status = VehicleStatus::PARKED;
        v.parkingSlotId = slot.id;
        v.entryTime = nowSec;
        slot.occupied = true;
        slot.assignedVehicle = v.registrationNumber;
        ++totalAllocations_;
    }

    std::string generateRecordId() {
        std::ostringstream oss;
        oss << "REC" << (10000 + nextRecordId_++);
        return oss.str();
    }

    json buildDashboardUnlocked() {
        int totalSlots = static_cast<int>(slots_.size());
        int available = 0, occupied = 0, reserved = 0;
        for (const auto& s : slots_) {
            if (s.occupied) ++occupied;
            else if (s.reserved) ++reserved;
            else ++available;
        }

        int waitingRegular = 0, waitingPriority = 0;
        for (int i = 0; i < 4; ++i) {
            waitingRegular += static_cast<int>(waitingQueues_[i].size());
            waitingPriority += static_cast<int>(priorityQueues_[i].size());
        }

        std::string today = formatDateLocal(nowEpochSeconds());
        double dailyRevenue = 0.0;
        int todayDepartures = 0;
        for (const auto& r : history_) {
            if (r.date == today) {
                dailyRevenue += r.totalCharges;
                ++todayDepartures;
            }
        }

        json recentEvents = json::array();
        std::size_t limit = std::min<std::size_t>(12, activityLog_.size());
        for (std::size_t i = 0; i < limit; ++i) {
            recentEvents.push_back(activityLog_[i].toJson());
        }

        return json{
            {"lotName", lotName_},
            {"activeConfig", activeConfigKey_},
            {"totalSlots", totalSlots},
            {"availableSlots", available},
            {"occupiedSlots", occupied},
            {"reservedSlots", reserved},
            {"waitingRegular", waitingRegular},
            {"waitingPriority", waitingPriority},
            {"waitingTotal", waitingRegular + waitingPriority},
            {"occupancyPercent", totalSlots == 0 ? 0.0 : (100.0 * occupied / totalSlots)},
            {"dailyRevenue", dailyRevenue},
            {"todayDepartures", todayDepartures},
            {"totalCompletedSessions", history_.size()},
            {"hashTableMetrics", vehicleTable_.getMetricsJson()},
            {"billing", billingSystem_.toJson()},
            {"recentActivity", recentEvents},
            {"loadWarning", loadWarning_},
            {"stateCorrupted", stateCorrupted_}
        };
    }

public:
    explicit ParkingManager(std::string dataDir = "data")
        : dataDir_(std::move(dataDir)),
          activeConfigPath_(dataDir_ + "/config.json"),
          statePath_(dataDir_ + "/parking_state.json"),
          historyPath_(dataDir_ + "/history.json") {
        std::lock_guard<std::mutex> lock(mtx_);
        loadConfigFileUnlocked(activeConfigPath_);
        restoreStateUnlocked();
        restoreHistoryUnlocked();
    }

    // ------------------------------------------------------------------------
    // Vehicle Entry Workflow
    // ------------------------------------------------------------------------
    json vehicleEntry(const std::string& rawReg,
                      const std::string& typeStr,
                      const std::string& priorityStr,
                      bool accessibleEligible,
                      bool emergencyVerified,
                      const std::string& reservationRef = "",
                      const std::string& ownerNote = "",
                      int64_t timestampOverride = 0) {
        std::lock_guard<std::mutex> lock(mtx_);
        auto t0 = std::chrono::high_resolution_clock::now();
        int64_t nowSec = timestampOverride > 0 ? timestampOverride : nowEpochSeconds();
        sweepExpiredUnlocked(nowSec);

        // 1. Normalize & validate registration
        std::string reg = normalizeRegistration(rawReg);
        if (!isValidRegistration(reg)) {
            return {
                {"ok", false},
                {"code", 400},
                {"error", "Invalid registration number. Use 4-15 alphanumeric characters containing both letters and digits (e.g., KA01AB1234)."}
            };
        }

        VehicleType vType;
        PriorityCategory prio;
        try {
            vType = stringToVehicleType(typeStr);
            prio = stringToPriority(priorityStr);
        } catch (const std::exception& e) {
            return {{"ok", false}, {"code", 400}, {"error", e.what()}};
        }

        // Enforce eligibility rules
        if (vType == VehicleType::ACCESSIBLE_CAR && !accessibleEligible) {
            return {
                {"ok", false},
                {"code", 400},
                {"error", "Accessible car parking requires verified accessible eligibility."}
            };
        }
        if (prio == PriorityCategory::ACCESSIBLE && (vType != VehicleType::ACCESSIBLE_CAR || !accessibleEligible)) {
            return {
                {"ok", false},
                {"code", 400},
                {"error", "Accessible priority applies only to eligible accessible vehicles in the Accessible Car category."}
            };
        }

        // 2. Duplicate check in custom HashTable
        OperationTrace searchTrace;
        Vehicle* dup = vehicleTable_.search(reg, &searchTrace);
        recordTrace(searchTrace);
        if (dup != nullptr) {
            return {
                {"ok", false},
                {"code", 409},
                {"error", "Duplicate vehicle detected: " + reg + " is already " + vehicleStatusToString(dup->status) +
                          (dup->parkingSlotId.empty() ? " in a waiting queue." : (" at slot " + dup->parkingSlotId + "."))},
                {"existingVehicle", dup->toJson()}
            };
        }

        // Verify reservation if provided or active
        Reservation* matchedRes = reservationManager_.findActiveByRefOrReg(reservationRef, reg, nowSec);
        if (!reservationRef.empty() && matchedRes == nullptr) {
            return {
                {"ok", false},
                {"code", 400},
                {"error", "Reservation reference '" + reservationRef + "' is invalid, expired, or does not match vehicle " + reg + "."}
            };
        }
        if (matchedRes != nullptr) {
            if (!isCompatibleSlot(vType, accessibleEligible, matchedRes->slotCategory)) {
                return {
                    {"ok", false},
                    {"code", 400},
                    {"error", "Vehicle type " + vehicleTypeToString(vType) + " is incompatible with reserved slot category " +
                              slotCategoryLabel(matchedRes->slotCategory) + "."}
                };
            }
            if (prio > PriorityCategory::RESERVATION) {
                prio = PriorityCategory::RESERVATION;
            }
        } else if (prio == PriorityCategory::RESERVATION) {
            return {
                {"ok", false},
                {"code", 400},
                {"error", "Reservation priority requires a valid confirmed reservation reference."}
            };
        }

        // Unverified emergency cannot claim emergency priority
        if (prio == PriorityCategory::EMERGENCY && !emergencyVerified) {
            prio = PriorityCategory::REGULAR;
        }

        // Build vehicle record
        Vehicle v;
        v.registrationNumber = reg;
        v.type = vType;
        v.priority = prio;
        v.accessibleEligible = accessibleEligible;
        v.emergencyVerified = (prio == PriorityCategory::EMERGENCY);
        v.reservationRef = matchedRes ? matchedRes->id : "";
        v.arrivalTime = nowSec;
        v.arrivalSequence = nextArrivalSeq_++;
        v.ownerNote = ownerNote;
        v.status = VehicleStatus::WAITING;

        SlotCategory neededCat = requiredSlotCategory(vType);
        int idx = catIndex(neededCat);

        // 3. Direct claim if vehicle holds an active confirmed reservation on a reserved slot
        ParkingSlot* allocatedSlot = nullptr;
        int scanSteps = 0;
        if (matchedRes != nullptr) {
            for (auto& s : slots_) {
                ++scanSteps;
                if (s.id == matchedRes->slotId && !s.occupied) {
                    allocatedSlot = &s;
                    break;
                }
            }
            if (allocatedSlot != nullptr) {
                reservationManager_.markUsed(matchedRes->id, slots_);
            }
        }

        // 4. Otherwise find nearest available compatible slot
        if (allocatedSlot == nullptr) {
            // Check if a higher/earlier waiting vehicle already exists in this category.
            // If a slot is available right now AND no one is ahead, allocate directly!
            allocatedSlot = findNearestCompatibleSlot(vType, accessibleEligible, scanSteps);
        }

        OperationTrace hashInsertTrace;
        std::string outcome;
        int queuePosition = -1;

        if (allocatedSlot != nullptr) {
            assignVehicleToSlotUnlocked(v, *allocatedSlot, nowSec);
            vehicleTable_.insert(v, &hashInsertTrace);
            recordTrace(hashInsertTrace);
            outcome = "PARKED";
            logActivity("ENTRY", v.registrationNumber, allocatedSlot->id,
                        v.registrationNumber + " (" + priorityLabel(v.priority) + ") parked at slot " +
                        allocatedSlot->id + " (" + std::to_string(allocatedSlot->distanceFromEntrance) + "m from entrance).");
        } else {
            // Parking category is FULL -> place in appropriate waiting structure
            vehicleTable_.insert(v, &hashInsertTrace);
            recordTrace(hashInsertTrace);

            if (v.priority == PriorityCategory::REGULAR) {
                OperationTrace qTrace;
                waitingQueues_[idx].enqueue(v, &qTrace);
                recordTrace(qTrace);
                queuePosition = static_cast<int>(waitingQueues_[idx].size());
                outcome = "WAITING_FIFO";
                logActivity("WAIT", v.registrationNumber, "",
                            slotCategoryLabel(neededCat) + " full: " + v.registrationNumber +
                            " added to FIFO waiting queue at position #" + std::to_string(queuePosition) + ".");
            } else {
                OperationTrace pqTrace;
                priorityQueues_[idx].insert(v, &pqTrace);
                recordTrace(pqTrace);
                queuePosition = priorityQueues_[idx].findLogicalPosition(v.registrationNumber);
                outcome = "WAITING_PRIORITY";
                logActivity("WAIT", v.registrationNumber, "",
                            slotCategoryLabel(neededCat) + " full: " + v.registrationNumber + " (" +
                            priorityLabel(v.priority) + ") inserted into priority min-heap (logical #" +
                            std::to_string(queuePosition) + ").");
            }
        }

        auto t1 = std::chrono::high_resolution_clock::now();
        lastAllocationMicroseconds_ = std::chrono::duration<double, std::micro>(t1 - t0).count();

        OperationTrace allocTrace;
        allocTrace.structure = "ALLOCATION";
        allocTrace.operation = (outcome == "PARKED") ? "DIRECT_ALLOCATE" : outcome;
        allocTrace.targetKey = v.registrationNumber;
        allocTrace.theoreticalComplexity = "O(1) hash + O(s) slot scan + O(log n) heap";
        allocTrace.operationsCount = scanSteps + 2;
        allocTrace.executionMicroseconds = lastAllocationMicroseconds_;
        allocTrace.timestamp = nowSec;
        allocTrace.summary = (outcome == "PARKED")
            ? ("Allocated nearest compatible slot " + allocatedSlot->id + " after scanning " + std::to_string(scanSteps) + " slot(s)")
            : ("Category full (" + std::to_string(scanSteps) + " slots scanned); queued " + v.registrationNumber + " at #" + std::to_string(queuePosition));
        recordTrace(allocTrace);

        saveStateUnlocked();

        return {
            {"ok", true},
            {"code", outcome == "PARKED" ? 201 : 202},
            {"outcome", outcome},
            {"vehicle", v.toJson()},
            {"slot", allocatedSlot ? allocatedSlot->toJson() : json(nullptr)},
            {"queuePosition", queuePosition},
            {"queueType", outcome == "WAITING_PRIORITY" ? "PRIORITY_HEAP" : (outcome == "WAITING_FIFO" ? "FIFO_QUEUE" : "NONE")},
            {"message", outcome == "PARKED"
                ? ("Allocated slot " + allocatedSlot->id + " (" + std::to_string(allocatedSlot->distanceFromEntrance) + "m from entrance).")
                : ("No available " + slotCategoryLabel(neededCat) + " slot. Added to " +
                   (outcome == "WAITING_PRIORITY" ? "Priority Queue" : "FIFO Waiting Queue") +
                   " at position #" + std::to_string(queuePosition) + ".")},
            {"dashboard", buildDashboardUnlocked()}
        };
    }

    // ------------------------------------------------------------------------
    // Vehicle Exit Workflow
    // ------------------------------------------------------------------------
    json vehicleExit(const std::string& rawReg, int64_t timestampOverride = 0) {
        std::lock_guard<std::mutex> lock(mtx_);
        int64_t nowSec = timestampOverride > 0 ? timestampOverride : nowEpochSeconds();
        sweepExpiredUnlocked(nowSec);

        std::string reg = normalizeRegistration(rawReg);
        if (!isValidRegistration(reg)) {
            return {{"ok", false}, {"code", 400}, {"error", "Invalid registration number."}};
        }

        OperationTrace searchTrace;
        Vehicle* existing = vehicleTable_.search(reg, &searchTrace);
        recordTrace(searchTrace);
        if (existing == nullptr) {
            return {{"ok", false}, {"code", 404}, {"error", "Vehicle " + reg + " not found in the system."}};
        }
        if (existing->status != VehicleStatus::PARKED) {
            return {
                {"ok", false},
                {"code", 400},
                {"error", "Vehicle " + reg + " is currently WAITING (not parked). Use queue cancellation instead."}
            };
        }

        std::string slotId = existing->parkingSlotId;
        ParkingSlot* freedSlot = nullptr;
        for (auto& s : slots_) {
            if (s.id == slotId) {
                freedSlot = &s;
                break;
            }
        }
        if (!freedSlot) {
            return {{"ok", false}, {"code", 500}, {"error", "Assigned slot " + slotId + " missing from configuration."}};
        }

        // Compute bill STRICTLY on parked time (exit - entry)
        ParkingRecord record = billingSystem_.createRecord(
            generateRecordId(), *existing, slotCategoryToString(freedSlot->category), nowSec
        );
        json receipt = billingSystem_.generateReceipt(record);
        history_.push_back(record);

        // Remove exiting vehicle from hash table
        OperationTrace delTrace;
        vehicleTable_.remove(reg, &delTrace);
        recordTrace(delTrace);

        // Release slot
        freedSlot->occupied = false;
        freedSlot->assignedVehicle.clear();
        logActivity("EXIT", reg, freedSlot->id,
                    reg + " exited slot " + freedSlot->id + ". Bill: ₹" +
                    std::to_string(static_cast<int>(record.totalCharges)) + " (" + std::to_string(record.billedHours) + " hr).");

        // Auto-allocate freed slot to next eligible waiting vehicle
        auto nextAllocated = allocateSlotToNextWaitingUnlocked(*freedSlot, nowSec);

        saveStateUnlocked();
        saveHistoryUnlocked();

        return {
            {"ok", true},
            {"code", 200},
            {"message", "Vehicle " + reg + " exited successfully from slot " + slotId + "."},
            {"record", record.toJson()},
            {"receipt", receipt},
            {"releasedSlot", freedSlot->id},
            {"autoAllocatedVehicle", nextAllocated.has_value() ? nextAllocated->toJson() : json(nullptr)},
            {"dashboard", buildDashboardUnlocked()}
        };
    }

    // ------------------------------------------------------------------------
    // Search Vehicle via Custom HashTable
    // ------------------------------------------------------------------------
    json searchVehicle(const std::string& rawReg) {
        std::lock_guard<std::mutex> lock(mtx_);
        std::string reg = normalizeRegistration(rawReg);
        if (reg.empty()) {
            return {{"ok", false}, {"code", 400}, {"error", "Please enter a registration number to search."}};
        }

        OperationTrace trace;
        Vehicle* v = vehicleTable_.search(reg, &trace);
        recordTrace(trace);

        if (v == nullptr) {
            return {
                {"ok", false},
                {"code", 404},
                {"found", false},
                {"error", "No active parked or waiting vehicle found for '" + reg + "'."},
                {"trace", trace.toJson()}
            };
        }

        json details = v->toJson();
        if (v->status == VehicleStatus::PARKED) {
            for (const auto& s : slots_) {
                if (s.id == v->parkingSlotId) {
                    details["slotDetails"] = s.toJson();
                    break;
                }
            }
            int64_t dur = nowEpochSeconds() - v->entryTime;
            details["currentParkedSeconds"] = dur > 0 ? dur : 0;
            details["estimatedCharges"] = billingSystem_.computeBilledHours(dur) * billingSystem_.getHourlyRate(v->type);
        } else {
            int idx = catIndex(v->targetSlotCategory());
            if (v->priority == PriorityCategory::REGULAR) {
                details["queueType"] = "FIFO_QUEUE";
                details["queuePosition"] = waitingQueues_[idx].findPosition(reg);
            } else {
                details["queueType"] = "PRIORITY_HEAP";
                details["queuePosition"] = priorityQueues_[idx].findLogicalPosition(reg);
            }
        }

        return {
            {"ok", true},
            {"code", 200},
            {"found", true},
            {"vehicle", details},
            {"trace", trace.toJson()}
        };
    }

    // ------------------------------------------------------------------------
    // Queue & Priority Queue Read / Cancel
    // ------------------------------------------------------------------------
    json getFifoQueues() {
        std::lock_guard<std::mutex> lock(mtx_);
        sweepExpiredUnlocked(nowEpochSeconds());
        json cats = json::array();
        int total = 0;
        for (int i = 0; i < 4; ++i) {
            cats.push_back(waitingQueues_[i].toVisualizerJson());
            total += static_cast<int>(waitingQueues_[i].size());
        }
        return {
            {"totalWaiting", total},
            {"queues", cats}
        };
    }

    json cancelFromFifoQueue(const std::string& rawReg) {
        std::lock_guard<std::mutex> lock(mtx_);
        std::string reg = normalizeRegistration(rawReg);
        for (int i = 0; i < 4; ++i) {
            Vehicle removed;
            OperationTrace qTrace;
            if (waitingQueues_[i].cancelVehicle(reg, &removed, &qTrace)) {
                recordTrace(qTrace);
                OperationTrace hTrace;
                vehicleTable_.remove(reg, &hTrace);
                recordTrace(hTrace);
                logActivity("CANCEL", reg, "", "Cancelled " + reg + " from " + waitingQueues_[i].categoryName() + " FIFO queue.");
                saveStateUnlocked();
                return {{"ok", true}, {"code", 200}, {"message", "Removed " + reg + " from FIFO queue."}, {"vehicle", removed.toJson()}};
            }
        }
        return {{"ok", false}, {"code", 404}, {"error", "Vehicle " + reg + " not found in any FIFO waiting queue."}};
    }

    json getPriorityQueues() {
        std::lock_guard<std::mutex> lock(mtx_);
        sweepExpiredUnlocked(nowEpochSeconds());
        json cats = json::array();
        int total = 0;
        bool allValid = true;
        for (int i = 0; i < 4; ++i) {
            json pqJson = priorityQueues_[i].toVisualizerJson();
            if (!pqJson["heapPropertyValid"].get<bool>()) allValid = false;
            cats.push_back(pqJson);
            total += static_cast<int>(priorityQueues_[i].size());
        }
        return {
            {"totalWaiting", total},
            {"allHeapsValid", allValid},
            {"priorityQueues", cats}
        };
    }

    json cancelFromPriorityQueue(const std::string& rawReg) {
        std::lock_guard<std::mutex> lock(mtx_);
        std::string reg = normalizeRegistration(rawReg);
        for (int i = 0; i < 4; ++i) {
            Vehicle removed;
            OperationTrace pqTrace;
            if (priorityQueues_[i].cancelVehicle(reg, &removed, &pqTrace)) {
                recordTrace(pqTrace);
                OperationTrace hTrace;
                vehicleTable_.remove(reg, &hTrace);
                recordTrace(hTrace);
                logActivity("CANCEL", reg, "", "Cancelled " + reg + " from " + priorityQueues_[i].categoryName() + " priority queue.");
                saveStateUnlocked();
                return {{"ok", true}, {"code", 200}, {"message", "Removed " + reg + " from priority queue."}, {"vehicle", removed.toJson()}};
            }
        }
        return {{"ok", false}, {"code", 404}, {"error", "Vehicle " + reg + " not found in any priority queue."}};
    }

    // ------------------------------------------------------------------------
    // Reservations
    // ------------------------------------------------------------------------
    json getReservations() {
        std::lock_guard<std::mutex> lock(mtx_);
        sweepExpiredUnlocked(nowEpochSeconds());
        saveStateUnlocked();
        return reservationManager_.toApiJson();
    }

    json createReservation(const std::string& rawReg,
                           const std::string& typeStr,
                           bool accessibleEligible,
                           int durationMinutes,
                           const std::string& slotId = "",
                           int64_t nowOverride = 0) {
        std::lock_guard<std::mutex> lock(mtx_);
        sweepExpiredUnlocked(nowOverride > 0 ? nowOverride : nowEpochSeconds());

        VehicleType vt;
        try {
            vt = stringToVehicleType(typeStr);
        } catch (const std::exception& e) {
            return {{"ok", false}, {"code", 400}, {"error", e.what()}};
        }

        // Prevent reserving for a vehicle already parked/waiting
        std::string normReg = normalizeRegistration(rawReg);
        if (vehicleTable_.search(normReg) != nullptr) {
            return {{"ok", false}, {"code", 409}, {"error", "Vehicle " + normReg + " is already in the parking lot or waiting queue."}};
        }

        Reservation created;
        auto [ok, msg] = reservationManager_.createReservation(
            rawReg, vt, accessibleEligible, durationMinutes, slots_, slotId, &created, nowOverride
        );
        if (!ok) {
            return {{"ok", false}, {"code", 400}, {"error", msg}};
        }
        logActivity("RESERVATION", created.registrationNumber, created.slotId, msg);
        saveStateUnlocked();
        return {{"ok", true}, {"code", 201}, {"message", msg}, {"reservation", created.toJson()}};
    }

    json cancelReservation(const std::string& id) {
        std::lock_guard<std::mutex> lock(mtx_);
        Reservation removed;
        if (!reservationManager_.cancelReservation(id, slots_, &removed)) {
            return {{"ok", false}, {"code", 404}, {"error", "Active reservation '" + id + "' not found."}};
        }
        logActivity("CANCEL", removed.registrationNumber, removed.slotId,
                    "Cancelled reservation " + id + "; slot " + removed.slotId + " released.");
        for (auto& slot : slots_) {
            if (slot.id == removed.slotId && !slot.occupied && !slot.reserved) {
                allocateSlotToNextWaitingUnlocked(slot, nowEpochSeconds());
                break;
            }
        }
        saveStateUnlocked();
        return {{"ok", true}, {"code", 200}, {"message", "Reservation " + id + " cancelled."}, {"reservation", removed.toJson()}};
    }

    // ------------------------------------------------------------------------
    // History, Custom Heap Sort, Receipt & CSV Export
    // ------------------------------------------------------------------------
    json getHistory(const std::string& search = "",
                    const std::string& typeFilter = "",
                    const std::string& dateFilter = "",
                    const std::string& sortBy = "entryTime",
                    bool ascending = false) {
        std::lock_guard<std::mutex> lock(mtx_);
        std::string normSearch = normalizeRegistration(search);
        std::vector<ParkingRecord> filtered;
        filtered.reserve(history_.size());

        for (const auto& r : history_) {
            if (!normSearch.empty() && r.registrationNumber.find(normSearch) == std::string::npos &&
                r.recordId.find(search) == std::string::npos && r.slotId.find(normSearch) == std::string::npos) {
                continue;
            }
            if (!typeFilter.empty() && typeFilter != "ALL" && r.vehicleType != typeFilter) {
                continue;
            }
            if (!dateFilter.empty() && r.date != dateFilter) {
                continue;
            }
            filtered.push_back(r);
        }

        // Always sort via custom HeapSort (Module 10)
        OperationTrace sortTrace;
        HeapSort::sort(filtered, sortBy, ascending, &sortTrace);
        recordTrace(sortTrace);

        json arr = json::array();
        for (const auto& r : filtered) {
            arr.push_back(r.toJson());
        }

        return {
            {"count", filtered.size()},
            {"totalRecords", history_.size()},
            {"sortBy", sortBy},
            {"ascending", ascending},
            {"sortTrace", sortTrace.toJson()},
            {"records", arr}
        };
    }

    json getReceiptByRecordId(const std::string& recordId) {
        std::lock_guard<std::mutex> lock(mtx_);
        for (const auto& r : history_) {
            if (r.recordId == recordId) {
                return {{"ok", true}, {"receipt", billingSystem_.generateReceipt(r)}};
            }
        }
        return {{"ok", false}, {"error", "Parking record '" + recordId + "' not found."}};
    }

    std::string exportHistoryCsv() {
        std::lock_guard<std::mutex> lock(mtx_);
        std::vector<ParkingRecord> copy = history_;
        HeapSort::sort(copy, "entryTime", false);

        std::ostringstream csv;
        csv << "RecordID,Registration,VehicleType,SlotID,SlotCategory,Priority,ArrivalTime,EntryTime,ExitTime,WaitSeconds,DurationSeconds,BilledHours,HourlyRateINR,TotalChargesINR,Date\n";
        for (const auto& r : copy) {
            csv << r.recordId << ","
                << r.registrationNumber << ","
                << r.vehicleType << ","
                << r.slotId << ","
                << r.slotCategory << ","
                << r.priorityCategory << ","
                << formatEpochLocal(r.arrivalTime) << ","
                << formatEpochLocal(r.entryTime) << ","
                << formatEpochLocal(r.exitTime) << ","
                << r.waitSeconds << ","
                << r.durationSeconds << ","
                << r.billedHours << ","
                << r.hourlyRate << ","
                << r.totalCharges << ","
                << r.date << "\n";
        }
        return csv.str();
    }

    // ------------------------------------------------------------------------
    // Dashboard, Slots, Analytics & Visualizer Endpoints
    // ------------------------------------------------------------------------
    json getDashboard() {
        std::lock_guard<std::mutex> lock(mtx_);
        sweepExpiredUnlocked(nowEpochSeconds());
        return buildDashboardUnlocked();
    }

    json getSlots() {
        std::lock_guard<std::mutex> lock(mtx_);
        sweepExpiredUnlocked(nowEpochSeconds());
        json arr = json::array();
        for (const auto& s : slots_) {
            json sj = s.toJson();
            if (s.occupied && !s.assignedVehicle.empty()) {
                const Vehicle* v = vehicleTable_.search(s.assignedVehicle);
                if (v != nullptr) {
                    sj["vehicle"] = v->toJson();
                }
            }
            arr.push_back(sj);
        }
        return {
            {"lotName", lotName_},
            {"activeConfig", activeConfigKey_},
            {"totalSlots", slots_.size()},
            {"slots", arr}
        };
    }

    json getAnalytics() {
        std::lock_guard<std::mutex> lock(mtx_);
        sweepExpiredUnlocked(nowEpochSeconds());
        return AnalyticsManager::computeAnalytics(history_, slots_, vehicleTable_.getAllVehicles(), slidingWindowHours_);
    }

    json getConfigInfo() {
        std::lock_guard<std::mutex> lock(mtx_);
        return {
            {"lotName", lotName_},
            {"activeConfig", activeConfigKey_},
            {"totalSlots", slots_.size()},
            {"hashTableBuckets", vehicleTable_.bucketCount()},
            {"billing", billingSystem_.toJson()},
            {"slidingWindowHours", slidingWindowHours_}
        };
    }

    json getHashTableVisualizer(const std::string& searchQuery = "") {
        std::lock_guard<std::mutex> lock(mtx_);
        if (!searchQuery.empty()) {
            OperationTrace trace;
            vehicleTable_.search(searchQuery, &trace);
            recordTrace(trace);
            json res = vehicleTable_.toVisualizerJson(searchQuery);
            return res;
        }
        return vehicleTable_.toVisualizerJson();
    }

    json getOperationsSummary() {
        std::lock_guard<std::mutex> lock(mtx_);
        json tracesArr = json::array();
        for (const auto& t : operationTraces_) {
            tracesArr.push_back(t.toJson());
        }

        double avgScan = totalAllocations_ == 0
            ? 0.0
            : static_cast<double>(totalSlotScans_) / static_cast<double>(totalAllocations_);

        json complexityTable = json::array({
            {{"structure", "Hash Table (Separate Chaining)"}, {"operation", "Insert / Search / Delete"}, {"timeAverage", "O(1)"}, {"timeWorst", "O(n)"}, {"space", "O(n + m)"}, {"actualMetric", std::to_string(vehicleTable_.getMetricsJson()["averageSearchComparisons"].get<double>()).substr(0, 4) + " avg comps"}},
            {{"structure", "Singly Linked List"}, {"operation", "Insert End (with tail) / Delete / Search"}, {"timeAverage", "O(1) / O(n) / O(n)"}, {"timeWorst", "O(1) / O(n) / O(n)"}, {"space", "O(n)"}, {"actualMetric", std::to_string(vehicleTable_.size()) + " nodes"}},
            {{"structure", "FIFO Waiting Queue"}, {"operation", "enqueue / dequeue / peek / cancel"}, {"timeAverage", "O(1) / O(1) / O(1) / O(n)"}, {"timeWorst", "O(1) / O(1) / O(1) / O(n)"}, {"space", "O(n)"}, {"actualMetric", std::to_string(waitingQueues_[0].size() + waitingQueues_[1].size() + waitingQueues_[2].size() + waitingQueues_[3].size()) + " waiting"}},
            {{"structure", "Binary Min-Heap / Priority Queue"}, {"operation", "insert / extractMin / peek / buildHeap / cancel"}, {"timeAverage", "O(log n) / O(log n) / O(1) / O(n) / O(n)"}, {"timeWorst", "O(log n) / O(log n) / O(1) / O(n) / O(n)"}, {"space", "O(n)"}, {"actualMetric", std::to_string(priorityQueues_[0].size() + priorityQueues_[1].size() + priorityQueues_[2].size() + priorityQueues_[3].size()) + " in heaps"}},
            {{"structure", "Heap Sort"}, {"operation", "Sort completed parking records"}, {"timeAverage", "O(n log n)"}, {"timeWorst", "O(n log n)"}, {"space", "O(1) aux"}, {"actualMetric", std::to_string(history_.size()) + " records"}},
            {{"structure", "Nearest Compatible Slot Search"}, {"operation", "Linear scan over s slots"}, {"timeAverage", "O(s)"}, {"timeWorst", "O(s)"}, {"space", "O(s)"}, {"actualMetric", std::to_string(lastSlotScanSteps_) + " last scan"}}
        });

        return {
            {"complexityTable", complexityTable},
            {"hashTableMetrics", vehicleTable_.getMetricsJson()},
            {"allocationMetrics", {
                {"totalAllocations", totalAllocations_},
                {"lastSlotScanSteps", lastSlotScanSteps_},
                {"averageSlotScanSteps", avgScan},
                {"lastAllocationMicroseconds", lastAllocationMicroseconds_},
                {"slotCount", slots_.size()}
            }},
            {"recentTraces", tracesArr}
        };
    }

    // ------------------------------------------------------------------------
    // Demo & Configuration Switching (for Viva Presentation!)
    // ------------------------------------------------------------------------
    json switchConfig(const std::string& configKey) {
        std::lock_guard<std::mutex> lock(mtx_);
        std::string targetPath = (configKey == "demo6")
            ? (dataDir_ + "/config_demo6.json")
            : (dataDir_ + "/config.json");
        try {
            stateCorrupted_ = false;
            loadWarning_.clear();
            activeConfigKey_ = (configKey == "demo6") ? "demo6" : "default50";
            loadConfigFileUnlocked(targetPath);
            clearDynamicState();
            logActivity("SYSTEM", "", "", "Switched configuration to " + lotName_ + " (" + std::to_string(slots_.size()) + " slots).");
            saveStateUnlocked();
            return {{"ok", true}, {"message", "Loaded " + lotName_}, {"dashboard", buildDashboardUnlocked()}};
        } catch (const std::exception& e) {
            return {{"ok", false}, {"error", e.what()}};
        }
    }

    json resetLot() {
        std::lock_guard<std::mutex> lock(mtx_);
        stateCorrupted_ = false;
        loadWarning_.clear();
        clearDynamicState();
        logActivity("SYSTEM", "", "", "Parking lot reset. All slots released and data structures cleared.");
        saveStateUnlocked();
        return {{"ok", true}, {"message", "Parking lot reset."}, {"dashboard", buildDashboardUnlocked()}};
    }

    // Populates rich, realistic demonstration data so lecturers immediately see
    // hash collisions, FIFO queues, priority min-heaps, and full-lot reallocation.
    json populateDemoScenario() {
        // Check active config safely
        std::string cfg;
        {
            std::lock_guard<std::mutex> lock(mtx_);
            cfg = activeConfigKey_;
        }
        resetLot();

        int64_t now = nowEpochSeconds();
        if (cfg == "demo6") {
            // Exact 6-slot viva scenario: 6 cars parked, 2 regular FIFO + 1 emergency waiting
            vehicleEntry("KA01AA0001", "CAR", "REGULAR", false, false, "", "Demo Car 1", now - 5400);
            vehicleEntry("KA01AB0002", "CAR", "REGULAR", false, false, "", "Demo Car 2", now - 4800);
            vehicleEntry("KA01AC0003", "CAR", "REGULAR", false, false, "", "Demo Car 3", now - 4200);
            vehicleEntry("KA01AD0004", "CAR", "REGULAR", false, false, "", "Demo Car 4", now - 3600);
            vehicleEntry("KA01AE0005", "CAR", "REGULAR", false, false, "", "Demo Car 5", now - 3000);
            vehicleEntry("KA01AF0006", "CAR", "REGULAR", false, false, "", "Demo Car 6", now - 2400);
            // Full! Next vehicles go to FIFO Queue & Priority Min-Heap
            vehicleEntry("KA02BA0007", "CAR", "REGULAR", false, false, "", "Waiting Regular #1", now - 600);
            vehicleEntry("KA02BB0008", "CAR", "REGULAR", false, false, "", "Waiting Regular #2", now - 450);
            vehicleEntry("KA99EM0009", "CAR", "EMERGENCY", false, true, "", "Ambulance Priority", now - 180);
            return {
                {"ok", true},
                {"message", "6-slot Viva Demo loaded: 6 parked, 2 regular waiting (FIFO), 1 emergency waiting (Priority Min-Heap). Click any occupied slot to exit and watch KA99EM0009 auto-allocate first!"},
                {"dashboard", getDashboard()}
            };
        }

        // Rich 50-slot realistic scenario across all 4 categories + collisions + reservations
        vehicleEntry("KA01AB1234", "CAR", "REGULAR", false, false, "", "Sedan", now - 7200);
        vehicleEntry("KA02CD5678", "CAR", "REGULAR", false, false, "", "Hatchback", now - 6600);
        vehicleEntry("MH12EF9012", "CAR", "REGULAR", false, false, "", "SUV", now - 5400);
        vehicleEntry("DL03GH3456", "CAR", "REGULAR", false, false, "", "Sedan", now - 4800);
        vehicleEntry("TN09IJ7890", "CAR", "REGULAR", false, false, "", "Compact", now - 4200);
        vehicleEntry("TS07KL1122", "CAR", "REGULAR", false, false, "", "Sedan", now - 3900);
        vehicleEntry("KA05MN3344", "CAR", "REGULAR", false, false, "", "SUV", now - 3600);
        vehicleEntry("MH01PQ5566", "CAR", "REGULAR", false, false, "", "Hatchback", now - 3000);
        vehicleEntry("KA03RS7788", "CAR", "REGULAR", false, false, "", "Sedan", now - 2400);
        vehicleEntry("AP28TU9900", "CAR", "REGULAR", false, false, "", "SUV", now - 1800);
        vehicleEntry("KL07VW2468", "CAR", "REGULAR", false, false, "", "Compact", now - 1200);
        vehicleEntry("GJ01XY1357", "CAR", "REGULAR", false, false, "", "Sedan", now - 900);

        vehicleEntry("KA01BK1001", "BIKE", "REGULAR", false, false, "", "Commuter", now - 5400);
        vehicleEntry("KA02BK2002", "BIKE", "REGULAR", false, false, "", "Scooter", now - 3600);
        vehicleEntry("KA03BK3003", "BIKE", "REGULAR", false, false, "", "Cruiser", now - 1800);
        vehicleEntry("MH14BK4004", "BIKE", "REGULAR", false, false, "", "Sport", now - 1200);

        // Fill all 5 EV slots + enqueue waiting EVs (shows FIFO + Priority Heap immediately!)
        vehicleEntry("KA01EV0001", "EV", "REGULAR", false, false, "", "EV Sedan", now - 6000);
        vehicleEntry("KA01EV0002", "EV", "REGULAR", false, false, "", "EV SUV", now - 5000);
        vehicleEntry("MH12EV0003", "EV", "REGULAR", false, false, "", "EV Compact", now - 4000);
        vehicleEntry("TN01EV0004", "EV", "REGULAR", false, false, "", "EV Hatch", now - 3000);
        vehicleEntry("TS09EV0005", "EV", "REGULAR", false, false, "", "EV Sedan", now - 2000);
        vehicleEntry("KA05EV0006", "EV", "REGULAR", false, false, "", "Waiting EV #1", now - 480);
        vehicleEntry("DL04EV0007", "EV", "REGULAR", false, false, "", "Waiting EV #2", now - 300);
        vehicleEntry("KA99EV0911", "EV", "EMERGENCY", false, true, "", "Emergency EV", now - 120);

        // Accessible cars
        vehicleEntry("KA01AC1111", "ACCESSIBLE_CAR", "ACCESSIBLE", true, false, "", "Accessible Permit A", now - 5200);
        vehicleEntry("KA02AC2222", "ACCESSIBLE_CAR", "ACCESSIBLE", true, false, "", "Accessible Permit B", now - 2600);

        // Sample Reservations
        createReservation("KA09RS4321", "CAR", false, 45, "", now);
        createReservation("KA04AC8888", "ACCESSIBLE_CAR", true, 60, "", now);

        // Ensure sample history exists for analytics & heap sort on first launch
        {
            std::lock_guard<std::mutex> lock(mtx_);
            if (history_.size() < 6) {
                struct Seed { const char* reg; VehicleType type; const char* slot; const char* cat; int64_t entryAgo; int64_t dur; int64_t wait; };
                std::vector<Seed> seeds = {
                    {"KA01ZZ1010", VehicleType::CAR, "C01", "STANDARD_CAR", 28800, 5400, 0},
                    {"KA02ZZ2020", VehicleType::BIKE, "B01", "BIKE", 25200, 3600, 120},
                    {"MH12ZZ3030", VehicleType::EV, "E01", "EV_CHARGING", 21600, 7200, 300},
                    {"DL05ZZ4040", VehicleType::CAR, "C02", "STANDARD_CAR", 18000, 2700, 0},
                    {"TN09ZZ5050", VehicleType::ACCESSIBLE_CAR, "A01", "ACCESSIBLE_CAR", 14400, 6300, 60},
                    {"TS07ZZ6060", VehicleType::EV, "E02", "EV_CHARGING", 10800, 10800, 420},
                    {"KA03ZZ7070", VehicleType::CAR, "C03", "STANDARD_CAR", 86400 + 21600, 4800, 180},
                    {"KL07ZZ8080", VehicleType::BIKE, "B02", "BIKE", 86400 + 18000, 1900, 0}
                };
                for (const auto& s : seeds) {
                    Vehicle v;
                    v.registrationNumber = s.reg;
                    v.type = s.type;
                    v.parkingSlotId = s.slot;
                    v.priority = (s.type == VehicleType::ACCESSIBLE_CAR) ? PriorityCategory::ACCESSIBLE : PriorityCategory::REGULAR;
                    v.entryTime = now - s.entryAgo;
                    v.arrivalTime = v.entryTime - s.wait;
                    ParkingRecord r = billingSystem_.createRecord(generateRecordId(), v, s.cat, v.entryTime + s.dur);
                    history_.push_back(r);
                }
                saveHistoryUnlocked();
            }
        }

        return {
            {"ok", true},
            {"message", "50-slot demo populated: 23 parked across all categories, 2 FIFO waiting EVs, 1 Emergency EV in Priority Min-Heap, 2 active reservations, and sample history records."},
            {"dashboard", getDashboard()}
        };
    }

    // Read-only helper for tests
    bool validateAllHeaps() {
        std::lock_guard<std::mutex> lock(mtx_);
        for (const auto& pq : priorityQueues_) {
            if (!pq.validate()) return false;
        }
        return true;
    }

    std::size_t activeVehicleCount() {
        std::lock_guard<std::mutex> lock(mtx_);
        return vehicleTable_.size();
    }

    // ------------------------------------------------------------------------
    // Park-Smart 2.0 Privacy-Safe Public & User-Scoped Methods
    // ------------------------------------------------------------------------
    json getPublicAvailability() {
        std::lock_guard<std::mutex> lock(mtx_);
        sweepExpiredUnlocked(nowEpochSeconds());
        int total = static_cast<int>(slots_.size());
        int occupied = 0, reserved = 0, available = 0;
        std::map<std::string, json> byCat;
        for (const auto& s : slots_) {
            std::string key = slotCategoryToString(s.category);
            if (!byCat.count(key)) {
                byCat[key] = {{"category", key}, {"label", slotCategoryLabel(s.category)}, {"total", 0}, {"available", 0}, {"occupied", 0}, {"reserved", 0}};
            }
            byCat[key]["total"] = byCat[key]["total"].get<int>() + 1;
            if (s.occupied) { ++occupied; byCat[key]["occupied"] = byCat[key]["occupied"].get<int>() + 1; }
            else if (s.reserved) { ++reserved; byCat[key]["reserved"] = byCat[key]["reserved"].get<int>() + 1; }
            else { ++available; byCat[key]["available"] = byCat[key]["available"].get<int>() + 1; }
        }
        json categories = json::array();
        for (const auto& kv : byCat) categories.push_back(kv.second);

        // Anonymous slot geometry only (NO vehicle registration numbers!)
        json anonSlots = json::array();
        for (const auto& s : slots_) {
            anonSlots.push_back({
                {"id", s.id},
                {"category", slotCategoryToString(s.category)},
                {"status", s.statusString()},
                {"zone", s.zone},
                {"row", s.row},
                {"col", s.col},
                {"distanceFromEntrance", s.distanceFromEntrance}
            });
        }
        return {
            {"lotName", lotName_},
            {"activeConfig", activeConfigKey_},
            {"totalSlots", total},
            {"availableSlots", available},
            {"occupiedSlots", occupied},
            {"reservedSlots", reserved},
            {"occupancyPercent", total == 0 ? 0.0 : (100.0 * occupied / total)},
            {"categories", categories},
            {"slots", anonSlots}
        };
    }

    json getPublicPricing() const {
        std::lock_guard<std::mutex> lock(mtx_);
        return billingSystem_.toJson();
    }

    // Privacy-filtered slot map for USER role: exposes ONLY owned vehicle registration numbers!
    json getSlotsForUser(const std::vector<std::string>& ownedRegs) {
        std::lock_guard<std::mutex> lock(mtx_);
        sweepExpiredUnlocked(nowEpochSeconds());
        auto isOwned = [&ownedRegs](const std::string& reg) {
            if (reg.empty()) return false;
            std::string n = normalizeRegistration(reg);
            for (const auto& r : ownedRegs) {
                if (normalizeRegistration(r) == n) return true;
            }
            return false;
        };

        json arr = json::array();
        for (const auto& s : slots_) {
            bool mineOcc = s.occupied && isOwned(s.assignedVehicle);
            bool mineRes = s.reserved && isOwned(s.reservedForVehicle);
            json sj{
                {"id", s.id},
                {"category", slotCategoryToString(s.category)},
                {"categoryLabel", slotCategoryLabel(s.category)},
                {"distanceFromEntrance", s.distanceFromEntrance},
                {"occupied", s.occupied},
                {"reserved", s.reserved},
                {"status", s.statusString()},
                {"isMine", mineOcc || mineRes},
                {"hourlyRate", billingSystem_.getHourlyRate(
                    s.category == SlotCategory::BIKE ? VehicleType::BIKE :
                    s.category == SlotCategory::EV_CHARGING ? VehicleType::EV :
                    s.category == SlotCategory::ACCESSIBLE_CAR ? VehicleType::ACCESSIBLE_CAR : VehicleType::CAR)},
                {"zone", s.zone},
                {"row", s.row},
                {"col", s.col}
            };
            if (mineOcc) {
                sj["assignedVehicle"] = s.assignedVehicle;
                const Vehicle* v = vehicleTable_.search(s.assignedVehicle);
                if (v) sj["vehicle"] = v->toJson();
            }
            if (mineRes) {
                sj["reservedForVehicle"] = s.reservedForVehicle;
                sj["reservationId"] = s.reservationId;
            }
            arr.push_back(sj);
        }
        return {
            {"lotName", lotName_},
            {"activeConfig", activeConfigKey_},
            {"totalSlots", slots_.size()},
            {"slots", arr}
        };
    }

    json getActiveVehiclesForUser(const std::vector<std::string>& ownedRegs) {
        std::lock_guard<std::mutex> lock(mtx_);
        int64_t now = nowEpochSeconds();
        sweepExpiredUnlocked(now);
        json parked = json::array();
        for (const auto& rawReg : ownedRegs) {
            const Vehicle* v = vehicleTable_.search(rawReg);
            if (!v || v->status != VehicleStatus::PARKED) continue;
            json j = v->toJson();
            int64_t dur = now > v->entryTime ? (now - v->entryTime) : 0;
            int hrs = billingSystem_.computeBilledHours(dur);
            double rate = billingSystem_.getHourlyRate(v->type);
            j["currentDurationSeconds"] = dur;
            j["currentWaitSeconds"] = (v->entryTime > v->arrivalTime && v->arrivalTime > 0) ? (v->entryTime - v->arrivalTime) : 0;
            j["billedHoursEstimate"] = hrs;
            j["hourlyRate"] = rate;
            j["estimatedCharges"] = hrs * rate;
            parked.push_back(j);
        }
        return {{"count", parked.size()}, {"active", parked}};
    }

    json getQueueStatusForUser(const std::vector<std::string>& ownedRegs) {
        std::lock_guard<std::mutex> lock(mtx_);
        int64_t now = nowEpochSeconds();
        sweepExpiredUnlocked(now);

        // Compute average historical wait time (labelled clearly as an estimate)
        double sumWait = 0.0;
        int waitCount = 0;
        for (const auto& r : history_) {
            if (r.waitSeconds > 0) { sumWait += static_cast<double>(r.waitSeconds); ++waitCount; }
        }
        double avgWaitSec = waitCount > 0 ? (sumWait / waitCount) : 300.0;

        json items = json::array();
        for (const auto& rawReg : ownedRegs) {
            const Vehicle* v = vehicleTable_.search(rawReg);
            if (!v || v->status != VehicleStatus::WAITING) continue;
            int idx = catIndex(v->targetSlotCategory());
            int pos = (v->priority == PriorityCategory::REGULAR)
                ? waitingQueues_[idx].findPosition(v->registrationNumber)
                : priorityQueues_[idx].findLogicalPosition(v->registrationNumber);
            if (pos < 0) pos = 1;
            int64_t waited = now > v->arrivalTime ? (now - v->arrivalTime) : 0;
            items.push_back({
                {"registrationNumber", v->registrationNumber},
                {"vehicleType", vehicleTypeToString(v->type)},
                {"slotCategory", slotCategoryToString(v->targetSlotCategory())},
                {"queueType", v->priority == PriorityCategory::REGULAR ? "FIFO_QUEUE" : "PRIORITY_HEAP"},
                {"priorityLabel", priorityLabel(v->priority)},
                {"position", pos},
                {"waitingSeconds", waited},
                {"estimatedWaitSeconds", static_cast<int64_t>(avgWaitSec * pos)},
                {"estimateNote", waitCount > 0 ? "Based on historical average wait time" : "Default academic estimate (no historical waits yet)"}
            });
        }
        return {{"count", items.size()}, {"waiting", items}};
    }

    json getReservationsForUser(const std::vector<std::string>& ownedRegs) {
        std::lock_guard<std::mutex> lock(mtx_);
        sweepExpiredUnlocked(nowEpochSeconds());
        auto isOwned = [&ownedRegs](const std::string& reg) {
            std::string n = normalizeRegistration(reg);
            for (const auto& r : ownedRegs) {
                if (normalizeRegistration(r) == n) return true;
            }
            return false;
        };
        json arr = json::array();
        const auto& all = reservationManager_.all();
        for (auto it = all.rbegin(); it != all.rend(); ++it) {
            if (isOwned(it->registrationNumber)) {
                arr.push_back(it->toJson());
            }
        }
        return {{"count", arr.size()}, {"reservations", arr}};
    }

    json getHistoryForUser(const std::vector<std::string>& ownedRegs, const std::string& sortBy = "entryTime", bool asc = false) {
        std::lock_guard<std::mutex> lock(mtx_);
        auto isOwned = [&ownedRegs](const std::string& reg) {
            std::string n = normalizeRegistration(reg);
            for (const auto& r : ownedRegs) {
                if (normalizeRegistration(r) == n) return true;
            }
            return false;
        };
        std::vector<ParkingRecord> mine;
        for (const auto& r : history_) {
            if (isOwned(r.registrationNumber)) mine.push_back(r);
        }
        OperationTrace st;
        HeapSort::sort(mine, sortBy, asc, &st);
        json arr = json::array();
        for (const auto& r : mine) arr.push_back(r.toJson());
        return {{"count", arr.size()}, {"records", arr}};
    }

    // Returns authoritative server-side checkout calculation for an owned parked vehicle
    json getCheckoutBasis(const std::string& rawReg, int64_t nowOverride = 0) {
        std::lock_guard<std::mutex> lock(mtx_);
        int64_t now = nowOverride > 0 ? nowOverride : nowEpochSeconds();
        std::string reg = normalizeRegistration(rawReg);
        const Vehicle* v = vehicleTable_.search(reg);
        if (!v) return {{"ok", false}, {"code", 404}, {"error", "Vehicle " + reg + " not found."}};
        if (v->status != VehicleStatus::PARKED) {
            return {{"ok", false}, {"code", 400}, {"error", "Vehicle " + reg + " is not currently parked."}};
        }
        std::string slotCat = slotCategoryToString(v->targetSlotCategory());
        for (const auto& s : slots_) {
            if (s.id == v->parkingSlotId) {
                slotCat = slotCategoryToString(s.category);
                break;
            }
        }
        int64_t entry = v->entryTime > 0 ? v->entryTime : now;
        int64_t dur = now > entry ? (now - entry) : 0;
        int64_t waitSec = (entry > v->arrivalTime && v->arrivalTime > 0) ? (entry - v->arrivalTime) : 0;
        int hrs = billingSystem_.computeBilledHours(dur);
        double rate = billingSystem_.getHourlyRate(v->type);
        return {
            {"ok", true},
            {"registrationNumber", v->registrationNumber},
            {"slotId", v->parkingSlotId},
            {"slotCategory", slotCat},
            {"vehicleType", vehicleTypeToString(v->type)},
            {"entryTime", entry},
            {"waitSeconds", waitSec},
            {"durationSeconds", dur},
            {"billedHours", hrs},
            {"hourlyRate", rate},
            {"totalAmount", hrs * rate},
            {"now", now}
        };
    }

    std::string findReservationOwnerReg(const std::string& resId) {
        std::lock_guard<std::mutex> lock(mtx_);
        Reservation* r = reservationManager_.findById(resId);
        return r ? r->registrationNumber : "";
    }
};

} // namespace sps
