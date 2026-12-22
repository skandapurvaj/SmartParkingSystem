#pragma once

#include <algorithm>
#include <cstddef>
#include <functional>
#include <optional>
#include <stdexcept>
#include <string>
#include <utility>
#include <vector>

#include "../models/OperationTrace.h"

namespace sps {

// ============================================================================
// Module 9: Custom Array-Based Binary Min-Heap
// Zero-based indexing:
//   parent(i) = (i - 1) / 2
//   left(i)   = 2 * i + 1
//   right(i)  = 2 * i + 2
// Maintains both complete binary tree property and min-heap ordering property.
// ============================================================================
template <typename T, typename Compare = std::less<T>>
class MinHeap {
private:
    std::vector<T> data_;
    Compare comp_;

    static json snapshotLabels(const std::vector<T>& arr, std::function<std::string(const T&)> labelFn) {
        json out = json::array();
        if (!labelFn) return out;
        for (const auto& item : arr) {
            out.push_back(labelFn(item));
        }
        return out;
    }

public:
    MinHeap() = default;
    explicit MinHeap(Compare comp) : comp_(std::move(comp)) {}

    static std::size_t parentIndex(std::size_t i) { return (i - 1) / 2; }
    static std::size_t leftChildIndex(std::size_t i) { return 2 * i + 1; }
    static std::size_t rightChildIndex(std::size_t i) { return 2 * i + 2; }

    bool isEmpty() const { return data_.empty(); }
    std::size_t size() const { return data_.size(); }
    const std::vector<T>& data() const { return data_; }

    void clear() { data_.clear(); }

    const T& peek() const {
        if (data_.empty()) {
            throw std::runtime_error("Cannot peek an empty MinHeap");
        }
        return data_[0];
    }

    // Sift element at index i upward until heap ordering holds.
    int siftUp(std::size_t i, OperationTrace* traceOut = nullptr,
               const std::function<std::string(const T&)>& labelFn = nullptr) {
        int swaps = 0;
        while (i > 0) {
            std::size_t p = parentIndex(i);
            if (traceOut != nullptr) {
                ++traceOut->comparisons;
            }
            if (comp_(data_[i], data_[p])) {
                std::string childLbl = labelFn ? labelFn(data_[i]) : "";
                std::string parentLbl = labelFn ? labelFn(data_[p]) : "";
                std::swap(data_[i], data_[p]);
                ++swaps;
                if (traceOut != nullptr) {
                    ++traceOut->swaps;
                    traceOut->steps.push_back({
                        "SIFT_UP_SWAP",
                        "Swapped child[" + std::to_string(i) + "] (" + childLbl +
                        ") with parent[" + std::to_string(p) + "] (" + parentLbl + ")",
                        static_cast<int>(i), static_cast<int>(p), childLbl,
                        {{"array", snapshotLabels(data_, labelFn)}}
                    });
                }
                i = p;
            } else {
                break;
            }
        }
        return swaps;
    }

    // Sift element at index i downward within heap size n.
    int siftDown(std::size_t i, std::size_t n, OperationTrace* traceOut = nullptr,
                 const std::function<std::string(const T&)>& labelFn = nullptr) {
        int swaps = 0;
        while (true) {
            std::size_t l = leftChildIndex(i);
            std::size_t r = rightChildIndex(i);
            std::size_t smallest = i;

            if (l < n) {
                if (traceOut != nullptr) ++traceOut->comparisons;
                if (comp_(data_[l], data_[smallest])) {
                    smallest = l;
                }
            }
            if (r < n) {
                if (traceOut != nullptr) ++traceOut->comparisons;
                if (comp_(data_[r], data_[smallest])) {
                    smallest = r;
                }
            }

            if (smallest != i) {
                std::string lblA = labelFn ? labelFn(data_[i]) : "";
                std::string lblB = labelFn ? labelFn(data_[smallest]) : "";
                std::swap(data_[i], data_[smallest]);
                ++swaps;
                if (traceOut != nullptr) {
                    ++traceOut->swaps;
                    traceOut->steps.push_back({
                        "SIFT_DOWN_SWAP",
                        "Swapped parent[" + std::to_string(i) + "] (" + lblA +
                        ") with child[" + std::to_string(smallest) + "] (" + lblB + ")",
                        static_cast<int>(i), static_cast<int>(smallest), lblA,
                        {{"array", snapshotLabels(data_, labelFn)}}
                    });
                }
                i = smallest;
            } else {
                break;
            }
        }
        return swaps;
    }

    // Public heapify alias for index i (maintains min-heap subtree invariant)
    int heapify(std::size_t i, OperationTrace* traceOut = nullptr,
                const std::function<std::string(const T&)>& labelFn = nullptr) {
        if (i >= data_.size()) return 0;
        return siftDown(i, data_.size(), traceOut, labelFn);
    }

