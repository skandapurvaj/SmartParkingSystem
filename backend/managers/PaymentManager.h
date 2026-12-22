#pragma once

#include <algorithm>
#include <map>
#include <mutex>
#include <optional>
#include <sstream>
#include <string>
#include <vector>

#include "../models/Payment.h"
#include "../services/FileManager.h"
#include "../services/PasswordHasher.h"

namespace sps {

// ============================================================================
// PaymentManager
// Academic payment simulation with server-calculated amounts, quote expiry,
// idempotent transaction processing, and opaque QR-verifiable digital receipts.
// Supports: DEMO_UPI, DEMO_CARD, DEMO_CASH.
// Never collects real card numbers, PINs, bank credentials, or real money.
// ============================================================================
class PaymentManager {
private:
    mutable std::mutex mtx_;
    std::string paymentsPath_;
    std::string quotesPath_;
    std::string receiptsPath_;

    std::vector<CheckoutQuote> quotes_;
    std::vector<PaymentRecord> payments_;
    std::map<std::string, json> receiptsByQrRef_;   // Opaque qrRef -> full receipt JSON
    std::map<std::string, json> receiptsById_;      // receiptId -> full receipt JSON

    uint64_t nextQuoteId_ = 1;
    uint64_t nextTxnId_ = 1;

    static constexpr int64_t QUOTE_TTL_SECONDS = 300; // 5 minutes

    void saveUnlocked() {
        json qArr = json::array();
        for (const auto& q : quotes_) qArr.push_back(q.toJson());
        FileManager::saveJsonAtomic(quotesPath_, {
            {"schemaVersion", 1}, {"nextQuoteId", nextQuoteId_}, {"quotes", qArr}
        });

        json pArr = json::array();
        for (const auto& p : payments_) pArr.push_back(p.toJson());
        FileManager::saveJsonAtomic(paymentsPath_, {
            {"schemaVersion", 1}, {"nextTxnId", nextTxnId_}, {"payments", pArr}
        });

        json rArr = json::array();
        for (const auto& kv : receiptsById_) rArr.push_back(kv.second);
        FileManager::saveJsonAtomic(receiptsPath_, {
            {"schemaVersion", 1}, {"receipts", rArr}
        });
    }

    void loadUnlocked() {
        if (FileManager::fileExists(quotesPath_)) {
            try {
                json j = FileManager::loadJsonFile(quotesPath_);
                nextQuoteId_ = j.value("nextQuoteId", uint64_t{1});
                if (j.contains("quotes") && j["quotes"].is_array()) {
                    for (const auto& qj : j["quotes"]) quotes_.push_back(CheckoutQuote::fromJson(qj));
                }
            } catch (...) {}
        }
        if (FileManager::fileExists(paymentsPath_)) {
            try {
                json j = FileManager::loadJsonFile(paymentsPath_);
                nextTxnId_ = j.value("nextTxnId", uint64_t{1});
                if (j.contains("payments") && j["payments"].is_array()) {
                    for (const auto& pj : j["payments"]) payments_.push_back(PaymentRecord::fromJson(pj));
                }
            } catch (...) {}
        }
        if (FileManager::fileExists(receiptsPath_)) {
            try {
                json j = FileManager::loadJsonFile(receiptsPath_);
                if (j.contains("receipts") && j["receipts"].is_array()) {
                    for (const auto& rj : j["receipts"]) {
                        std::string rid = rj.value("receiptId", "");
                        std::string qref = rj.value("qrRef", "");
                        if (!rid.empty()) receiptsById_[rid] = rj;
                        if (!qref.empty()) receiptsByQrRef_[qref] = rj;
                    }
                }
            } catch (...) {}
        }
    }

    CheckoutQuote* findQuoteUnlocked(const std::string& quoteId) {
        for (auto& q : quotes_) {
            if (q.quoteId == quoteId) return &q;
        }
        return nullptr;
    }

public:
    explicit PaymentManager(const std::string& dataDir)
        : paymentsPath_(dataDir + "/payments.json"),
          quotesPath_(dataDir + "/quotes.json"),
          receiptsPath_(dataDir + "/receipts.json") {
        std::lock_guard<std::mutex> lock(mtx_);
        loadUnlocked();
    }

