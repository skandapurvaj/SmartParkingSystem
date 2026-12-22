#pragma once

#include <chrono>
#include <cstddef>
#include <cstdint>
#include <string>
#include <vector>

#include "LinkedList.h"
#include "../models/OperationTrace.h"
#include "../models/Vehicle.h"

namespace sps {

// ============================================================================
// Lab Module 1: Custom Hash Table with Separate Chaining
// - Key: Normalized alphanumeric vehicle registration number
// - Buckets: Dynamically allocated array of custom SinglyLinkedList<Vehicle>
// - NO std::unordered_map is used anywhere.
// - Average-case search/insert/delete: O(1)
// - Worst-case search/insert/delete:   O(n) (all keys collide into 1 bucket)
// ============================================================================
class HashTable {
private:
    std::size_t bucketCount_;
    SinglyLinkedList<Vehicle>* buckets_;
    std::size_t size_ = 0;
    std::size_t totalCollisions_ = 0;
    uint64_t totalSearches_ = 0;
    uint64_t totalSearchComparisons_ = 0;
    uint64_t totalInserts_ = 0;
    uint64_t totalDeletes_ = 0;
    int lastSearchComparisons_ = 0;

    static int charToValue(char ch) {
        if (ch >= '0' && ch <= '9') return (ch - '0') + 1;
        if (ch >= 'A' && ch <= 'Z') return (ch - 'A') + 11;
        return static_cast<unsigned char>(ch) + 1;
    }

public:
    explicit HashTable(std::size_t bucketCount = 17)
        : bucketCount_(bucketCount < 3 ? 3 : bucketCount),
          buckets_(new SinglyLinkedList<Vehicle>[bucketCount_]) {}

    ~HashTable() {
        delete[] buckets_;
        buckets_ = nullptr;
    }

    // Copy constructor (deep copy of every bucket chain)
    HashTable(const HashTable& other)
        : bucketCount_(other.bucketCount_),
          buckets_(new SinglyLinkedList<Vehicle>[bucketCount_]),
          size_(other.size_),
          totalCollisions_(other.totalCollisions_),
          totalSearches_(other.totalSearches_),
          totalSearchComparisons_(other.totalSearchComparisons_),
          totalInserts_(other.totalInserts_),
          totalDeletes_(other.totalDeletes_),
          lastSearchComparisons_(other.lastSearchComparisons_) {
        for (std::size_t i = 0; i < bucketCount_; ++i) {
            buckets_[i] = other.buckets_[i];
        }
    }

    HashTable& operator=(const HashTable& other) {
        if (this != &other) {
            HashTable temp(other);
            swap(temp);
        }
        return *this;
    }

    HashTable(HashTable&& other) noexcept
        : bucketCount_(other.bucketCount_),
          buckets_(other.buckets_),
          size_(other.size_),
          totalCollisions_(other.totalCollisions_),
          totalSearches_(other.totalSearches_),
          totalSearchComparisons_(other.totalSearchComparisons_),
          totalInserts_(other.totalInserts_),
          totalDeletes_(other.totalDeletes_),
          lastSearchComparisons_(other.lastSearchComparisons_) {
        other.bucketCount_ = 0;
        other.buckets_ = nullptr;
        other.size_ = 0;
    }

    HashTable& operator=(HashTable&& other) noexcept {
        if (this != &other) {
            delete[] buckets_;
            bucketCount_ = other.bucketCount_;
            buckets_ = other.buckets_;
            size_ = other.size_;
            totalCollisions_ = other.totalCollisions_;
            totalSearches_ = other.totalSearches_;
            totalSearchComparisons_ = other.totalSearchComparisons_;
            totalInserts_ = other.totalInserts_;
            totalDeletes_ = other.totalDeletes_;
            lastSearchComparisons_ = other.lastSearchComparisons_;
            other.bucketCount_ = 0;
            other.buckets_ = nullptr;
            other.size_ = 0;
        }
        return *this;
    }

    void swap(HashTable& other) noexcept {
        std::swap(bucketCount_, other.bucketCount_);
        std::swap(buckets_, other.buckets_);
        std::swap(size_, other.size_);
        std::swap(totalCollisions_, other.totalCollisions_);
        std::swap(totalSearches_, other.totalSearches_);
        std::swap(totalSearchComparisons_, other.totalSearchComparisons_);
        std::swap(totalInserts_, other.totalInserts_);
        std::swap(totalDeletes_, other.totalDeletes_);
        std::swap(lastSearchComparisons_, other.lastSearchComparisons_);
    }

