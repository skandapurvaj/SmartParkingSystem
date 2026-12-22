#pragma once

#include <cstdint>
#include <string>
#include <vector>

#include "Types.h"

namespace sps {

struct TraceStep {
    std::string action;      // e.g., "HASH", "VISIT_NODE", "COMPARE", "SWAP", "ENQUEUE", "DEQUEUE", "SIFT_UP", "SIFT_DOWN", "EXTRACT_MIN"
    std::string description;
    int indexA = -1;
    int indexB = -1;
    std::string key;
    json snapshot = json::object();

    json toJson() const {
        return json{
            {"action", action},
            {"description", description},
            {"indexA", indexA},
            {"indexB", indexB},
            {"key", key},
            {"snapshot", snapshot}
        };
    }
};

struct OperationTrace {
    uint64_t traceId = 0;
    std::string structure;   // "HASH_TABLE", "FIFO_QUEUE", "MIN_HEAP", "HEAP_SORT", "ALLOCATION"
    std::string operation;   // "INSERT", "SEARCH", "DELETE", "ENQUEUE", "DEQUEUE", "CANCEL", "EXTRACT_MIN", "BUILD_HEAP", "SORT"
    std::string targetKey;
    std::string summary;
    std::string theoreticalComplexity;
    int operationsCount = 0;
    int comparisons = 0;
    int swaps = 0;
    double executionMicroseconds = 0.0;
    int64_t timestamp = 0;
    std::vector<TraceStep> steps;

    json toJson() const {
        json arr = json::array();
        for (const auto& s : steps) {
            arr.push_back(s.toJson());
        }
        return json{
            {"traceId", traceId},
            {"structure", structure},
            {"operation", operation},
            {"targetKey", targetKey},
            {"summary", summary},
            {"theoreticalComplexity", theoreticalComplexity},
            {"operationsCount", operationsCount},
            {"comparisons", comparisons},
            {"swaps", swaps},
            {"executionMicroseconds", executionMicroseconds},
            {"timestamp", timestamp},
            {"timestampFormatted", formatEpochLocal(timestamp)},
            {"steps", arr}
        };
    }
};

struct ActivityEvent {
    uint64_t id = 0;
    std::string type;        // ENTRY, EXIT, AUTO_ALLOCATE, WAIT, CANCEL, RESERVATION, EXPIRE, SYSTEM
    std::string registrationNumber;
    std::string slotId;
    std::string message;
    int64_t timestamp = 0;

    json toJson() const {
        return json{
            {"id", id},
            {"type", type},
            {"registrationNumber", registrationNumber},
            {"slotId", slotId},
            {"message", message},
            {"timestamp", timestamp},
            {"timestampFormatted", formatEpochLocal(timestamp)}
        };
    }

    static ActivityEvent fromJson(const json& j) {
        ActivityEvent e;
        e.id = j.value("id", uint64_t{0});
        e.type = j.value("type", "SYSTEM");
        e.registrationNumber = j.value("registrationNumber", "");
        e.slotId = j.value("slotId", "");
        e.message = j.value("message", "");
        e.timestamp = j.value("timestamp", int64_t{0});
        return e;
    }
};

} // namespace sps
