#include <cassert>
#include <filesystem>
#include <iostream>
#include <stdexcept>
#include <string>
#include <vector>

#include "data_structures/HashTable.h"
#include "data_structures/HeapSort.h"
#include "data_structures/LinkedList.h"
#include "data_structures/MinHeap.h"
#include "data_structures/PriorityQueue.h"
#include "data_structures/WaitingQueue.h"
#include "managers/AuthManager.h"
#include "managers/ParkingManager.h"
#include "managers/PaymentManager.h"

namespace {

int g_passed = 0;
int g_failed = 0;

void check(bool cond, const std::string& msg) {
    if (!cond) {
        throw std::runtime_error("Assertion failed: " + msg);
    }
}

void runTest(const std::string& name, const std::function<void()>& fn) {
    try {
        fn();
        ++g_passed;
        std::cout << "  [PASS] " << name << "\n";
    } catch (const std::exception& e) {
        ++g_failed;
        std::cout << "  [FAIL] " << name << " -> " << e.what() << "\n";
    }
}

std::string makeTempDataDir(const std::string& tag) {
    std::string dir = "build/test_data_" + tag;
    std::error_code ec;
    std::filesystem::remove_all(dir, ec);
    std::filesystem::create_directories(dir, ec);
    // Copy config files from data/ or ../data/
    std::string src = std::filesystem::exists("data/config.json") ? "data" : "../data";
    std::filesystem::copy_file(src + "/config.json", dir + "/config.json",
                               std::filesystem::copy_options::overwrite_existing);
    std::filesystem::copy_file(src + "/config_demo6.json", dir + "/config_demo6.json",
                               std::filesystem::copy_options::overwrite_existing);
    return dir;
}

void cleanupDir(const std::string& dir) {
    std::error_code ec;
    std::filesystem::remove_all(dir, ec);
}

} // namespace

