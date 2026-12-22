#pragma once

#include <chrono>
#include <cstddef>
#include <cstdint>
#include <optional>
#include <string>
#include <vector>

#include "MinHeap.h"
#include "../models/OperationTrace.h"
#include "../models/Vehicle.h"

namespace sps {

// Comparator: lower priority value = higher priority.
// Ties are broken by lower arrivalSequence (strict FIFO order).
struct VehiclePriorityCompare {
    bool operator()(const Vehicle& a, const Vehicle& b) const {
        if (a.priorityValue() != b.priorityValue()) {
            return a.priorityValue() < b.priorityValue();
        }
        return a.arrivalSequence < b.arrivalSequence;
    }
};

// ============================================================================
// Module 10: Custom Priority Queue built on Binary Min-Heap
// - NO std::priority_queue is used anywhere.
// - Separate instances are maintained per slot category so incompatible
//   vehicles (e.g., emergency CAR) never override accessible/EV/bike slots.
// ============================================================================
class PriorityQueue {
private:
    std::string categoryName_;
    MinHeap<Vehicle, VehiclePriorityCompare> heap_;
    uint64_t totalInserts_ = 0;
    uint64_t totalExtracts_ = 0;
    uint64_t totalCancellations_ = 0;

    static std::string vehicleLabel(const Vehicle& v) {
        return v.registrationNumber + " (P" + std::to_string(v.priorityValue()) + ",#" + std::to_string(v.arrivalSequence) + ")";
    }

public:
    explicit PriorityQueue(std::string categoryName = "STANDARD_CAR")
        : categoryName_(std::move(categoryName)) {}

    bool isEmpty() const { return heap_.isEmpty(); }
    std::size_t size() const { return heap_.size(); }
    const std::string& categoryName() const { return categoryName_; }

    void clear() { heap_.clear(); }

    // O(log n)
    void insert(const Vehicle& vehicle, OperationTrace* traceOut = nullptr) {
        auto t0 = std::chrono::high_resolution_clock::now();
        if (traceOut != nullptr) {
            traceOut->structure = "MIN_HEAP";
            traceOut->operation = "INSERT";
            traceOut->targetKey = vehicle.registrationNumber;
            traceOut->theoreticalComplexity = "O(log n)";
            traceOut->timestamp = nowEpochSeconds();
        }

        heap_.insert(vehicle, traceOut, vehicleLabel);
        ++totalInserts_;

        if (traceOut != nullptr) {
            traceOut->operationsCount = traceOut->comparisons + traceOut->swaps + 1;
            traceOut->summary = "Inserted " + vehicleLabel(vehicle) + " into " + categoryName_ +
                                " priority min-heap with " + std::to_string(traceOut->swaps) + " sift-up swap(s)";
            auto t1 = std::chrono::high_resolution_clock::now();
            traceOut->executionMicroseconds = std::chrono::duration<double, std::micro>(t1 - t0).count();
        }
    }

    // O(log n)
    std::optional<Vehicle> extractMin(OperationTrace* traceOut = nullptr) {
        auto t0 = std::chrono::high_resolution_clock::now();
        if (heap_.isEmpty()) return std::nullopt;

        if (traceOut != nullptr) {
            traceOut->structure = "MIN_HEAP";
            traceOut->operation = "EXTRACT_MIN";
            traceOut->targetKey = heap_.peek().registrationNumber;
            traceOut->theoreticalComplexity = "O(log n)";
            traceOut->timestamp = nowEpochSeconds();
        }

        auto result = heap_.extractMin(traceOut, vehicleLabel);
        if (result.has_value()) {
            ++totalExtracts_;
            if (traceOut != nullptr) {
                traceOut->operationsCount = traceOut->comparisons + traceOut->swaps + 1;
                traceOut->summary = "Extracted min root " + vehicleLabel(*result) + " from " + categoryName_ +
                                    " priority queue with " + std::to_string(traceOut->swaps) + " sift-down swap(s)";
                auto t1 = std::chrono::high_resolution_clock::now();
                traceOut->executionMicroseconds = std::chrono::duration<double, std::micro>(t1 - t0).count();
            }
        }
        return result;
    }

    // O(1)
    const Vehicle* peek() const {
        if (heap_.isEmpty()) return nullptr;
        return &(heap_.peek());
    }

