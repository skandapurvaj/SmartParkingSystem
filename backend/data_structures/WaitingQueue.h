#pragma once

#include <chrono>
#include <cstddef>
#include <cstdint>
#include <optional>
#include <string>
#include <vector>

#include "../models/OperationTrace.h"
#include "../models/Vehicle.h"

namespace sps {

// ============================================================================
// Module 5: Custom Linked-List-Based FIFO Waiting Queue
// - Explicit front_ and rear_ pointers
// - NO std::queue used anywhere.
// - enqueue(): O(1)
// - dequeue(): O(1)
// - peek():    O(1)
// - isEmpty(): O(1)
// - size():    O(1)
// - cancelVehicle(): O(n)
// ============================================================================
class WaitingQueue {
public:
    struct Node {
        Vehicle data;
        Node* next;
        explicit Node(const Vehicle& v) : data(v), next(nullptr) {}
    };

private:
    std::string categoryName_;
    Node* front_ = nullptr;
    Node* rear_ = nullptr;
    std::size_t count_ = 0;
    uint64_t totalEnqueues_ = 0;
    uint64_t totalDequeues_ = 0;
    uint64_t totalCancellations_ = 0;

public:
    explicit WaitingQueue(std::string categoryName = "STANDARD_CAR")
        : categoryName_(std::move(categoryName)) {}

    ~WaitingQueue() {
        clear();
    }

    // Copy constructor (deep copy)
    WaitingQueue(const WaitingQueue& other)
        : categoryName_(other.categoryName_),
          totalEnqueues_(other.totalEnqueues_),
          totalDequeues_(other.totalDequeues_),
          totalCancellations_(other.totalCancellations_) {
        Node* curr = other.front_;
        while (curr != nullptr) {
            enqueueRaw(curr->data);
            curr = curr->next;
        }
    }

    WaitingQueue& operator=(const WaitingQueue& other) {
        if (this != &other) {
            WaitingQueue temp(other);
            swap(temp);
        }
        return *this;
    }

    WaitingQueue(WaitingQueue&& other) noexcept
        : categoryName_(std::move(other.categoryName_)),
          front_(other.front_),
          rear_(other.rear_),
          count_(other.count_),
          totalEnqueues_(other.totalEnqueues_),
          totalDequeues_(other.totalDequeues_),
          totalCancellations_(other.totalCancellations_) {
        other.front_ = nullptr;
        other.rear_ = nullptr;
        other.count_ = 0;
    }

    WaitingQueue& operator=(WaitingQueue&& other) noexcept {
        if (this != &other) {
            clear();
            categoryName_ = std::move(other.categoryName_);
            front_ = other.front_;
            rear_ = other.rear_;
            count_ = other.count_;
            totalEnqueues_ = other.totalEnqueues_;
            totalDequeues_ = other.totalDequeues_;
            totalCancellations_ = other.totalCancellations_;
            other.front_ = nullptr;
            other.rear_ = nullptr;
            other.count_ = 0;
        }
        return *this;
    }

    void swap(WaitingQueue& other) noexcept {
        std::swap(categoryName_, other.categoryName_);
        std::swap(front_, other.front_);
        std::swap(rear_, other.rear_);
        std::swap(count_, other.count_);
        std::swap(totalEnqueues_, other.totalEnqueues_);
        std::swap(totalDequeues_, other.totalDequeues_);
        std::swap(totalCancellations_, other.totalCancellations_);
    }

private:
    void enqueueRaw(const Vehicle& vehicle) {
        Node* newNode = new Node(vehicle);
        if (rear_ == nullptr) {
            front_ = rear_ = newNode;
        } else {
            rear_->next = newNode;
            rear_ = newNode;
        }
        ++count_;
    }

public:
    // O(1) insertion at rear
    void enqueue(const Vehicle& vehicle, OperationTrace* traceOut = nullptr) {
        auto t0 = std::chrono::high_resolution_clock::now();
        enqueueRaw(vehicle);
        ++totalEnqueues_;

        if (traceOut != nullptr) {
            traceOut->structure = "FIFO_QUEUE";
            traceOut->operation = "ENQUEUE";
            traceOut->targetKey = vehicle.registrationNumber;
            traceOut->theoreticalComplexity = "O(1)";
            traceOut->operationsCount = 1;
            traceOut->timestamp = nowEpochSeconds();
            traceOut->summary = "Enqueued " + vehicle.registrationNumber + " at rear of " + categoryName_ +
                                " queue (size = " + std::to_string(count_) + ")";
            traceOut->steps.push_back({
                "ENQUEUE",
                traceOut->summary,
                static_cast<int>(count_ - 1), -1, vehicle.registrationNumber,
                {{"front", front_->data.registrationNumber}, {"rear", rear_->data.registrationNumber}, {"size", count_}}
            });
            auto t1 = std::chrono::high_resolution_clock::now();
            traceOut->executionMicroseconds = std::chrono::duration<double, std::micro>(t1 - t0).count();
        }
    }

