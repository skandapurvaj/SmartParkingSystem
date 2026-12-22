#pragma once

#include <chrono>
#include <cstddef>
#include <string>
#include <utility>
#include <vector>

#include "../models/OperationTrace.h"
#include "../models/Vehicle.h"

namespace sps {

// ============================================================================
// Module 10: Custom Heap Sort for Completed Parking Records
// Supports sorting by:
//   - "duration"  (durationSeconds)
//   - "charges"   (totalCharges)
//   - "entryTime" (entryTime)
// Time complexity: O(n log n) in best, average, and worst cases.
// Space complexity: O(1) auxiliary (in-place max-heap / min-heap).
// ============================================================================
class HeapSort {
private:
    static bool comesBefore(const ParkingRecord& a, const ParkingRecord& b,
                            const std::string& sortBy, bool ascending) {
        if (sortBy == "duration") {
            return ascending ? (a.durationSeconds < b.durationSeconds)
                             : (a.durationSeconds > b.durationSeconds);
        }
        if (sortBy == "charges") {
            return ascending ? (a.totalCharges < b.totalCharges)
                             : (a.totalCharges > b.totalCharges);
        }
        // Default: entryTime
        return ascending ? (a.entryTime < b.entryTime)
                         : (a.entryTime > b.entryTime);
    }

    // For ascending order we build a max-heap so the largest moves to the end.
    // For descending order we build a min-heap so the smallest moves to the end.
    // Equivalently, siftDown promotes whichever child should sit closer to the end.
    static void siftDown(std::vector<ParkingRecord>& arr, std::size_t n, std::size_t i,
                         const std::string& sortBy, bool ascending,
                         int& comparisons, int& swaps) {
        while (true) {
            std::size_t target = i;
            std::size_t left = 2 * i + 1;
            std::size_t right = 2 * i + 2;

            if (left < n) {
                ++comparisons;
                if (comesBefore(arr[target], arr[left], sortBy, ascending)) {
                    target = left;
                }
            }
            if (right < n) {
                ++comparisons;
                if (comesBefore(arr[target], arr[right], sortBy, ascending)) {
                    target = right;
                }
            }
            if (target != i) {
                std::swap(arr[i], arr[target]);
                ++swaps;
                i = target;
            } else {
                break;
            }
        }
    }

public:
    static void sort(std::vector<ParkingRecord>& records,
                     const std::string& sortBy = "entryTime",
                     bool ascending = false,
                     OperationTrace* traceOut = nullptr) {
        auto t0 = std::chrono::high_resolution_clock::now();
        int comparisons = 0;
        int swaps = 0;
        const std::size_t n = records.size();

        if (n > 1) {
            // Phase 1: Build heap bottom-up in O(n)
            for (std::size_t i = n / 2; i > 0; --i) {
                siftDown(records, n, i - 1, sortBy, ascending, comparisons, swaps);
            }
            // Phase 2: Repeatedly extract extreme element in O(n log n)
            for (std::size_t end = n - 1; end > 0; --end) {
                std::swap(records[0], records[end]);
                ++swaps;
                siftDown(records, end, 0, sortBy, ascending, comparisons, swaps);
            }
        }

        if (traceOut != nullptr) {
            auto t1 = std::chrono::high_resolution_clock::now();
            traceOut->structure = "HEAP_SORT";
            traceOut->operation = "SORT";
            traceOut->targetKey = sortBy + (ascending ? "_ASC" : "_DESC");
            traceOut->theoreticalComplexity = "O(n log n)";
            traceOut->comparisons = comparisons;
            traceOut->swaps = swaps;
            traceOut->operationsCount = comparisons + swaps;
            traceOut->executionMicroseconds = std::chrono::duration<double, std::micro>(t1 - t0).count();
            traceOut->timestamp = nowEpochSeconds();
            traceOut->summary = "Heap-sorted " + std::to_string(n) + " record(s) by " + sortBy +
                                " (" + (ascending ? "ascending" : "descending") + "): " +
                                std::to_string(comparisons) + " comparisons, " +
                                std::to_string(swaps) + " swaps";
        }
    }
};

} // namespace sps
