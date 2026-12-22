#pragma once

#include <cstdint>
#include <string>

#include "Types.h"

namespace sps {

struct CheckoutQuote {
    std::string quoteId;
    std::string userId;
    std::string registrationNumber;
    std::string slotId;
    std::string slotCategory;
    std::string vehicleType;
    int64_t entryTime = 0;
    int64_t quotedAt = 0;
    int64_t expiresAt = 0;      // Quote validity window (e.g. 5 minutes)
    int64_t durationSeconds = 0;
    int64_t waitSeconds = 0;
    int billedHours = 0;
    double hourlyRate = 0.0;
    double totalAmount = 0.0;
    std::string currency = "INR";
    std::string status = "PENDING"; // PENDING, COMPLETED, EXPIRED, CANCELLED

    json toJson() const {
        return json{
            {"quoteId", quoteId},
            {"userId", userId},
            {"registrationNumber", registrationNumber},
            {"slotId", slotId},
            {"slotCategory", slotCategory},
            {"vehicleType", vehicleType},
            {"entryTime", entryTime},
            {"entryTimeFormatted", formatEpochLocal(entryTime)},
            {"quotedAt", quotedAt},
            {"quotedAtFormatted", formatEpochLocal(quotedAt)},
            {"expiresAt", expiresAt},
            {"expiresAtFormatted", formatEpochLocal(expiresAt)},
            {"durationSeconds", durationSeconds},
            {"waitSeconds", waitSeconds},
            {"billedHours", billedHours},
            {"hourlyRate", hourlyRate},
            {"totalAmount", totalAmount},
            {"currency", currency},
            {"status", status}
        };
    }

    static CheckoutQuote fromJson(const json& j) {
        CheckoutQuote q;
        q.quoteId = j.value("quoteId", "");
        q.userId = j.value("userId", "");
        q.registrationNumber = normalizeRegistration(j.value("registrationNumber", ""));
        q.slotId = j.value("slotId", "");
        q.slotCategory = j.value("slotCategory", "STANDARD_CAR");
        q.vehicleType = j.value("vehicleType", "CAR");
        q.entryTime = j.value("entryTime", int64_t{0});
        q.quotedAt = j.value("quotedAt", int64_t{0});
        q.expiresAt = j.value("expiresAt", int64_t{0});
        q.durationSeconds = j.value("durationSeconds", int64_t{0});
        q.waitSeconds = j.value("waitSeconds", int64_t{0});
        q.billedHours = j.value("billedHours", 1);
        q.hourlyRate = j.value("hourlyRate", 0.0);
        q.totalAmount = j.value("totalAmount", 0.0);
        q.currency = j.value("currency", "INR");
        q.status = j.value("status", "PENDING");
        return q;
    }
};

struct PaymentRecord {
    std::string transactionRef;   // e.g., TXN20261222-1001
    std::string quoteId;
    std::string receiptId;
    std::string qrRef;            // Opaque verifiable reference encoded in QR code
    std::string userId;
    std::string customerName;
    std::string customerEmail;
    std::string registrationNumber;
    std::string vehicleType;
    std::string slotId;
    double amount = 0.0;
    std::string currency = "INR";
    std::string method;           // DEMO_UPI, DEMO_CARD, DEMO_CASH
    std::string status = "PENDING"; // PENDING, SUCCESS, FAILED, CANCELLED
    std::string failureReason;
    int64_t timestamp = 0;

    json toJson() const {
        return json{
            {"transactionRef", transactionRef},
            {"quoteId", quoteId},
            {"receiptId", receiptId},
            {"qrRef", qrRef},
            {"userId", userId},
            {"customerName", customerName},
            {"customerEmail", customerEmail},
            {"registrationNumber", registrationNumber},
            {"vehicleType", vehicleType},
            {"slotId", slotId},
            {"amount", amount},
            {"currency", currency},
            {"method", method},
            {"status", status},
            {"failureReason", failureReason},
            {"timestamp", timestamp},
            {"timestampFormatted", formatEpochLocal(timestamp)}
        };
    }

    static PaymentRecord fromJson(const json& j) {
        PaymentRecord p;
        p.transactionRef = j.value("transactionRef", "");
        p.quoteId = j.value("quoteId", "");
        p.receiptId = j.value("receiptId", "");
        p.qrRef = j.value("qrRef", "");
        p.userId = j.value("userId", "");
        p.customerName = j.value("customerName", "");
        p.customerEmail = j.value("customerEmail", "");
        p.registrationNumber = normalizeRegistration(j.value("registrationNumber", ""));
        p.vehicleType = j.value("vehicleType", "CAR");
        p.slotId = j.value("slotId", "");
        p.amount = j.value("amount", 0.0);
        p.currency = j.value("currency", "INR");
        p.method = j.value("method", "DEMO_UPI");
        p.status = j.value("status", "PENDING");
        p.failureReason = j.value("failureReason", "");
        p.timestamp = j.value("timestamp", int64_t{0});
        return p;
    }
};

} // namespace sps