    void resizeBuckets(std::size_t newBucketCount) {
        std::size_t count = newBucketCount < 3 ? 3 : newBucketCount;
        std::vector<Vehicle> all = getAllVehicles();
        delete[] buckets_;
        bucketCount_ = count;
        buckets_ = new SinglyLinkedList<Vehicle>[bucketCount_];
        size_ = 0;
        totalCollisions_ = 0;
        for (const auto& v : all) {
            insert(v);
        }
    }

    void clear() {
        for (std::size_t i = 0; i < bucketCount_; ++i) {
            buckets_[i].clear();
        }
        size_ = 0;
        totalCollisions_ = 0;
        lastSearchComparisons_ = 0;
    }

    // Polynomial rolling hash for alphanumeric registration numbers
    // Returns raw hash before modulo so the visualizer can show both values.
    uint64_t computeRawHash(const std::string& rawKey) const {
        std::string key = normalizeRegistration(rawKey);
        uint64_t hash = 0;
        const uint64_t base = 31;
        for (char ch : key) {
            hash = hash * base + static_cast<uint64_t>(charToValue(ch));
        }
        return hash;
    }

    std::size_t hashFunction(const std::string& rawKey) const {
        return static_cast<std::size_t>(computeRawHash(rawKey) % bucketCount_);
    }

    // Insert with duplicate detection and collision tracking.
    // Returns false if a vehicle with the same normalized registration already exists.
    bool insert(const Vehicle& vehicle, OperationTrace* traceOut = nullptr) {
        auto t0 = std::chrono::high_resolution_clock::now();
        Vehicle normalized = vehicle;
        normalized.registrationNumber = normalizeRegistration(vehicle.registrationNumber);

        uint64_t rawHash = computeRawHash(normalized.registrationNumber);
        std::size_t idx = static_cast<std::size_t>(rawHash % bucketCount_);

        if (traceOut != nullptr) {
            traceOut->structure = "HASH_TABLE";
            traceOut->operation = "INSERT";
            traceOut->targetKey = normalized.registrationNumber;
            traceOut->theoreticalComplexity = "O(1) avg, O(n) worst";
            traceOut->timestamp = nowEpochSeconds();
            traceOut->steps.push_back({
                "HASH",
                "hash(" + normalized.registrationNumber + ") = " + std::to_string(rawHash) +
                " mod " + std::to_string(bucketCount_) + " = bucket " + std::to_string(idx),
                static_cast<int>(idx), -1, normalized.registrationNumber,
                {{"rawHash", rawHash}, {"bucket", idx}, {"bucketCount", bucketCount_}}
            });
        }

        int comparisons = 0;
        Vehicle* existing = buckets_[idx].search(
            [&normalized](const Vehicle& v) { return v.registrationNumber == normalized.registrationNumber; },
            &comparisons
        );

        if (existing != nullptr) {
            if (traceOut != nullptr) {
                traceOut->comparisons = comparisons;
                traceOut->operationsCount = comparisons + 1;
                traceOut->summary = "Duplicate detected for " + normalized.registrationNumber + " in bucket " + std::to_string(idx);
                traceOut->steps.push_back({
                    "DUPLICATE",
                    "Key already exists in bucket " + std::to_string(idx) + " after " + std::to_string(comparisons) + " comparison(s)",
                    static_cast<int>(idx), -1, normalized.registrationNumber,
                    {{"duplicate", true}, {"comparisons", comparisons}}
                });
                auto t1 = std::chrono::high_resolution_clock::now();
                traceOut->executionMicroseconds = std::chrono::duration<double, std::micro>(t1 - t0).count();
            }
            return false;
        }

        bool collided = !buckets_[idx].isEmpty();
        if (collided) {
            ++totalCollisions_;
        }

        buckets_[idx].insertAtEnd(normalized);
        ++size_;
        ++totalInserts_;

        if (traceOut != nullptr) {
            traceOut->comparisons = comparisons;
            traceOut->operationsCount = comparisons + 1;
            traceOut->summary = "Inserted " + normalized.registrationNumber + " into bucket " + std::to_string(idx) +
                                (collided ? " (collision chained)" : " (no collision)");
            traceOut->steps.push_back({
                collided ? "COLLISION_APPEND" : "INSERT_NODE",
                collided
                    ? ("Collision in bucket " + std::to_string(idx) + ": appended to linked list (chain length " + std::to_string(buckets_[idx].size()) + ")")
                    : ("Inserted as head node in empty bucket " + std::to_string(idx)),
                static_cast<int>(idx), static_cast<int>(buckets_[idx].size() - 1), normalized.registrationNumber,
                {{"collision", collided}, {"chainLength", buckets_[idx].size()}}
            });
            auto t1 = std::chrono::high_resolution_clock::now();
            traceOut->executionMicroseconds = std::chrono::duration<double, std::micro>(t1 - t0).count();
        }
        return true;
    }