    // O(1) removal from front
    std::optional<Vehicle> dequeue(OperationTrace* traceOut = nullptr) {
        auto t0 = std::chrono::high_resolution_clock::now();
        if (front_ == nullptr) {
            return std::nullopt;
        }

        Node* temp = front_;
        Vehicle removed = temp->data;
        front_ = front_->next;
        if (front_ == nullptr) {
            rear_ = nullptr;
        }
        delete temp;
        --count_;
        ++totalDequeues_;

        if (traceOut != nullptr) {
            traceOut->structure = "FIFO_QUEUE";
            traceOut->operation = "DEQUEUE";
            traceOut->targetKey = removed.registrationNumber;
            traceOut->theoreticalComplexity = "O(1)";
            traceOut->operationsCount = 1;
            traceOut->timestamp = nowEpochSeconds();
            traceOut->summary = "Dequeued " + removed.registrationNumber + " from front of " + categoryName_ +
                                " queue (size = " + std::to_string(count_) + ")";
            traceOut->steps.push_back({
                "DEQUEUE",
                traceOut->summary,
                0, -1, removed.registrationNumber,
                {
                    {"front", front_ ? json(front_->data.registrationNumber) : json(nullptr)},
                    {"rear", rear_ ? json(rear_->data.registrationNumber) : json(nullptr)},
                    {"size", count_}
                }
            });
            auto t1 = std::chrono::high_resolution_clock::now();
            traceOut->executionMicroseconds = std::chrono::duration<double, std::micro>(t1 - t0).count();
        }
        return removed;
    }

    // O(1) peek at front
    const Vehicle* peek() const {
        return front_ != nullptr ? &(front_->data) : nullptr;
    }

    bool isEmpty() const { return count_ == 0; }
    std::size_t size() const { return count_; }
    const std::string& categoryName() const { return categoryName_; }

    // O(n) cancellation by normalized registration number
    bool cancelVehicle(const std::string& rawReg, Vehicle* removedOut = nullptr, OperationTrace* traceOut = nullptr) {
        auto t0 = std::chrono::high_resolution_clock::now();
        std::string key = normalizeRegistration(rawReg);
        Node* curr = front_;
        Node* prev = nullptr;
        int comparisons = 0;
        int pos = 0;

        while (curr != nullptr) {
            ++comparisons;
            if (curr->data.registrationNumber == key) {
                if (removedOut != nullptr) {
                    *removedOut = curr->data;
                }
                if (prev == nullptr) {
                    front_ = curr->next;
                } else {
                    prev->next = curr->next;
                }
                if (curr == rear_) {
                    rear_ = prev;
                }
                delete curr;
                --count_;
                ++totalCancellations_;

                if (traceOut != nullptr) {
                    traceOut->structure = "FIFO_QUEUE";
                    traceOut->operation = "CANCEL";
                    traceOut->targetKey = key;
                    traceOut->theoreticalComplexity = "O(n)";
                    traceOut->comparisons = comparisons;
                    traceOut->operationsCount = comparisons;
                    traceOut->timestamp = nowEpochSeconds();
                    traceOut->summary = "Cancelled " + key + " from " + categoryName_ + " FIFO queue at position " + std::to_string(pos + 1);
                    traceOut->steps.push_back({
                        "CANCEL",
                        traceOut->summary,
                        pos, -1, key,
                        {{"position", pos + 1}, {"size", count_}}
                    });
                    auto t1 = std::chrono::high_resolution_clock::now();
                    traceOut->executionMicroseconds = std::chrono::duration<double, std::micro>(t1 - t0).count();
                }
                return true;
            }
            prev = curr;
            curr = curr->next;
            ++pos;
        }
        return false;
    }

    int findPosition(const std::string& rawReg) const {
        std::string key = normalizeRegistration(rawReg);
        Node* curr = front_;
        int pos = 1;
        while (curr != nullptr) {
            if (curr->data.registrationNumber == key) return pos;
            curr = curr->next;
            ++pos;
        }
        return -1;
    }

    std::vector<Vehicle> toVector() const {
        std::vector<Vehicle> out;
        out.reserve(count_);
        Node* curr = front_;
        while (curr != nullptr) {
            out.push_back(curr->data);
            curr = curr->next;
        }
        return out;
    }

    // Human-readable display snapshot (also used in API & visualizer)
    std::string display() const {
        std::string out = "[" + categoryName_ + "] FRONT -> ";
        Node* curr = front_;
        while (curr != nullptr) {
            out += curr->data.registrationNumber + " -> ";
            curr = curr->next;
        }
        out += "NULL (REAR: " + (rear_ ? rear_->data.registrationNumber : "NULL") + ")";
        return out;
    }

    void clear() {
        Node* curr = front_;
        while (curr != nullptr) {
            Node* nextNode = curr->next;
            delete curr;
            curr = nextNode;
        }
        front_ = nullptr;
        rear_ = nullptr;
        count_ = 0;
    }

    json toVisualizerJson() const {
        json nodes = json::array();
        Node* curr = front_;
        int pos = 1;
        int64_t now = nowEpochSeconds();
        while (curr != nullptr) {
            json item = curr->data.toJson();
            item["position"] = pos;
            item["isFront"] = (curr == front_);
            item["isRear"] = (curr == rear_);
            item["nextReg"] = (curr->next != nullptr) ? json(curr->next->data.registrationNumber) : json(nullptr);
            item["waitingSeconds"] = now > curr->data.arrivalTime ? (now - curr->data.arrivalTime) : 0;
            nodes.push_back(item);
            curr = curr->next;
            ++pos;
        }

        return json{
            {"category", categoryName_},
            {"size", count_},
            {"isEmpty", count_ == 0},
            {"frontReg", front_ ? json(front_->data.registrationNumber) : json(nullptr)},
            {"rearReg", rear_ ? json(rear_->data.registrationNumber) : json(nullptr)},
            {"totalEnqueues", totalEnqueues_},
            {"totalDequeues", totalDequeues_},
            {"totalCancellations", totalCancellations_},
            {"displayText", display()},
            {"nodes", nodes}
        };
    }
};

} // namespace sps
