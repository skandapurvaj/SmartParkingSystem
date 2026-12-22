#pragma once

#include <cstddef>
#include <functional>
#include <stdexcept>
#include <vector>

namespace sps {

// ============================================================================
// Module 2: Custom Singly Linked List
// Used for:
//   1. Separate chaining inside the custom HashTable
//   2. Node-based structure demonstrations & traversal
// Proper Rule-of-5 memory management ensures zero leaks.
// ============================================================================
template <typename T>
class SinglyLinkedList {
public:
    struct Node {
        T data;
        Node* next;

        explicit Node(const T& value) : data(value), next(nullptr) {}
        explicit Node(T&& value) : data(std::move(value)), next(nullptr) {}
    };

private:
    Node* head_ = nullptr;
    Node* tail_ = nullptr;
    std::size_t count_ = 0;

public:
    SinglyLinkedList() = default;

    // Destructor: releases every dynamically allocated node
    ~SinglyLinkedList() {
        clear();
    }

    // Copy constructor (deep copy)
    SinglyLinkedList(const SinglyLinkedList& other) {
        Node* curr = other.head_;
        while (curr != nullptr) {
            insertAtEnd(curr->data);
            curr = curr->next;
        }
    }

    // Copy assignment (copy-and-swap idiom)
    SinglyLinkedList& operator=(const SinglyLinkedList& other) {
        if (this != &other) {
            SinglyLinkedList temp(other);
            swap(temp);
        }
        return *this;
    }

    // Move constructor
    SinglyLinkedList(SinglyLinkedList&& other) noexcept
        : head_(other.head_), tail_(other.tail_), count_(other.count_) {
        other.head_ = nullptr;
        other.tail_ = nullptr;
        other.count_ = 0;
    }

    // Move assignment
    SinglyLinkedList& operator=(SinglyLinkedList&& other) noexcept {
        if (this != &other) {
            clear();
            head_ = other.head_;
            tail_ = other.tail_;
            count_ = other.count_;
            other.head_ = nullptr;
            other.tail_ = nullptr;
            other.count_ = 0;
        }
        return *this;
    }

    void swap(SinglyLinkedList& other) noexcept {
        std::swap(head_, other.head_);
        std::swap(tail_, other.tail_);
        std::swap(count_, other.count_);
    }

    // Create a new node and insert at the end in O(1) using tail pointer
    void insertAtEnd(const T& value) {
        Node* newNode = new Node(value);
        if (head_ == nullptr) {
            head_ = tail_ = newNode;
        } else {
            tail_->next = newNode;
            tail_ = newNode;
        }
        ++count_;
    }

    // Delete first node matching predicate. Returns true if deleted.
    // Sets comparisonsOut to the number of nodes inspected.
    template <typename Predicate>
    bool deleteByPredicate(Predicate pred, int* comparisonsOut = nullptr, T* removedOut = nullptr) {
        Node* curr = head_;
        Node* prev = nullptr;
        int comparisons = 0;

        while (curr != nullptr) {
            ++comparisons;
            if (pred(curr->data)) {
                if (removedOut != nullptr) {
                    *removedOut = curr->data;
                }
                if (prev == nullptr) {
                    head_ = curr->next;
                } else {
                    prev->next = curr->next;
                }
                if (curr == tail_) {
                    tail_ = prev;
                }
                delete curr;
                --count_;
                if (comparisonsOut != nullptr) *comparisonsOut = comparisons;
                return true;
            }
            prev = curr;
            curr = curr->next;
        }

        if (comparisonsOut != nullptr) *comparisonsOut = comparisons;
        return false;
    }

    // Search for first node matching predicate. Returns pointer to data or nullptr.
    template <typename Predicate>
    T* search(Predicate pred, int* comparisonsOut = nullptr) {
        Node* curr = head_;
        int comparisons = 0;
        while (curr != nullptr) {
            ++comparisons;
            if (pred(curr->data)) {
                if (comparisonsOut != nullptr) *comparisonsOut = comparisons;
                return &(curr->data);
            }
            curr = curr->next;
        }
        if (comparisonsOut != nullptr) *comparisonsOut = comparisons;
        return nullptr;
    }

    template <typename Predicate>
    const T* search(Predicate pred, int* comparisonsOut = nullptr) const {
        const Node* curr = head_;
        int comparisons = 0;
        while (curr != nullptr) {
            ++comparisons;
            if (pred(curr->data)) {
                if (comparisonsOut != nullptr) *comparisonsOut = comparisons;
                return &(curr->data);
            }
            curr = curr->next;
        }
        if (comparisonsOut != nullptr) *comparisonsOut = comparisons;
        return nullptr;
    }

    // Traverse every node in order
    template <typename Visitor>
    void traverse(Visitor visit) const {
        const Node* curr = head_;
        while (curr != nullptr) {
            visit(curr->data);
            curr = curr->next;
        }
    }

    std::vector<T> toVector() const {
        std::vector<T> result;
        result.reserve(count_);
        traverse([&result](const T& item) {
            result.push_back(item);
        });
        return result;
    }

    Node* head() { return head_; }
    const Node* head() const { return head_; }
    Node* tail() { return tail_; }
    const Node* tail() const { return tail_; }

    std::size_t size() const { return count_; }
    bool isEmpty() const { return count_ == 0; }

    void clear() {
        Node* curr = head_;
        while (curr != nullptr) {
            Node* nextNode = curr->next;
            delete curr;
            curr = nextNode;
        }
        head_ = nullptr;
        tail_ = nullptr;
        count_ = 0;
    }
};

} // namespace sps