    Vehicle* search(const std::string& rawKey, OperationTrace* traceOut = nullptr) {
        auto t0 = std::chrono::high_resolution_clock::now();
        std::string key = normalizeRegistration(rawKey);
        uint64_t rawHash = computeRawHash(key);
        std::size_t idx = static_cast<std::size_t>(rawHash % bucketCount_);

        if (traceOut != nullptr) {
            traceOut->structure = "HASH_TABLE";
            traceOut->operation = "SEARCH";
            traceOut->targetKey = key;
            traceOut->theoreticalComplexity = "O(1) avg, O(n) worst";
            traceOut->timestamp = nowEpochSeconds();
            traceOut->steps.push_back({
                "HASH",
                "hash(" + key + ") = " + std::to_string(rawHash) +
                " mod " + std::to_string(bucketCount_) + " = bucket " + std::to_string(idx),
                static_cast<int>(idx), -1, key,
                {{"rawHash", rawHash}, {"bucket", idx}, {"chainLength", buckets_[idx].size()}}
            });
        }

        int comparisons = 0;
        int nodePos = 0;
        Vehicle* found = nullptr;
        auto* curr = buckets_[idx].head();

        while (curr != nullptr) {
            ++comparisons;
            bool match = (curr->data.registrationNumber == key);
            if (traceOut != nullptr) {
                traceOut->steps.push_back({
                    match ? "FOUND" : "VISIT_NODE",
                    match
                        ? ("Match at bucket " + std::to_string(idx) + ", node #" + std::to_string(nodePos) + " (" + curr->data.registrationNumber + ")")
                        : ("Visited bucket " + std::to_string(idx) + ", node #" + std::to_string(nodePos) + " (" + curr->data.registrationNumber + ") != " + key),
                    static_cast<int>(idx), nodePos, curr->data.registrationNumber,
                    {{"match", match}, {"nodeIndex", nodePos}}
                });
            }
            if (match) {
                found = &(curr->data);
                break;
            }
            curr = curr->next;
            ++nodePos;
        }

        ++totalSearches_;
        totalSearchComparisons_ += static_cast<uint64_t>(comparisons);
        lastSearchComparisons_ = comparisons;

        if (traceOut != nullptr) {
            traceOut->comparisons = comparisons;
            traceOut->operationsCount = comparisons + 1;
            traceOut->summary = found
                ? ("Found " + key + " in bucket " + std::to_string(idx) + " in " + std::to_string(comparisons) + " comparison(s)")
                : (key + " not found in bucket " + std::to_string(idx) + " after " + std::to_string(comparisons) + " comparison(s)");
            auto t1 = std::chrono::high_resolution_clock::now();
            traceOut->executionMicroseconds = std::chrono::duration<double, std::micro>(t1 - t0).count();
        }
        return found;
    }

    const Vehicle* search(const std::string& rawKey) const {
        std::string key = normalizeRegistration(rawKey);
        std::size_t idx = hashFunction(key);
        return buckets_[idx].search([&key](const Vehicle& v) {
            return v.registrationNumber == key;
        });
    }

    bool update(const Vehicle& vehicle) {
        Vehicle* existing = search(vehicle.registrationNumber);
        if (existing == nullptr) return false;
        std::string key = existing->registrationNumber;
        *existing = vehicle;
        existing->registrationNumber = key;
        return true;
    }