int main() {
    std::cout << "========================================================\n";
    std::cout << "  Smart Parking System - Automated C++17 Test Suite     \n";
    std::cout << "========================================================\n";

    // 1. Custom Singly Linked List tests
    runTest("SinglyLinkedList insert, search, delete, copy & clear", []() {
        sps::SinglyLinkedList<int> list;
        check(list.isEmpty(), "list should start empty");
        list.insertAtEnd(10);
        list.insertAtEnd(20);
        list.insertAtEnd(30);
        check(list.size() == 3, "size should be 3");
        int* found = list.search([](int x) { return x == 20; });
        check(found && *found == 20, "should find 20");
        check(list.deleteByPredicate([](int x) { return x == 20; }), "should delete middle node");
        check(list.size() == 2, "size should be 2");
        sps::SinglyLinkedList<int> deepCopy = list;
        deepCopy.insertAtEnd(40);
        check(list.size() == 2 && deepCopy.size() == 3, "deep copy must be independent");
        check(list.deleteByPredicate([](int x) { return x == 10; }), "delete head");
        check(list.deleteByPredicate([](int x) { return x == 30; }), "delete tail");
        check(list.isEmpty() && list.head() == nullptr && list.tail() == nullptr, "empty after deleting all");
    });

    // 2. Hash Table collision handling & duplicate detection
    runTest("HashTable separate chaining collision handling & normalization", []() {
        sps::HashTable ht(3); // Small prime bucket count guarantees collisions
        sps::Vehicle v1, v2, v3, v4;
        v1.registrationNumber = "ka-01 ab 1111";
        v2.registrationNumber = "MH02CD2222";
        v3.registrationNumber = "DL03EF3333";
        v4.registrationNumber = "TN04GH4444";

        sps::OperationTrace t1;
        check(ht.insert(v1, &t1), "insert v1");
        check(ht.insert(v2), "insert v2");
        check(ht.insert(v3), "insert v3");
        check(ht.insert(v4), "insert v4");
        check(ht.size() == 4, "size must be 4");
        check(ht.collisionCount() >= 1, "at least 1 collision must occur with 4 keys in 3 buckets");

        // Duplicate detection with different formatting/case
        sps::Vehicle dup;
        dup.registrationNumber = "KA01AB1111";
        check(!ht.insert(dup), "duplicate must be rejected after normalization");

        sps::OperationTrace st;
        auto* found = ht.search("ka01ab1111", &st);
        check(found != nullptr && found->registrationNumber == "KA01AB1111", "search normalized key");
        check(st.comparisons >= 1, "search trace should count comparisons");

        check(ht.remove("MH02CD2222"), "delete existing");
        check(ht.search("MH02CD2222") == nullptr, "deleted key must not be found");
        check(!ht.remove("MH02CD2222"), "double delete returns false");
    });

    // 3. Empty FIFO queue & priority queue operations
    runTest("Empty Queue and PriorityQueue operations", []() {
        sps::WaitingQueue q("STANDARD_CAR");
        check(q.isEmpty() && q.size() == 0, "queue starts empty");
        check(q.peek() == nullptr, "peek on empty returns nullptr");
        check(!q.dequeue().has_value(), "dequeue on empty returns nullopt");
        check(!q.cancelVehicle("KA01AA0001"), "cancel on empty returns false");

        sps::PriorityQueue pq("STANDARD_CAR");
        check(pq.isEmpty() && pq.size() == 0, "pq starts empty");
        check(pq.peek() == nullptr, "pq peek on empty returns nullptr");
        check(!pq.extractMin().has_value(), "pq extractMin on empty returns nullopt");
        check(!pq.cancelVehicle("KA01AA0001"), "pq cancel on empty returns false");
        check(pq.validate(), "empty heap is valid");
    });

    // 4. Heap property validation & FIFO tie-breaking for equal priorities
    runTest("MinHeap property validation and PriorityQueue FIFO tie-breaking", []() {
        sps::PriorityQueue pq("STANDARD_CAR");
        auto makeVeh = [](const std::string& reg, sps::PriorityCategory p, uint64_t seq) {
            sps::Vehicle v;
            v.registrationNumber = reg;
            v.priority = p;
            v.arrivalSequence = seq;
            return v;
        };

        pq.insert(makeVeh("REG1", sps::PriorityCategory::REGULAR, 1));
        pq.insert(makeVeh("RES2", sps::PriorityCategory::RESERVATION, 2));
        pq.insert(makeVeh("EM1", sps::PriorityCategory::EMERGENCY, 3));
        pq.insert(makeVeh("EM2", sps::PriorityCategory::EMERGENCY, 4));
        pq.insert(makeVeh("ACC1", sps::PriorityCategory::ACCESSIBLE, 5));
        pq.insert(makeVeh("REG2", sps::PriorityCategory::REGULAR, 6));

        check(pq.validate(), "heap ordering must be valid after inserts");

        std::vector<std::string> expected = {"EM1", "EM2", "ACC1", "RES2", "REG1", "REG2"};
        for (const auto& exp : expected) {
            auto popped = pq.extractMin();
            check(popped.has_value() && popped->registrationNumber == exp,
                  "expected " + exp + " next from PriorityQueue");
            check(pq.validate(), "heap must remain valid after extractMin");
        }
    });

    // 5. Normal vehicle entry & exit
    runTest("Normal vehicle entry and exit with billing", []() {
        std::string dir = makeTempDataDir("normal");
        sps::ParkingManager pm(dir);
        auto e = pm.vehicleEntry("KA01AB1234", "CAR", "REGULAR", false, false, "", "", 10000);
        check(e["ok"].get<bool>() && e["outcome"] == "PARKED", "should park car");
        check(e["slot"]["id"] == "C01", "nearest car slot C01 should be assigned");

        auto ex = pm.vehicleExit("KA01AB1234", 10000 + 5400); // 1.5 hrs -> billed 2 hrs * ₹30 = ₹60
        check(ex["ok"].get<bool>(), "exit should succeed");
        check(ex["record"]["billedHours"] == 2, "1.5 hrs rounds up to 2 hrs");
        check(ex["record"]["totalCharges"] == 60.0, "2 hrs * ₹30 = ₹60");
        check(ex["receipt"]["receiptId"].get<std::string>().rfind("RCP-", 0) == 0, "receipt generated");
        cleanupDir(dir);
    });

    // 6. Duplicate vehicle detection
    runTest("Duplicate vehicle detection across active entries", []() {
        std::string dir = makeTempDataDir("dup");
        sps::ParkingManager pm(dir);
        auto e1 = pm.vehicleEntry("ka 01 ab 1234", "CAR", "REGULAR", false, false);
        check(e1["ok"].get<bool>(), "first entry succeeds");
        auto e2 = pm.vehicleEntry("KA01AB1234", "CAR", "REGULAR", false, false);
        check(!e2["ok"].get<bool>() && e2["code"] == 409, "duplicate must return 409");
        cleanupDir(dir);
    });

    // 7. Full parking allocation, FIFO ordering & Emergency Priority reallocation
    runTest("Full 6-slot demo: FIFO queue, Emergency priority & automatic reallocation", []() {
        std::string dir = makeTempDataDir("full6");
        sps::ParkingManager pm(dir);
        pm.switchConfig("demo6");

        for (int i = 1; i <= 6; ++i) {
            auto r = pm.vehicleEntry("KA01AA000" + std::to_string(i), "CAR", "REGULAR", false, false, "", "", 1000 + i);
            check(r["ok"].get<bool>() && r["outcome"] == "PARKED", "slot " + std::to_string(i) + " parked");
        }

        // Now full -> enqueue 2 regular FIFO + 1 emergency priority
        auto w1 = pm.vehicleEntry("CAR07XX", "CAR", "REGULAR", false, false, "", "", 2001);
        auto w2 = pm.vehicleEntry("CAR08XX", "CAR", "REGULAR", false, false, "", "", 2002);
        auto em = pm.vehicleEntry("CAR09EM", "CAR", "EMERGENCY", false, true, "", "", 2003);

        check(w1["outcome"] == "WAITING_FIFO" && w1["queuePosition"] == 1, "CAR07XX FIFO pos 1");
        check(w2["outcome"] == "WAITING_FIFO" && w2["queuePosition"] == 2, "CAR08XX FIFO pos 2");
        check(em["outcome"] == "WAITING_PRIORITY" && em["queuePosition"] == 1, "CAR09EM Priority pos 1");
        check(pm.validateAllHeaps(), "heaps valid");

        // Exit slot 1 -> CAR09EM MUST get slot first!
        auto ex1 = pm.vehicleExit("KA01AA0001", 3000);
        check(ex1["autoAllocatedVehicle"]["registrationNumber"] == "CAR09EM", "emergency must allocate first");

        // Exit slot 2 -> CAR07XX MUST get slot before CAR08XX (FIFO)
        auto ex2 = pm.vehicleExit("KA01AA0002", 3100);
        check(ex2["autoAllocatedVehicle"]["registrationNumber"] == "CAR07XX", "FIFO #1 allocates next");

        // Exit slot 3 -> CAR08XX gets slot next
        auto ex3 = pm.vehicleExit("KA01AA0003", 3200);
        check(ex3["autoAllocatedVehicle"]["registrationNumber"] == "CAR08XX", "FIFO #2 allocates last");

        // Exit slot 4 -> no waiting left
        auto ex4 = pm.vehicleExit("KA01AA0004", 3300);
        check(ex4["autoAllocatedVehicle"].is_null(), "no waiting vehicle remains");
        cleanupDir(dir);
    });

    // 8. Incompatible parking restrictions (Emergency CAR cannot use EV/Bike/Accessible)
    runTest("Incompatible parking restrictions & accessible eligibility enforcement", []() {
        std::string dir = makeTempDataDir("compat");
        sps::ParkingManager pm(dir);
        // Accessible car without eligibility must fail
        auto badAcc = pm.vehicleEntry("KA01AC9999", "ACCESSIBLE_CAR", "ACCESSIBLE", false, false);
        check(!badAcc["ok"].get<bool>(), "accessible car without eligibility rejected");

        // Fill all 5 accessible slots with eligible vehicles
        for (int i = 1; i <= 5; ++i) {
            auto r = pm.vehicleEntry("KA01AC000" + std::to_string(i), "ACCESSIBLE_CAR", "ACCESSIBLE", true, false);
            check(r["ok"].get<bool>() && r["outcome"] == "PARKED", "accessible slot filled");
        }
        // 6th accessible car waits in accessible queue, not standard car slot
        auto accWait = pm.vehicleEntry("KA01AC0006", "ACCESSIBLE_CAR", "ACCESSIBLE", true, false);
        check(accWait["outcome"] == "WAITING_PRIORITY", "accessible car waits in its own category");

        // Emergency regular car still goes to STANDARD_CAR (C01), NOT accessible or EV
        auto emCar = pm.vehicleEntry("KA99EM1234", "CAR", "EMERGENCY", false, true);
        check(emCar["slot"]["category"] == "STANDARD_CAR", "emergency CAR must stay in STANDARD_CAR");

        // Regular bike goes to BIKE slot
        auto bike = pm.vehicleEntry("KA01BK1234", "BIKE", "REGULAR", false, false);
        check(bike["slot"]["category"] == "BIKE", "bike must get BIKE slot");

        cleanupDir(dir);
    });

    // 9. Queue cancellation & Priority queue cancellation
    runTest("FIFO Queue cancellation and Priority Queue cancellation", []() {
        std::string dir = makeTempDataDir("cancel");
        sps::ParkingManager pm(dir);
        pm.switchConfig("demo6");
        for (int i = 1; i <= 6; ++i) {
            pm.vehicleEntry("KA01AA000" + std::to_string(i), "CAR", "REGULAR", false, false);
        }
        pm.vehicleEntry("KA02W001", "CAR", "REGULAR", false, false);
        pm.vehicleEntry("KA02W002", "CAR", "REGULAR", false, false);
        pm.vehicleEntry("KA99E001", "CAR", "EMERGENCY", false, true);
        pm.vehicleEntry("KA99E002", "CAR", "EMERGENCY", false, true);

        auto c1 = pm.cancelFromFifoQueue("KA02W001");
        check(c1["ok"].get<bool>(), "cancel from FIFO queue");
        check(!pm.searchVehicle("KA02W001")["found"].get<bool>(), "removed from HashTable too");

        auto c2 = pm.cancelFromPriorityQueue("KA99E001");
        check(c2["ok"].get<bool>(), "cancel from priority queue");
        check(pm.validateAllHeaps(), "heap remains valid after cancellation");
        check(!pm.searchVehicle("KA99E001")["found"].get<bool>(), "removed from HashTable too");

        // Next exit should allocate KA99E002
        auto ex = pm.vehicleExit("KA01AA0001");
        check(ex["autoAllocatedVehicle"]["registrationNumber"] == "KA99E002", "remaining emergency allocates");
        cleanupDir(dir);
    });

    // 10. Reservation creation, validation, and automatic expiration
    runTest("Reservation eligibility, claim, and automatic expiration", []() {
        std::string dir = makeTempDataDir("res");
        sps::ParkingManager pm(dir);

        // Reject accessible reservation without eligibility
        auto bad = pm.createReservation("KA05AC1234", "ACCESSIBLE_CAR", false, 30, "", 1000);
        check(!bad["ok"].get<bool>(), "ineligible accessible reservation rejected");

        // Valid reservation that expires
        auto r1 = pm.createReservation("KA05RS1111", "CAR", false, 10, "", 1000);
        check(r1["ok"].get<bool>(), "valid reservation created");
        std::string reservedSlot = r1["reservation"]["slotId"].get<std::string>();
        check(reservedSlot == "C01", "nearest available C01 reserved");

        // Claim with invalid ref fails
        auto badRef = pm.vehicleEntry("KA05RS1111", "CAR", "RESERVATION", false, false, "RES9999", "", 1100);
        check(!badRef["ok"].get<bool>(), "invalid reservation ref rejected");

        // After 11 minutes, reservation expires and C01 is released!
        auto r2 = pm.vehicleEntry("KA05RS2222", "CAR", "REGULAR", false, false, "", "", 1000 + 11 * 60);
        check(r2["ok"].get<bool>() && r2["slot"]["id"] == "C01", "expired reservation released C01");
        cleanupDir(dir);
    });

    // 11. Invalid exit operations
    runTest("Invalid exit for waiting or non-existent vehicle", []() {
        std::string dir = makeTempDataDir("badexit");
        sps::ParkingManager pm(dir);
        auto missing = pm.vehicleExit("ZZ99ZZ9999");
        check(!missing["ok"].get<bool>() && missing["code"] == 404, "missing vehicle exit returns 404");

        pm.switchConfig("demo6");
        for (int i = 1; i <= 6; ++i) {
            pm.vehicleEntry("KA01AA000" + std::to_string(i), "CAR", "REGULAR", false, false);
        }
        pm.vehicleEntry("KA01WAIT01", "CAR", "REGULAR", false, false);
        auto waitExit = pm.vehicleExit("KA01WAIT01");
        check(!waitExit["ok"].get<bool>() && waitExit["code"] == 400, "waiting vehicle exit rejected");
        cleanupDir(dir);
    });

    // 12. Heap Sort correctness
    runTest("HeapSort correctness for duration, charges, and entryTime", []() {
        std::vector<sps::ParkingRecord> recs(4);
        recs[0].recordId = "R1"; recs[0].durationSeconds = 3600; recs[0].totalCharges = 90;  recs[0].entryTime = 300;
        recs[1].recordId = "R2"; recs[1].durationSeconds = 1200; recs[1].totalCharges = 30;  recs[1].entryTime = 100;
        recs[2].recordId = "R3"; recs[2].durationSeconds = 7200; recs[2].totalCharges = 120; recs[2].entryTime = 400;
        recs[3].recordId = "R4"; recs[3].durationSeconds = 2400; recs[3].totalCharges = 60;  recs[3].entryTime = 200;

        sps::OperationTrace t;
        sps::HeapSort::sort(recs, "duration", true, &t);
        check(recs[0].recordId == "R2" && recs[3].recordId == "R3", "duration asc");
        check(t.comparisons > 0 && t.swaps > 0, "heapsort trace recorded");

        sps::HeapSort::sort(recs, "charges", false);
        check(recs[0].recordId == "R3" && recs[3].recordId == "R2", "charges desc");

        sps::HeapSort::sort(recs, "entryTime", true);
        check(recs[0].recordId == "R2" && recs[3].recordId == "R3", "entryTime asc");
    });

    // 13. Application restart and JSON persistence recovery
    runTest("Application restart and full state recovery from JSON", []() {
        std::string dir = makeTempDataDir("persist");
        {
            sps::ParkingManager pm1(dir);
            pm1.switchConfig("demo6");
            for (int i = 1; i <= 6; ++i) {
                pm1.vehicleEntry("KA01PP000" + std::to_string(i), "CAR", "REGULAR", false, false);
            }
            pm1.vehicleEntry("KA01WAIT01", "CAR", "REGULAR", false, false);
            pm1.vehicleEntry("KA99EMRG01", "CAR", "EMERGENCY", false, true);
        }
        // Simulate server restart with new ParkingManager instance
        {
            sps::ParkingManager pm2(dir);
            auto dash = pm2.getDashboard();
            check(dash["activeConfig"] == "demo6", "config restored");
            check(dash["occupiedSlots"] == 6, "6 occupied slots restored");
            check(dash["waitingRegular"] == 1, "FIFO queue restored");
            check(dash["waitingPriority"] == 1, "Priority min-heap restored");
            check(pm2.validateAllHeaps(), "restored heap satisfies property");

            auto ex = pm2.vehicleExit("KA01PP0001");
            check(ex["autoAllocatedVehicle"]["registrationNumber"] == "KA99EMRG01",
                  "after restart, priority reallocation still works!");
        }
        cleanupDir(dir);
    });

    // 14. Argon2id Password Hashing & Verification
    runTest("Argon2id password hashing produces unique salted hashes & verifies", []() {
        std::string h1 = sps::PasswordHasher::hashPassword("SecurePass123");
        std::string h2 = sps::PasswordHasher::hashPassword("SecurePass123");
        check(h1.rfind("$argon2id$", 0) == 0, "hash must use Argon2id format");
        check(h1 != h2, "unique random salt must yield distinct hashes");
        check(sps::PasswordHasher::verifyPassword("SecurePass123", h1), "correct password verifies");
        check(!sps::PasswordHasher::verifyPassword("WrongPass123", h1), "wrong password rejected");
    });

    // 15. AuthManager registration, duplicate email, RBAC, login, logout
    runTest("AuthManager registration enforces USER role, duplicate email & session lifecycle", []() {
        std::string dir = makeTempDataDir("auth");
        sps::AuthManager auth(dir);
        auto r1 = auth.registerUser("Aarav Sharma", "aarav@example.com", "9876543210", "Pass1234", "Pass1234", "KA01AA1234", "CAR");
        check(r1["ok"].get<bool>() && r1["code"] == 201, "valid registration");
        check(r1["user"]["role"] == "USER", "public registration must always be USER");
        check(!r1["user"].contains("passwordHash"), "passwordHash must NEVER be exposed in public JSON");

        auto dup = auth.registerUser("Dup User", "AARAV@example.com", "", "Pass1234", "Pass1234");
        check(!dup["ok"].get<bool>() && dup["code"] == 409, "duplicate email rejected");

        auto bad = auth.login("aarav@example.com", "WrongPwd9", false, "127.0.0.1");
        check(!bad["ok"].get<bool>() && bad["code"] == 401, "invalid password rejected");

        auto ok = auth.login("aarav@example.com", "Pass1234", false, "127.0.0.1");
        check(ok["ok"].get<bool>() && ok["redirect"] == "/user/dashboard", "user login redirects to user dashboard");
        std::string tok = ok["token"].get<std::string>();
        check(auth.validateSession(tok).has_value(), "session valid after login");

        auth.logout(tok);
        check(!auth.validateSession(tok).has_value(), "session invalidated after logout");
        cleanupDir(dir);
    });

    // 16. Login rate limiting
    runTest("AuthManager rate limits repeated failed logins", []() {
        std::string dir = makeTempDataDir("ratelimit");
        sps::AuthManager auth(dir);
        auth.registerUser("Test User", "rate@example.com", "", "Pass1234", "Pass1234");
        for (int i = 0; i < 5; ++i) {
            auto r = auth.login("rate@example.com", "WrongPwd1", false, "10.0.0.5");
            check(r["code"] == 401, "failed attempt returns 401");
        }
        auto locked = auth.login("rate@example.com", "Pass1234", false, "10.0.0.5");
        check(!locked["ok"].get<bool>() && locked["code"] == 429, "6th attempt must be rate-limited (429)");
        // Another user behind the same Render proxy IP must NOT be locked out!
        auth.registerUser("Other User", "other@example.com", "", "Pass1234", "Pass1234");
        auto otherOk = auth.login("other@example.com", "Pass1234", false, "10.0.0.5");
        check(otherOk["ok"].get<bool>() && otherOk["code"] == 200, "shared proxy IP must not lock out other users");
        cleanupDir(dir);
    });

    // 17. Vehicle ownership & unverified priority protection
    runTest("User vehicle registration blocks self-claimed accessible/emergency priority", []() {
        std::string dir = makeTempDataDir("own");
        sps::AuthManager auth(dir);
        auto r = auth.registerUser("Priya", "priya@example.com", "", "Pass1234", "Pass1234");
        std::string uid = r["user"]["id"].get<std::string>();
        auto v = auth.addVehicle(uid, "KA05EV1234", "ACCESSIBLE_CAR", "My Car", true);
        check(v["ok"].get<bool>(), "vehicle added");
        check(v["vehicle"]["accessibleVerified"] == false, "cannot self-verify accessible");
        check(v["vehicle"]["emergencyVerified"] == false, "cannot self-verify emergency");
        check(!auth.userOwnsRegistration("USR9999", "KA05EV1234"), "other user does not own vehicle");
        cleanupDir(dir);
    });

    // 18. Payment simulation (FAILED, CANCELLED, SUCCESS, duplicate, QR receipt verify)
    runTest("PaymentManager quote, failure/cancel keep active, success & QR receipt verify", []() {
        std::string dir = makeTempDataDir("pay");
        sps::ParkingManager pm(dir);
        sps::PaymentManager pay(dir);
        pm.vehicleEntry("KA01PM1234", "CAR", "REGULAR", false, false, "", "", 10000);
        auto basis = pm.getCheckoutBasis("KA01PM1234", 10000 + 3700); // > 1 hr -> 2 hrs * ₹30 = ₹60
        check(basis["ok"].get<bool>() && basis["totalAmount"] == 60.0, "server-side quote amount = ₹60");

        auto q = pay.createQuote("USR1001", "KA01PM1234", basis["slotId"], basis["slotCategory"],
                                 "CAR", 10000, 0, 2, 30.0, 60.0, 13700);

        // Failed payment must NOT complete quote or exit vehicle
        auto f = pay.recordPaymentAttempt(q.quoteId, "USR1001", "Test", "t@e.com", "DEMO_UPI", "FAILED", 13710);
        check(!f["ok"].get<bool>() && f["payment"]["status"] == "FAILED", "failed payment recorded");

        // Wrong user cannot pay another user's quote
        auto wrongUser = pay.recordPaymentAttempt(q.quoteId, "USR9999", "Hack", "h@e.com", "DEMO_UPI", "SUCCESS", 13715);
        check(!wrongUser["ok"].get<bool>() && wrongUser["code"] == 403, "ownership enforced on quote");

        // Successful retry completes quote
        auto s = pay.recordPaymentAttempt(q.quoteId, "USR1001", "Test", "t@e.com", "DEMO_CARD", "SUCCESS", 13720);
        check(s["ok"].get<bool>() && s["payment"]["status"] == "SUCCESS", "success payment recorded");

        // Duplicate payment attempt rejected
        auto dup = pay.recordPaymentAttempt(q.quoteId, "USR1001", "Test", "t@e.com", "DEMO_UPI", "SUCCESS", 13725);
        check(!dup["ok"].get<bool>() && dup["code"] == 409, "duplicate payment rejected");

        // Finalize exit + QR receipt verification
        auto ex = pm.vehicleExit("KA01PM1234", 13720);
        auto finalized = pay.finalizeReceipt(s["payment"]["transactionRef"], ex["receipt"], "Test", "USR1001");
        std::string qrRef = finalized["qrRef"].get<std::string>();
        auto ver = pay.verifyQrRef(qrRef);
        check(ver.has_value() && (*ver)["verified"].get<bool>(), "QR reference verifies receipt");
        check(!pay.verifyQrRef("PSQR-FAKE000").has_value(), "invalid QR ref rejected");
        cleanupDir(dir);
    });

    // 19. Public availability hides private vehicle registrations
    runTest("Public availability hides vehicle registration numbers", []() {
        std::string dir = makeTempDataDir("priv");
        sps::ParkingManager pm(dir);
        pm.vehicleEntry("KA01SECRET", "CAR", "REGULAR", false, false);
        auto pub = pm.getPublicAvailability();
        std::string dump = pub.dump();
        check(dump.find("KA01SECRET") == std::string::npos, "public availability must NOT leak plate numbers");
        check(pub["occupiedSlots"] == 1, "occupied count accurate");
        cleanupDir(dir);
    });

    // 20. Edit vehicle updates nickname and resets verification flags on type change
    runTest("User vehicle edit resets verification flags when vehicle type changes", []() {
        std::string dir = makeTempDataDir("editveh");
        sps::AuthManager auth(dir);
        auto r = auth.registerUser("Dev", "dev@example.com", "", "Pass1234", "Pass1234");
        std::string uid = r["user"]["id"].get<std::string>();
        auto v = auth.addVehicle(uid, "KA03ED1234", "CAR", "Old Name", false);
        std::string vid = v["vehicle"]["id"].get<std::string>();

        auto edited = auth.editVehicle(uid, vid, "Daily EV", "EV", false);
        check(edited["ok"].get<bool>(), "edit succeeds");
        check(edited["vehicle"]["nickname"] == "Daily EV", "nickname updated");
        check(edited["vehicle"]["vehicleType"] == "EV", "type updated");
        check(edited["vehicle"]["accessibleVerified"] == false, "verification stays false");
        check(edited["vehicle"]["emergencyVerified"] == false, "emergency stays false");
        cleanupDir(dir);
    });

    std::cout << "--------------------------------------------------------\n";
    std::cout << "Tests Passed: " << g_passed << " | Tests Failed: " << g_failed << "\n";
    std::cout << "========================================================\n";
    return g_failed == 0 ? 0 : 1;
}