    // Create a server-calculated checkout quote valid for 5 minutes.
    CheckoutQuote createQuote(const std::string& userId,
                              const std::string& reg,
                              const std::string& slotId,
                              const std::string& slotCategory,
                              const std::string& vehicleType,
                              int64_t entryTime,
                              int64_t waitSeconds,
                              int billedHours,
                              double hourlyRate,
                              double totalAmount,
                              int64_t nowSec) {
        std::lock_guard<std::mutex> lock(mtx_);
        // Cancel any previous pending quote for the same user+vehicle
        std::string normReg = normalizeRegistration(reg);
        for (auto& existing : quotes_) {
            if (existing.registrationNumber == normReg && existing.status == "PENDING") {
                existing.status = "CANCELLED";
            }
        }

        CheckoutQuote q;
        q.quoteId = "QT" + std::to_string(10000 + nextQuoteId_++);
        q.userId = userId;
        q.registrationNumber = normReg;
        q.slotId = slotId;
        q.slotCategory = slotCategory;
        q.vehicleType = vehicleType;
        q.entryTime = entryTime;
        q.quotedAt = nowSec;
        q.expiresAt = nowSec + QUOTE_TTL_SECONDS;
        q.durationSeconds = nowSec > entryTime ? (nowSec - entryTime) : 0;
        q.waitSeconds = waitSeconds;
        q.billedHours = billedHours;
        q.hourlyRate = hourlyRate;
        q.totalAmount = totalAmount;
        q.currency = "INR";
        q.status = "PENDING";
        quotes_.push_back(q);
        saveUnlocked();
        return q;
    }

    std::optional<CheckoutQuote> getQuote(const std::string& quoteId) const {
        std::lock_guard<std::mutex> lock(mtx_);
        for (const auto& q : quotes_) {
            if (q.quoteId == quoteId) return q;
        }
        return std::nullopt;
    }

    // Mark payment attempt result (PENDING, SUCCESS, FAILED, CANCELLED).
    // Prevents duplicate SUCCESS for the same quote!
    json recordPaymentAttempt(const std::string& quoteId,
                              const std::string& userId,
                              const std::string& customerName,
                              const std::string& customerEmail,
                              const std::string& methodRaw,
                              const std::string& outcomeRaw, // "SUCCESS", "FAILED", "CANCELLED"
                              int64_t nowSec) {
        std::lock_guard<std::mutex> lock(mtx_);
        CheckoutQuote* q = findQuoteUnlocked(quoteId);
        if (!q) {
            return {{"ok", false}, {"code", 404}, {"error", "Checkout quote not found."}};
        }
        if (q->userId != userId) {
            return {{"ok", false}, {"code", 403}, {"error", "You do not own this checkout quote."}};
        }
        if (q->status == "COMPLETED") {
            return {{"ok", false}, {"code", 409}, {"error", "This checkout quote has already been paid and completed."}};
        }
        if (q->expiresAt > 0 && nowSec > q->expiresAt) {
            q->status = "EXPIRED";
            saveUnlocked();
            return {{"ok", false}, {"code", 410}, {"error", "Checkout quote has expired. Please request a fresh checkout quote."}};
        }

        std::string method = methodRaw;
        std::transform(method.begin(), method.end(), method.begin(), [](unsigned char c) { return static_cast<char>(std::toupper(c)); });
        if (method != "DEMO_UPI" && method != "DEMO_CARD" && method != "DEMO_CASH") {
            method = "DEMO_UPI";
        }

        std::string outcome = outcomeRaw;
        std::transform(outcome.begin(), outcome.end(), outcome.begin(), [](unsigned char c) { return static_cast<char>(std::toupper(c)); });
        if (outcome != "SUCCESS" && outcome != "FAILED" && outcome != "CANCELLED") {
            outcome = "SUCCESS";
        }

        PaymentRecord p;
        p.transactionRef = "TXN-" + std::to_string(100000 + nextTxnId_++);
        p.quoteId = q->quoteId;
        p.userId = userId;
        p.customerName = customerName;
        p.customerEmail = customerEmail;
        p.registrationNumber = q->registrationNumber;
        p.vehicleType = q->vehicleType;
        p.slotId = q->slotId;
        p.amount = q->totalAmount; // Strictly server-calculated from quote!
        p.currency = q->currency;
        p.method = method;
        p.status = outcome;
        p.timestamp = nowSec;

        if (outcome == "FAILED") {
            p.failureReason = "Simulated payment declined by demo gateway. Slot remains active; you may retry.";
        } else if (outcome == "CANCELLED") {
            p.failureReason = "Payment cancelled by user. Slot remains active.";
        } else {
            // Generate opaque QR reference (contains NO PII, password, or card details!)
            p.qrRef = "PSQR-" + PasswordHasher::randomHexToken(12);
            q->status = "COMPLETED";
        }

        payments_.push_back(p);
        saveUnlocked();

        return {
            {"ok", outcome == "SUCCESS"},
            {"code", outcome == "SUCCESS" ? 200 : 402},
            {"payment", p.toJson()},
            {"quote", q->toJson()}
        };
    }