    bool remove(const std::string& rawKey, OperationTrace* traceOut = nullptr, Vehicle* removedOut = nullptr) {
        auto t0 = std::chrono::high_resolution_clock::now();
        std::string key = normalizeRegistration(rawKey);
        uint64_t rawHash = computeRawHash(key);
        std::size_t idx = static_cast<std::size_t>(rawHash % bucketCount_);

        int comparisons = 0;
        bool deleted = buckets_[idx].deleteByPredicate(
            [&key](const Vehicle& v) { return v.registrationNumber == key; },
            &comparisons,
            removedOut
        );

        if (deleted) {
            --size_;
            ++totalDeletes_;
        }

        if (traceOut != nullptr) {
            traceOut->structure = "HASH_TABLE";
            traceOut->operation = "DELETE";
            traceOut->targetKey = key;
            traceOut->theoreticalComplexity = "O(1) avg, O(n) worst";
            traceOut->comparisons = comparisons;
            traceOut->operationsCount = comparisons + 1;
            traceOut->timestamp = nowEpochSeconds();
            traceOut->summary = deleted
                ? ("Deleted " + key + " from bucket " + std::to_string(idx) + " in " + std::to_string(comparisons) + " comparison(s)")
                : (key + " not found for deletion in bucket " + std::to_string(idx));
            traceOut->steps.push_back({
                "HASH",
                "hash(" + key + ") mod " + std::to_string(bucketCount_) + " = bucket " + std::to_string(idx),
                static_cast<int>(idx), -1, key,
                {{"rawHash", rawHash}, {"bucket", idx}}
            });
            traceOut->steps.push_back({
                deleted ? "DELETE_NODE" : "NOT_FOUND",
                traceOut->summary,
                static_cast<int>(idx), -1, key,
                {{"deleted", deleted}, {"chainLength", buckets_[idx].size()}}
            });
            auto t1 = std::chrono::high_resolution_clock::now();
            traceOut->executionMicroseconds = std::chrono::duration<double, std::micro>(t1 - t0).count();
        }
        return deleted;
    }

    std::vector<Vehicle> getAllVehicles() const {
        std::vector<Vehicle> all;
        all.reserve(size_);
        for (std::size_t i = 0; i < bucketCount_; ++i) {
            buckets_[i].traverse([&all](const Vehicle& v) {
                all.push_back(v);
            });
        }
        return all;
    }

    std::size_t size() const { return size_; }
    std::size_t bucketCount() const { return bucketCount_; }
    std::size_t collisionCount() const { return totalCollisions_; }
    double loadFactor() const {
        return bucketCount_ == 0 ? 0.0 : static_cast<double>(size_) / static_cast<double>(bucketCount_);
    }

    std::size_t activeCollisionCount() const {
        std::size_t collisions = 0;
        for (std::size_t i = 0; i < bucketCount_; ++i) {
            if (buckets_[i].size() > 1) {
                collisions += (buckets_[i].size() - 1);
            }
        }
        return collisions;
    }

    std::size_t maxChainLength() const {
        std::size_t maxLen = 0;
        for (std::size_t i = 0; i < bucketCount_; ++i) {
            if (buckets_[i].size() > maxLen) {
                maxLen = buckets_[i].size();
            }
        }
        return maxLen;
    }

    json getMetricsJson() const {
        double avgComp = totalSearches_ == 0
            ? 0.0
            : static_cast<double>(totalSearchComparisons_) / static_cast<double>(totalSearches_);
        return json{
            {"bucketCount", bucketCount_},
            {"elementCount", size_},
            {"loadFactor", loadFactor()},
            {"totalCollisions", totalCollisions_},
            {"activeCollisionNodes", activeCollisionCount()},
            {"maxChainLength", maxChainLength()},
            {"totalInserts", totalInserts_},
            {"totalSearches", totalSearches_},
            {"totalDeletes", totalDeletes_},
            {"lastSearchComparisons", lastSearchComparisons_},
            {"averageSearchComparisons", avgComp},
            {"theoreticalAverage", "O(1)"},
            {"theoreticalWorst", "O(n)"}
        };
    }

    json toVisualizerJson(const std::string& searchQuery = "") const {
        json bucketsArr = json::array();
        for (std::size_t i = 0; i < bucketCount_; ++i) {
            json chain = json::array();
            int nodeIdx = 0;
            buckets_[i].traverse([&](const Vehicle& v) {
                json nodeJson = v.toJson();
                nodeJson["nodeIndex"] = nodeIdx++;
                nodeJson["rawHash"] = computeRawHash(v.registrationNumber);
                chain.push_back(nodeJson);
            });
            bucketsArr.push_back({
                {"bucketIndex", i},
                {"chainLength", buckets_[i].size()},
                {"hasCollision", buckets_[i].size() > 1},
                {"nodes", chain}
            });
        }

        json result{
            {"metrics", getMetricsJson()},
            {"buckets", bucketsArr}
        };

        if (!searchQuery.empty()) {
            HashTable copy(*this);
            OperationTrace trace;
            Vehicle* found = copy.search(searchQuery, &trace);
            result["searchTrace"] = trace.toJson();
            result["searchResult"] = found ? found->toJson() : json(nullptr);
        }
        return result;
    }
};

} // namespace sps
