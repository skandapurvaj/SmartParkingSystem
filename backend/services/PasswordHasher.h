#pragma once

#include <cstdint>
#include <cstring>
#include <iomanip>
#include <sstream>
#include <stdexcept>
#include <string>
#include <vector>

#ifdef _WIN32
#ifndef WIN32_LEAN_AND_MEAN
#define WIN32_LEAN_AND_MEAN
#endif
#include <windows.h>
#include <bcrypt.h>
#ifdef _MSC_VER
#pragma comment(lib, "bcrypt.lib")
#endif
#else
#include <fstream>
#endif

extern "C" {
#include "argon2.h"
}

namespace sps {

// ============================================================================
// PasswordHasher & CSPRNG Token Utility
// - Uses maintained official phc-winner-argon2 reference C implementation
//   (Argon2id variant: memory-hard, GPU/ASIC-resistant password hashing).
// - Salt & session/CSRF/QR tokens use OS CSPRNG (BCryptGenRandom / /dev/urandom).
// ============================================================================
class PasswordHasher {
public:
    static constexpr uint32_t T_COST = 2;       // Iterations
    static constexpr uint32_t M_COST = 19456;   // 19 MiB (OWASP minimum for Argon2id)
    static constexpr uint32_t PARALLELISM = 1;
    static constexpr std::size_t SALT_LEN = 16;
    static constexpr std::size_t HASH_LEN = 32;
    static constexpr std::size_t ENCODED_LEN = 128;

    static void fillRandomBytes(uint8_t* buffer, std::size_t length) {
#ifdef _WIN32
        NTSTATUS status = BCryptGenRandom(
            nullptr,
            reinterpret_cast<PUCHAR>(buffer),
            static_cast<ULONG>(length),
            BCRYPT_USE_SYSTEM_PREFERRED_RNG
        );
        if (status != 0) {
            throw std::runtime_error("OS CSPRNG failure (BCryptGenRandom).");
        }
#else
        std::ifstream urandom("/dev/urandom", std::ios::in | std::ios::binary);
        if (!urandom.is_open()) {
            throw std::runtime_error("Unable to open /dev/urandom for CSPRNG.");
        }
        urandom.read(reinterpret_cast<char*>(buffer), static_cast<std::streamsize>(length));
        if (!urandom.good()) {
            throw std::runtime_error("Failed reading random bytes from /dev/urandom.");
        }
#endif
    }

    static std::string randomHexToken(std::size_t numBytes = 32) {
        std::vector<uint8_t> buf(numBytes);
        fillRandomBytes(buf.data(), numBytes);
        std::ostringstream oss;
        oss << std::hex << std::setfill('0');
        for (uint8_t b : buf) {
            oss << std::setw(2) << static_cast<int>(b);
        }
        return oss.str();
    }

    static std::string hashPassword(const std::string& password) {
        uint8_t salt[SALT_LEN];
        fillRandomBytes(salt, SALT_LEN);

        char encoded[ENCODED_LEN];
        std::memset(encoded, 0, sizeof(encoded));

        int rc = argon2id_hash_encoded(
            T_COST,
            M_COST,
            PARALLELISM,
            password.data(),
            password.size(),
            salt,
            SALT_LEN,
            HASH_LEN,
            encoded,
            sizeof(encoded)
        );
        if (rc != ARGON2_OK) {
            throw std::runtime_error(std::string("Argon2id hashing failed: ") + argon2_error_message(rc));
        }
        return std::string(encoded);
    }

    static bool verifyPassword(const std::string& password, const std::string& encodedHash) {
        if (encodedHash.empty()) return false;
        int rc = argon2id_verify(encodedHash.c_str(), password.data(), password.size());
        return rc == ARGON2_OK;
    }
};

} // namespace sps