    // O(n) linear search + O(log n) repair
    bool cancelVehicle(const std::string& rawReg, Vehicle* removedOut = nullptr, OperationTrace* traceOut = nullptr) {
        auto t0 = std::chrono::high_resolution_clock::now();
        std::string key = normalizeRegistration(rawReg);

        if (traceOut != nullptr) {
            traceOut->structure = "MIN_HEAP";
            traceOut->operation = "CANCEL";
            traceOut->targetKey = key;
            traceOut->theoreticalComplexity = "O(n)";
            traceOut->timestamp = nowEpochSeconds();
        }

        bool ok = heap_.removeSelected(
            [&key](const Vehicle& v) { return v.registrationNumber == key; },
            removedOut, traceOut, vehicleLabel
        );

        if (ok) {
            ++totalCancellations_;
            if (traceOut != nullptr) {
                traceOut->operationsCount = traceOut->comparisons + traceOut->swaps;
                traceOut->summary = "Cancelled " + key + " from " + categoryName_ + " priority queue (" +
                                    std::to_string(traceOut->comparisons) + " comparisons, " +
                                    std::to_string(traceOut->swaps) + " swaps)";
                auto t1 = std::chrono::high_resolution_clock::now();
                traceOut->executionMicroseconds = std::chrono::duration<double, std::micro>(t1 - t0).count();
            }
        }
        return ok;
    }

    void buildFromVector(const std::vector<Vehicle>& items, OperationTrace* traceOut = nullptr) {
        heap_.buildHeap(items, traceOut, vehicleLabel);
    }

    bool validate() const {
        return heap_.validateHeapProperty();
    }

    // Raw underlying heap array order
    const std::vector<Vehicle>& heapArrayOrder() const {
        return heap_.data();
    }

    // Logical extraction order (non-destructive simulation on a copy)
    std::vector<Vehicle> getLogicalExtractionOrder() const {
        MinHeap<Vehicle, VehiclePriorityCompare> copy = heap_;
        std::vector<Vehicle> ordered;
        ordered.reserve(copy.size());
        while (!copy.isEmpty()) {
            auto item = copy.extractMin();
            if (item.has_value()) {
                ordered.push_back(*item);
            }
        }
        return ordered;
    }

    // Alias matching required method name
    std::vector<Vehicle> display() const {
        return getLogicalExtractionOrder();
    }

    int findLogicalPosition(const std::string& rawReg) const {
        std::string key = normalizeRegistration(rawReg);
        auto ordered = getLogicalExtractionOrder();
        for (std::size_t i = 0; i < ordered.size(); ++i) {
            if (ordered[i].registrationNumber == key) return static_cast<int>(i + 1);
        }
        return -1;
    }

    json toVisualizerJson() const {
        const auto& rawArr = heap_.data();
        json arrayNodes = json::array();
        int64_t now = nowEpochSeconds();
        for (std::size_t i = 0; i < rawArr.size(); ++i) {
            json item = rawArr[i].toJson();
            item["index"] = i;
            item["isRoot"] = (i == 0);
            item["parentIndex"] = (i == 0) ? json(nullptr) : json(MinHeap<Vehicle, VehiclePriorityCompare>::parentIndex(i));
            std::size_t l = MinHeap<Vehicle, VehiclePriorityCompare>::leftChildIndex(i);
            std::size_t r = MinHeap<Vehicle, VehiclePriorityCompare>::rightChildIndex(i);
            item["leftChildIndex"] = (l < rawArr.size()) ? json(l) : json(nullptr);
            item["rightChildIndex"] = (r < rawArr.size()) ? json(r) : json(nullptr);
            item["waitingSeconds"] = now > rawArr[i].arrivalTime ? (now - rawArr[i].arrivalTime) : 0;
            arrayNodes.push_back(item);
        }

        auto ordered = getLogicalExtractionOrder();
        json logicalNodes = json::array();
        for (std::size_t i = 0; i < ordered.size(); ++i) {
            json item = ordered[i].toJson();
            item["extractionOrder"] = i + 1;
            item["waitingSeconds"] = now > ordered[i].arrivalTime ? (now - ordered[i].arrivalTime) : 0;
            logicalNodes.push_back(item);
        }

        return json{
            {"category", categoryName_},
            {"size", rawArr.size()},
            {"isEmpty", rawArr.empty()},
            {"heapPropertyValid", validate()},
            {"root", rawArr.empty() ? json(nullptr) : rawArr[0].toJson()},
            {"totalInserts", totalInserts_},
            {"totalExtracts", totalExtracts_},
            {"totalCancellations", totalCancellations_},
            {"heapArrayOrder", arrayNodes},
            {"logicalExtractionOrder", logicalNodes}
        };
    }
};

} // namespace sps
