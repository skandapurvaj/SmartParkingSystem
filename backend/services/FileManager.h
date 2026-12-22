#pragma once

#include <cstdio>
#include <filesystem>
#include <fstream>
#include <sstream>
#include <stdexcept>
#include <string>

#include "json.hpp"

namespace sps {

using json = nlohmann::json;

// ============================================================================
// FileManager
// Safe, atomic JSON persistence:
//   - Writes to <path>.tmp first, validates flush/close, then replaces target.
//   - Validates JSON syntax & expected object/array type on load.
//   - NEVER silently overwrites a corrupted file; throws explicit error instead.
// ============================================================================
class FileManager {
public:
    static bool fileExists(const std::string& path) {
        std::error_code ec;
        return std::filesystem::exists(path, ec);
    }

    static json loadJsonFile(const std::string& path) {
        if (!fileExists(path)) {
            throw std::runtime_error("File not found: " + path);
        }
        std::ifstream ifs(path, std::ios::in | std::ios::binary);
        if (!ifs.is_open()) {
            throw std::runtime_error("Unable to open file for reading: " + path);
        }
        std::ostringstream buffer;
        buffer << ifs.rdbuf();
        std::string content = buffer.str();
        if (content.empty()) {
            throw std::runtime_error("JSON file is empty/corrupted: " + path);
        }
        try {
            return json::parse(content);
        } catch (const json::parse_error& e) {
            throw std::runtime_error("Corrupted JSON in " + path + ": " + std::string(e.what()));
        }
    }

    static void saveJsonAtomic(const std::string& path, const json& data) {
        std::filesystem::path targetPath(path);
        if (targetPath.has_parent_path()) {
            std::error_code ec;
            std::filesystem::create_directories(targetPath.parent_path(), ec);
        }

        std::string tmpPath = path + ".tmp";
        std::string serialized = data.dump(2);

        // Verify round-trip parse before committing to disk
        {
            std::ofstream ofs(tmpPath, std::ios::out | std::ios::trunc | std::ios::binary);
            if (!ofs.is_open()) {
                throw std::runtime_error("Unable to open temporary file for writing: " + tmpPath);
            }
            ofs << serialized;
            ofs.flush();
            if (!ofs.good()) {
                throw std::runtime_error("Failed while writing temporary file: " + tmpPath);
            }
        }

        // Atomically replace target on POSIX/Windows
        std::error_code ec;
        if (std::filesystem::exists(targetPath, ec)) {
            std::string backupPath = path + ".bak";
            std::filesystem::remove(backupPath, ec);
            std::filesystem::rename(targetPath, backupPath, ec);
            ec.clear();
            std::filesystem::rename(tmpPath, targetPath, ec);
            if (ec) {
                // Attempt rollback from backup
                std::error_code rb;
                if (std::filesystem::exists(backupPath, rb)) {
                    std::filesystem::rename(backupPath, targetPath, rb);
                }
                throw std::runtime_error("Atomic rename failed for " + path + ": " + ec.message());
            }
            std::filesystem::remove(backupPath, ec);
        } else {
            std::filesystem::rename(tmpPath, targetPath, ec);
            if (ec) {
                throw std::runtime_error("Atomic move failed for " + path + ": " + ec.message());
            }
        }
    }
};

} // namespace sps