    // Store finalized digital receipt linked to payment + QR ref
    json finalizeReceipt(const std::string& transactionRef, json receiptJson, const std::string& customerName, const std::string& userId) {
        std::lock_guard<std::mutex> lock(mtx_);
        std::string qrRef;
        std::string method = "DEMO_UPI";
        for (auto& p : payments_) {
            if (p.transactionRef == transactionRef) {
                p.receiptId = receiptJson.value("receiptId", "");
                qrRef = p.qrRef;
                method = p.method;
                break;
            }
        }
        receiptJson["transactionRef"] = transactionRef;
        receiptJson["qrRef"] = qrRef;
        receiptJson["customerName"] = customerName;
        receiptJson["userId"] = userId;
        receiptJson["paymentMethod"] = method;
        receiptJson["paymentStatus"] = "SUCCESS";
        receiptJson["brand"] = "Park-Smart 2.0";

        std::string rid = receiptJson.value("receiptId", "");
        if (!rid.empty()) receiptsById_[rid] = receiptJson;
        if (!qrRef.empty()) receiptsByQrRef_[qrRef] = receiptJson;
        saveUnlocked();
        return receiptJson;
    }

    std::optional<json> verifyQrRef(const std::string& qrRef) const {
        std::lock_guard<std::mutex> lock(mtx_);
        auto it = receiptsByQrRef_.find(qrRef);
        if (it == receiptsByQrRef_.end()) return std::nullopt;
        const auto& r = it->second;
        // Return safe verification summary
        return json{
            {"verified", true},
            {"receiptId", r.value("receiptId", "")},
            {"transactionRef", r.value("transactionRef", "")},
            {"registrationNumber", r.value("registrationNumber", "")},
            {"slotId", r.value("slotId", "")},
            {"totalCharges", r.value("totalCharges", 0.0)},
            {"paymentStatus", r.value("paymentStatus", "SUCCESS")},
            {"paymentMethod", r.value("paymentMethod", "")},
            {"exitTime", r.value("exitTime", "")}
        };
    }

    json getReceiptsForUser(const std::string& userId) const {
        std::lock_guard<std::mutex> lock(mtx_);
        json arr = json::array();
        for (auto it = receiptsById_.rbegin(); it != receiptsById_.rend(); ++it) {
            if (it->second.value("userId", "") == userId) {
                arr.push_back(it->second);
            }
        }
        return {{"count", arr.size()}, {"receipts", arr}};
    }

    json getPaymentsAdmin(const std::string& statusFilter = "", const std::string& search = "") const {
        std::lock_guard<std::mutex> lock(mtx_);
        std::string normSearch = search;
        std::transform(normSearch.begin(), normSearch.end(), normSearch.begin(), [](unsigned char c) { return static_cast<char>(std::toupper(c)); });

        json arr = json::array();
        double totalSuccessAmount = 0.0;
        int pendingCount = 0;
        for (const auto& q : quotes_) {
            if (q.status == "PENDING") ++pendingCount;
        }
        for (auto it = payments_.rbegin(); it != payments_.rend(); ++it) {
            if (it->status == "SUCCESS") totalSuccessAmount += it->amount;
            if (!statusFilter.empty() && statusFilter != "ALL" && it->status != statusFilter) continue;
            if (!normSearch.empty()) {
                std::string tx = it->transactionRef;
                std::string rg = it->registrationNumber;
                std::string em = it->customerEmail;
                std::transform(em.begin(), em.end(), em.begin(), [](unsigned char c) { return static_cast<char>(std::toupper(c)); });
                if (tx.find(normSearch) == std::string::npos && rg.find(normSearch) == std::string::npos && em.find(normSearch) == std::string::npos) {
                    continue;
                }
            }
            arr.push_back(it->toJson());
        }
        return {
            {"count", arr.size()},
            {"pendingCheckoutCount", pendingCount},
            {"totalCollected", totalSuccessAmount},
            {"payments", arr}
        };
    }

    std::string exportPaymentsCsv() const {
        std::lock_guard<std::mutex> lock(mtx_);
        std::ostringstream csv;
        csv << "TransactionRef,ReceiptID,CustomerName,Email,Registration,SlotID,AmountINR,Method,Status,Timestamp\n";
        for (const auto& p : payments_) {
            csv << p.transactionRef << ","
                << p.receiptId << ","
                << p.customerName << ","
                << p.customerEmail << ","
                << p.registrationNumber << ","
                << p.slotId << ","
                << p.amount << ","
                << p.method << ","
                << p.status << ","
                << formatEpochLocal(p.timestamp) << "\n";
        }
        return csv.str();
    }

    int countPendingCheckouts() const {
        std::lock_guard<std::mutex> lock(mtx_);
        int c = 0;
        for (const auto& q : quotes_) {
            if (q.status == "PENDING") ++c;
        }
        return c;
    }

    // Reverts a quote to PENDING if exit processing failed after payment (safety guard)
    void markQuoteCompleted(const std::string& quoteId) {
        std::lock_guard<std::mutex> lock(mtx_);
        if (auto* q = findQuoteUnlocked(quoteId)) {
            q->status = "COMPLETED";
            saveUnlocked();
        }
    }
};

} // namespace sps