    // O(n) bottom-up heap construction
    void buildHeap(const std::vector<T>& items, OperationTrace* traceOut = nullptr,
                   const std::function<std::string(const T&)>& labelFn = nullptr) {
        data_ = items;
        if (traceOut != nullptr) {
            traceOut->structure = "MIN_HEAP";
            traceOut->operation = "BUILD_HEAP";
            traceOut->theoreticalComplexity = "O(n)";
            traceOut->timestamp = nowEpochSeconds();
            traceOut->steps.push_back({
                "BUILD_START",
                "Loaded " + std::to_string(data_.size()) + " elements for bottom-up heapify",
                -1, -1, "",
                {{"array", snapshotLabels(data_, labelFn)}}
            });
        }
        if (data_.size() > 1) {
            std::size_t startIdx = (data_.size() / 2);
            while (startIdx > 0) {
                --startIdx;
                heapify(startIdx, traceOut, labelFn);
            }
        }
        if (traceOut != nullptr) {
            traceOut->operationsCount = traceOut->comparisons + traceOut->swaps;
            traceOut->summary = "Built min-heap of " + std::to_string(data_.size()) + " item(s) with " +
                                std::to_string(traceOut->swaps) + " swap(s)";
        }
    }

    // O(log n) insertion
    void insert(const T& value, OperationTrace* traceOut = nullptr,
                const std::function<std::string(const T&)>& labelFn = nullptr) {
        data_.push_back(value);
        std::size_t idx = data_.size() - 1;
        if (traceOut != nullptr) {
            traceOut->steps.push_back({
                "HEAP_APPEND",
                "Appended " + (labelFn ? labelFn(value) : std::string("element")) +
                " at index " + std::to_string(idx),
                static_cast<int>(idx), -1, labelFn ? labelFn(value) : "",
                {{"array", snapshotLabels(data_, labelFn)}}
            });
        }
        siftUp(idx, traceOut, labelFn);
    }

    // O(log n) extract minimum (root)
    std::optional<T> extractMin(OperationTrace* traceOut = nullptr,
                                const std::function<std::string(const T&)>& labelFn = nullptr) {
        if (data_.empty()) {
            return std::nullopt;
        }
        T minItem = data_[0];
        std::string rootLbl = labelFn ? labelFn(minItem) : "";

        if (data_.size() == 1) {
            data_.pop_back();
            if (traceOut != nullptr) {
                traceOut->steps.push_back({
                    "EXTRACT_ROOT",
                    "Removed last element " + rootLbl + " (heap is now empty)",
                    0, -1, rootLbl,
                    {{"array", json::array()}}
                });
            }
            return minItem;
        }

        data_[0] = std::move(data_.back());
        data_.pop_back();
        if (traceOut != nullptr) {
            traceOut->steps.push_back({
                "MOVE_LAST_TO_ROOT",
                "Extracted root " + rootLbl + "; moved last element to index 0",
                0, static_cast<int>(data_.size()), rootLbl,
                {{"array", snapshotLabels(data_, labelFn)}}
            });
        }
        siftDown(0, data_.size(), traceOut, labelFn);
        return minItem;
    }

    // O(n) removal of an arbitrary selected element matching predicate
    template <typename Predicate>
    bool removeSelected(Predicate pred, T* removedOut = nullptr, OperationTrace* traceOut = nullptr,
                        const std::function<std::string(const T&)>& labelFn = nullptr) {
        std::size_t idx = data_.size();
        for (std::size_t i = 0; i < data_.size(); ++i) {
            if (traceOut != nullptr) ++traceOut->comparisons;
            if (pred(data_[i])) {
                idx = i;
                break;
            }
        }
        if (idx == data_.size()) {
            return false;
        }
        if (removedOut != nullptr) {
            *removedOut = data_[idx];
        }
        std::string removedLbl = labelFn ? labelFn(data_[idx]) : "";
        std::size_t lastIdx = data_.size() - 1;
        if (idx == lastIdx) {
            data_.pop_back();
            if (traceOut != nullptr) {
                traceOut->steps.push_back({
                    "REMOVE_LAST",
                    "Removed " + removedLbl + " from index " + std::to_string(idx),
                    static_cast<int>(idx), -1, removedLbl,
                    {{"array", snapshotLabels(data_, labelFn)}}
                });
            }
            return true;
        }

        data_[idx] = std::move(data_[lastIdx]);
        data_.pop_back();
        if (traceOut != nullptr) {
            traceOut->steps.push_back({
                "REMOVE_REPLACE",
                "Removed " + removedLbl + " at index " + std::to_string(idx) + "; replaced with last element",
                static_cast<int>(idx), static_cast<int>(lastIdx), removedLbl,
                {{"array", snapshotLabels(data_, labelFn)}}
            });
        }
        // Restore heap invariant in whichever direction is required
        if (idx > 0 && comp_(data_[idx], data_[parentIndex(idx)])) {
            siftUp(idx, traceOut, labelFn);
        } else {
            siftDown(idx, data_.size(), traceOut, labelFn);
        }
        return true;
    }

    // Validates both structural completeness (implicit in contiguous array)
    // and min-heap ordering at every parent-child pair.
    bool validateHeapProperty() const {
        const std::size_t n = data_.size();
        for (std::size_t i = 0; i < n; ++i) {
            std::size_t l = leftChildIndex(i);
            std::size_t r = rightChildIndex(i);
            if (l < n && comp_(data_[l], data_[i])) {
                return false;
            }
            if (r < n && comp_(data_[r], data_[i])) {
                return false;
            }
        }
        return true;
    }
};

} // namespace sps
